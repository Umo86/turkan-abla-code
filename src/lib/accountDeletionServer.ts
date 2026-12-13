import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { cancellationNoticeDays } from "@/lib/bookingRules";
import { expireStalePendingBookings, notifyWaitlistOfOpening } from "@/lib/bookingServer";
import { refundCancelledBookingPayments } from "@/lib/paymentsServer";
import { isOwnKeysLedger } from "@/lib/connectRouting";
import { recordRefundsNow } from "@/lib/ownKeysDeletionServer";
import { CUSTOMER_DELETED_ACCOUNT_REASON, sendBusinessBookingNotification, sendManualRefundNeededEmail } from "@/lib/bookingEmails";
import { settleCustomerBeforeDeletion, type CustomerDeletionResult, type CustomerUpcomingBooking } from "@/lib/customerDeletion";

/**
 * Round 7 (c): bookings whose online payment is still in progress
 * (payment_status "processing" - the bank has not confirmed it yet). Such a
 * payment can be neither refunded nor cancelled yet, so a deletion would
 * leave it unsettled: for a BUSINESS the cascade would wipe the booking and
 * its payment row, for a CUSTOMER the booking would be cancelled while the
 * money still arrives. The deletion is refused until it has gone through.
 *
 * Business: every booking of the business (its rows all cascade).
 * Customer: their upcoming, still-live bookings (the ones the deletion cancels).
 * Throws when it cannot be checked (the caller stops).
 */
export async function bookingPaymentsInProgress(scope: { businessId: string } | { customerId: string }): Promise<number> {
  const admin = getSupabaseAdmin();
  let query = admin.from("bookings").select("id").eq("payment_status", "processing");
  query = "businessId" in scope
    ? query.eq("business_id", scope.businessId)
    : query.eq("customer_id", scope.customerId).in("status", ["booked", "confirmed"]).gt("start_ms", Date.now());
  const { data, error } = await query.limit(500);
  if (error) throw new Error(error.message);
  return (data ?? []).length;
}

type Row = Record<string, unknown>;
const PAID_BOOKING = ["paid", "partially_refunded"];

/**
 * Round 7 (J1): the database, Stripe and email side of a CUSTOMER's deletion
 * (src/lib/customerDeletion.ts) - run BEFORE the login (and with it the
 * profile, which SET NULLs bookings.customer_id) is deleted. Never throws for
 * a single booking's email; throws only if the bookings cannot be read.
 */
export async function settleCustomerForDeletion(customerId: string): Promise<CustomerDeletionResult> {
  const admin = getSupabaseAdmin();
  const rows = new Map<string, Row>();
  const policyCutoff = new Map<string, number>();
  const cutoffFor = async (businessId: string): Promise<number> => {
    const known = policyCutoff.get(businessId);
    if (known !== undefined) return known;
    const { data, error } = await admin.from("businesses").select("extra").eq("id", businessId).maybeSingle();
    if (error) throw new Error(error.message);
    // The same notice period as the customer cancelling in the app (bookings route).
    const cutoff = cancellationNoticeDays(data?.extra as Record<string, unknown> | null) * 24 * 60 * 60 * 1000;
    policyCutoff.set(businessId, cutoff);
    return cutoff;
  };

  return settleCustomerBeforeDeletion({
    async upcomingBookings() {
      const { data, error } = await admin
        .from("bookings")
        .select("*")
        .eq("customer_id", customerId)
        .in("status", ["booked", "confirmed"])
        .gt("start_ms", Date.now())
        .limit(500);
      if (error) throw new Error(error.message);
      return ((data ?? []) as Row[]).map((row): CustomerUpcomingBooking => {
        rows.set(String(row.id), row);
        return {
          id: String(row.id),
          businessId: String(row.business_id || ""),
          startMs: Number(row.start_ms),
          paid: PAID_BOOKING.includes(String(row.payment_status)),
          pendingHold: String(row.payment_status) === "pending",
        };
      });
    },
    async releaseHold(booking) {
      // As the customer backing out of the payment step in the app.
      const released = await expireStalePendingBookings(admin, { bookingId: booking.id, limit: 1 });
      return released.expired > 0;
    },
    async refundBooking(booking) {
      const refunds = await refundCancelledBookingPayments({
        bookingId: booking.id,
        cancelledBy: "customer",
        startMs: booking.startMs,
        policyCutoffMs: await cutoffFor(booking.businessId),
      });
      // Own-keys refunds into the ledger now, so a retry never sees them as refundable.
      await recordRefundsNow(booking.businessId, refunds.issued.filter((refund) => isOwnKeysLedger(refund.ledger)).map((refund) => refund.refundId));
      return { owed: refunds.manual.map((item) => ({ amountMinor: item.amountMinor, currency: item.currency })) };
    },
    async cancelBooking(booking) {
      const row = rows.get(booking.id) ?? {};
      const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Row;
      const { data: changed, error } = await admin
        .from("bookings")
        .update({
          status: "cancelled",
          cancellation_reason: CUSTOMER_DELETED_ACCOUNT_REASON,
          extra: { ...extra, cancelledBy: "customer", cancelledAt: Date.now(), cancelledByAccountDeletion: true },
        })
        .eq("id", booking.id)
        .in("status", ["booked", "confirmed"])
        .select("id");
      if (error) throw new Error(error.message);
      const { error: slotError } = await admin.rpc("set_booking_slot_status", { p_booking_id: booking.id, p_status: "cancelled" });
      if (slotError) console.warn("[account delete] slot not freed:", booking.id);
      // Zero rows: no longer live (cancelled meanwhile) - whoever did that told everyone.
      return Array.isArray(changed) && changed.length > 0;
    },
    async notifyWaitlist(booking) {
      // The same "a slot opened" alert as an in-app cancel - never to the
      // account being deleted (its own entries are withdrawn next).
      await notifyWaitlistOfOpening(admin, rows.get(booking.id) ?? {}, { excludeCustomerId: customerId });
    },
    async notifyBusiness(booking, owed) {
      const row = rows.get(booking.id) ?? {};
      const base = {
        businessId: booking.businessId,
        bookingId: booking.id,
        serviceName: String(row.service_name || ""),
        customerName: String(row.customer_name || ""),
        dateStr: String(row.date_str || ""),
        time: String(row.time_str || ""),
      };
      // Paid with the business's own keys, which are gone: the business must
      // refund it. The customer's contact details are being erased, so only
      // their name goes in it.
      for (const item of owed) {
        const sent = await sendManualRefundNeededEmail({ ...base, customerEmail: null, amountMinor: item.amountMinor, currency: item.currency, customerTold: false, customerDeletedAccount: true });
        if (!sent.sent) console.warn("[account delete] refund-needed email not sent:", booking.id);
      }
      const told = await sendBusinessBookingNotification(
        { ...base, businessName: String(row.business_name || ""), staffName: String(row.staff_name || ""), cancellationReason: CUSTOMER_DELETED_ACCOUNT_REASON },
        "cancelled"
      );
      if (!told.sent) console.warn("[account delete] business not told of a cancelled booking:", booking.id);
    },
    log: (message) => console.error("[account delete]", message),
  });
}
