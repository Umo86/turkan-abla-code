import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { OwnKeysUnavailableError, hasOwnKeysRow, loadOwnKeys, removeOwnKeys, stripeForLedger } from "@/lib/businessStripeKeysServer";
import { existingRefund, recordChargeRefunds, refundCancelledBookingPayments } from "@/lib/paymentsServer";
import { isAlreadyRefundedError } from "@/lib/stripeRefundErrors";
import { isOwnKeysLedger } from "@/lib/connectRouting";
import { manualRefundDueMinor } from "@/lib/manualRefund";
import { BUSINESS_CLOSED_REASON, sendBookingCancellationEmail, sendOrderCancelledRefundEmail } from "@/lib/bookingEmails";
import { settleBusinessBeforeDeletion, type BusinessDeletionResult, type OwedRefund, type UpcomingBooking } from "@/lib/ownKeysDeletion";

/**
 * The database and Stripe side of a business's deletion
 * (src/lib/ownKeysDeletion.ts) - run by account deletion BEFORE the login is
 * deleted, while the business's bookings, payment rows, orders and keys
 * still exist (deleting the login cascades them away).
 */

/** Orders paid but not yet handed over (not shipped, completed or cancelled). */
const OPEN_ORDER_STATUSES = ["pending", "processing", "ready"];
const PAID_BOOKING = ["paid", "partially_refunded"];

type Row = Record<string, unknown>;

/**
 * The ledger is normally written by the charge.refunded webhook - but the
 * webhook endpoint in the business's account is deleted straight after these
 * refunds, so that event may never arrive. Write it now from Stripe's own
 * charge (the same writer, recordChargeRefunds). Then a retry after a later
 * failure sees the booking as refunded: it is neither refunded again nor
 * wrongly recorded as "refund owed". Own-keys refunds only (Connect refunds
 * keep their platform webhook). Best effort: the refund itself stands.
 */
export async function recordRefundsNow(businessId: string, refundIds: string[]): Promise<void> {
  refundIds = refundIds.filter(Boolean);
  if (refundIds.length === 0) return;
  try {
    const own = await loadOwnKeys(businessId);
    if (!own) return;
    for (const refundId of refundIds) {
      const refund = await own.stripe.refunds.retrieve(refundId);
      const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
      if (!chargeId) continue;
      const charge = await own.stripe.charges.retrieve(chargeId, { expand: ["refunds"] });
      await recordChargeRefunds(charge, { businessId });
    }
  } catch (error) {
    console.warn("[account delete] refund issued but not yet in the ledger:", error instanceof Error ? error.name : typeof error);
  }
}

/** Can the site still refund a payment recorded against this ledger? Only own-keys payments can be stuck. */
async function siteCanRefund(ledger: unknown, businessId: string, cache: Map<string, boolean>): Promise<boolean> {
  if (!isOwnKeysLedger(ledger)) return true;
  const known = cache.get(ledger);
  if (known !== undefined) return known;
  let ok = true;
  try {
    await stripeForLedger(ledger, businessId);
  } catch (error) {
    if (!(error instanceof OwnKeysUnavailableError)) throw error;
    ok = false;
  }
  cache.set(ledger, ok);
  return ok;
}

/**
 * Round 6 (H1): money customers are owed that the SITE cannot refund, found
 * before anything is changed. Three kinds:
 *  - paid upcoming bookings taken with the business's own keys, which are
 *    gone or unusable here;
 *  - paid open orders taken the same way;
 *  - refunds already recorded as owed by the business (a cancellation after
 *    the keys were removed) and not marked refunded.
 * Any of these stops the deletion: the cascade would wipe the only record.
 * Throws when it cannot be checked (the caller then stops too).
 */
export async function refundsOwedBeforeDeletion(businessId: string): Promise<OwedRefund[]> {
  const admin = getSupabaseAdmin();
  const owed: OwedRefund[] = [];
  const cache = new Map<string, boolean>();
  const customerOf = (row: Row | undefined, fallback: string) => String(row?.customer_id || row?.customer_email || fallback);

  // 1. Paid upcoming bookings.
  const { data: bookings, error: bookingsError } = await admin
    .from("bookings")
    .select("id, customer_id, customer_email")
    .eq("business_id", businessId)
    .in("status", ["booked", "confirmed"])
    .in("payment_status", PAID_BOOKING)
    .gt("start_ms", Date.now())
    .limit(500);
  if (bookingsError) throw new Error(bookingsError.message);
  const bookingById = new Map(((bookings ?? []) as Row[]).map((row) => [String(row.id), row]));
  if (bookingById.size > 0) {
    const { data: payments, error } = await admin
      .from("booking_payments")
      .select("id, booking_id, currency, gross_minor, refunded_minor, stripe_payment_intent_id, stripe_direct_account")
      .in("booking_id", [...bookingById.keys()])
      .in("kind", ["deposit", "full"])
      .in("status", ["succeeded", "partially_refunded"]);
    if (error) throw new Error(error.message);
    for (const payment of (payments ?? []) as Row[]) {
      const refundable = Number(payment.gross_minor || 0) - Number(payment.refunded_minor || 0);
      if (!payment.stripe_payment_intent_id || refundable <= 0) continue;
      if (await siteCanRefund(payment.stripe_direct_account, businessId, cache)) continue;
      const bookingId = String(payment.booking_id);
      owed.push({ kind: "booking", id: bookingId, customerKey: customerOf(bookingById.get(bookingId), `booking:${bookingId}`), amountMinor: refundable, currency: String(payment.currency || "gbp"), reason: "keys_unavailable" });
    }
  }

  // 2. Paid open orders.
  const { data: orders, error: ordersError } = await admin
    .from("orders")
    .select("id, customer_id, quote, stripe_payment_intent_id, stripe_direct_account")
    .eq("business_id", businessId)
    .eq("payment_status", "paid")
    .in("order_status", OPEN_ORDER_STATUSES)
    .limit(500);
  if (ordersError) throw new Error(ordersError.message);
  for (const order of (orders ?? []) as Row[]) {
    if (!order.stripe_payment_intent_id) continue;
    if (await siteCanRefund(order.stripe_direct_account, businessId, cache)) continue;
    const quote = (order.quote && typeof order.quote === "object" ? order.quote : {}) as Row;
    owed.push({ kind: "order", id: String(order.id), customerKey: customerOf(order, `order:${order.id}`), amountMinor: Number(quote.totalMinor || 0), currency: String(quote.currency || "gbp").toLowerCase(), reason: "keys_unavailable" });
  }

  // 3. Refunds already recorded as owed by the business ("Refund owed").
  const { data: recorded, error: recordedError } = await admin
    .from("booking_payments")
    .select("id, booking_id, currency, refunded_minor, metadata")
    .eq("business_id", businessId)
    .not("metadata->manualRefundDue", "is", null)
    .limit(500);
  if (recordedError) throw new Error(recordedError.message);
  const stillOwed = ((recorded ?? []) as Row[]).filter((row) => manualRefundDueMinor(row.metadata, row.refunded_minor) > 0);
  if (stillOwed.length > 0) {
    const ids = [...new Set(stillOwed.map((row) => String(row.booking_id)))];
    const { data: owners } = await admin.from("bookings").select("id, customer_id, customer_email").in("id", ids);
    const ownerById = new Map(((owners ?? []) as Row[]).map((row) => [String(row.id), row]));
    for (const row of stillOwed) {
      const bookingId = String(row.booking_id);
      if (owed.some((item) => item.kind === "booking" && item.id === bookingId)) continue;
      owed.push({ kind: "booking", id: bookingId, customerKey: customerOf(ownerById.get(bookingId), `booking:${bookingId}`), amountMinor: manualRefundDueMinor(row.metadata, row.refunded_minor), currency: String(row.currency || "gbp"), reason: "recorded" });
    }
  }
  return owed;
}

export async function settleBusinessForDeletion(businessId: string): Promise<BusinessDeletionResult> {
  const admin = getSupabaseAdmin();
  const rows = new Map<string, Row>();
  let businessName = "";
  const nameOfBusiness = async () => {
    if (businessName) return businessName;
    const { data } = await admin.from("businesses").select("business_name").eq("id", businessId).maybeSingle();
    businessName = String(data?.business_name || "");
    return businessName;
  };

  return settleBusinessBeforeDeletion({
    hasOwnKeys: () => hasOwnKeysRow(businessId),
    async upcomingBookings() {
      const { data, error } = await admin
        .from("bookings")
        .select("*")
        .eq("business_id", businessId)
        .in("status", ["booked", "confirmed"])
        .gt("start_ms", Date.now())
        .limit(500);
      if (error) throw new Error(error.message);
      return ((data ?? []) as Row[]).map((row): UpcomingBooking => {
        rows.set(`booking:${row.id}`, row);
        return { id: String(row.id), startMs: Number(row.start_ms), paid: PAID_BOOKING.includes(String(row.payment_status)) };
      });
    },
    async refundBooking(booking) {
      // The business is closing: always a full refund (cancelledBy business).
      const result = await refundCancelledBookingPayments({ bookingId: booking.id, cancelledBy: "business", startMs: booking.startMs, policyCutoffMs: 0 });
      await recordRefundsNow(businessId, result.issued.filter((refund) => isOwnKeysLedger(refund.ledger)).map((refund) => refund.refundId));
      const amountMinor = result.issued.reduce((sum, refund) => sum + Math.max(0, Number(refund.amountMinor) || 0), 0);
      const currency = result.issued[0]?.currency || String(rows.get(`booking:${booking.id}`)?.currency || "gbp");
      return { notRefundable: result.manual.length, refunded: amountMinor > 0 ? { amountMinor, currency } : null };
    },
    async cancelBooking(booking) {
      const { error } = await admin
        .from("bookings")
        .update({ status: "cancelled", cancellation_reason: BUSINESS_CLOSED_REASON })
        .eq("id", booking.id)
        .in("status", ["booked", "confirmed"]);
      if (error) throw new Error(error.message);
      const { error: slotError } = await admin.rpc("set_booking_slot_status", { p_booking_id: booking.id, p_status: "cancelled" });
      if (slotError) console.warn("[account delete] slot not freed:", booking.id);
    },
    async notifyBookingCustomer(booking, refunded) {
      const row = rows.get(`booking:${booking.id}`) ?? {};
      // Only accounts that booked themselves - never typed-in addresses.
      if (!row.customer_id || !row.customer_email) return;
      await sendBookingCancellationEmail({
        businessId,
        bookingId: booking.id,
        customerId: String(row.customer_id),
        customerEmail: String(row.customer_email),
        customerName: String(row.customer_name || ""),
        businessName: String(row.business_name || ""),
        serviceName: String(row.service_name || ""),
        staffName: String(row.staff_name || ""),
        dateStr: String(row.date_str || ""),
        time: String(row.time_str || ""),
        cancellationReason: BUSINESS_CLOSED_REASON,
        refund: refunded ? { status: "refunded", ...refunded } : null,
        businessClosed: true,
      });
    },
    async paidOpenOrders() {
      const { data, error } = await admin
        .from("orders")
        .select("id, business_id, customer_id, stripe_payment_intent_id, stripe_direct_account, extra")
        .eq("business_id", businessId)
        .eq("payment_status", "paid")
        .in("order_status", OPEN_ORDER_STATUSES)
        .limit(500);
      if (error) throw new Error(error.message);
      // Paid online (own keys or Connect): refunded before the cascade wipes the order.
      return ((data ?? []) as Row[])
        .filter((row) => row.stripe_payment_intent_id)
        .map((row) => {
          rows.set(`order:${row.id}`, row);
          return { id: String(row.id) };
        });
    },
    async refundOrder(order) {
      const row = rows.get(`order:${order.id}`);
      if (!row) throw new Error("Order not found.");
      const ownKeysLedger = isOwnKeysLedger(row.stripe_direct_account);
      let where: Awaited<ReturnType<typeof stripeForLedger>>;
      try {
        where = await stripeForLedger(row.stripe_direct_account, businessId);
      } catch (error) {
        // Round 7 (b): tagged for the owner's message.
        if (error && typeof error === "object") Object.assign(error, { ownKeysLedger });
        throw error;
      }
      try {
        const refund = await where.stripe.refunds.create(
          { payment_intent: String(row.stripe_payment_intent_id), ...where.refundParams, metadata: { reason: "business_account_deleted", orderId: order.id } },
          // The same key as the shop's own cancel: never two refunds for one order.
          { idempotencyKey: `order-cancel-refund-${order.id}`, ...where.requestOptions }
        );
        return { refundId: refund.id, amountMinor: Number(refund.amount || 0), currency: String(refund.currency || "gbp") };
      } catch (error) {
        // Round 7 (a): refunded earlier but the order was never marked
        // cancelled (the update failed, and the retry came after Stripe's 24 h
        // idempotency window): the customer has the money - cancel and go on.
        if (!isAlreadyRefundedError(error)) {
          if (error && typeof error === "object") Object.assign(error, { ownKeysLedger });
          throw error;
        }
        const existing = await existingRefund(where, String(row.stripe_payment_intent_id));
        return { refundId: existing.refundId || "already_refunded", amountMinor: existing.amountMinor, currency: existing.currency };
      }
    },
    async cancelOrder(order, refund) {
      const row = rows.get(`order:${order.id}`) ?? {};
      const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Row;
      const { error } = await admin
        .from("orders")
        .update({ order_status: "cancelled", extra: { ...extra, cancellationRefund: { refundId: refund.refundId, at: Date.now() } } })
        .eq("id", order.id);
      if (error) throw new Error(error.message);
      // Gift cards bought in a refunded order must not stay spendable (as the shop's own cancel).
      const { error: giftError } = await admin.from("gift_cards").update({ status: "suspended" }).eq("order_id", order.id).eq("status", "active");
      if (giftError) console.warn("[account delete] gift cards of a refunded order not suspended:", order.id);
    },
    async notifyOrderCustomer(order, refund) {
      const row = rows.get(`order:${order.id}`) ?? {};
      await sendOrderCancelledRefundEmail({
        businessId,
        orderId: order.id,
        customerId: String(row.customer_id || ""),
        businessName: await nameOfBusiness(),
        amountMinor: refund.amountMinor,
        currency: refund.currency,
      });
    },
    wipeKeys: () => removeOwnKeys(businessId),
    log: (message) => console.error("[account delete]", message),
  });
}
