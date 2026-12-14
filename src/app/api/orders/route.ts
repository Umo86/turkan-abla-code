import { NextResponse } from "next/server";
import { stripeForLedger } from "@/lib/businessStripeKeysServer";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid, rowToOrder } from "@/lib/commerceRows";
import { HOLD_ORDER_CARDS } from "@/lib/giftCardRefund";
import { releaseOrderReservation } from "@/lib/commerceServer";
import { requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerUser(request);
    const admin = getSupabaseAdmin();
    let query = admin.from("orders").select("*");
    if (user.role === "customer") query = query.eq("customer_id", user.uid);
    else if (user.role === "business") query = query.eq("business_id", user.uid);
    else if (user.role === "staff") query = query.eq("business_id", String(user.profile.businessId || ""));
    // Explicit status, not a thrown sentence: serverErrorStatus() infers 401 by
    // pattern-matching the message, and a translated (or merely re-spelled)
    // string never matches - this returned 500 once the copy moved to the
    // dictionary. The role is known here, so state the status outright.
    else return NextResponse.json({ error: t("orders.notAuthorisedView") }, { status: 401 });
    const { data, error } = await query.order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    let orders = (data ?? []).map((row) => rowToOrder(row as Record<string, unknown>));

    if (user.role === "business" || user.role === "staff") {
      // Who bought it: orders carry only customer_id, and customer profiles
      // are not client-readable, so the shop view resolves contact details
      // here with the service role. Gift-card recipients (fulfillment jsonb)
      // stay as-is - this covers the account that paid.
      const customerIds = [...new Set(orders.map((order) => order.customerId).filter((id) => isUuid(id)))];
      const contactById = new Map<string, { name: string; email: string; phone: string }>();
      if (customerIds.length > 0) {
        const { data: profileRows } = await admin
          .from("profiles")
          .select("id, display_name, email, phone_number")
          .in("id", customerIds);
        for (const row of profileRows ?? []) {
          contactById.set(String(row.id), {
            name: String(row.display_name || ""),
            email: String(row.email || ""),
            phone: String(row.phone_number || ""),
          });
        }
      }
      orders = orders.map((order) => ({
        ...order,
        customerName: contactById.get(order.customerId)?.name || "",
        customerEmail: contactById.get(order.customerId)?.email || "",
        customerPhone: contactById.get(order.customerId)?.phone || "",
        // Plain gift-card codes are the CUSTOMER's secret - the ledger already
        // gives the business masked cards.
        issuedGiftCardCodes: [],
      }));
    }
    return NextResponse.json({ orders });
  } catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("orders.loadFailed"), locale) }, { status: serverErrorStatus(error) }); }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request); const user = await requireServerUser(request); if (user.role !== "business") return NextResponse.json({ error: t("orders.ownerOnly") }, { status: 403 });
    const body = await request.json() as Record<string, unknown>; const id = String(body.id || ""); const status = String(body.orderStatus || "");
    if (!["processing", "ready", "shipped", "completed", "cancelled"].includes(status)) return NextResponse.json({ error: t("orders.invalidStatus") }, { status: 400 });
    if (!isUuid(id)) return NextResponse.json({ error: t("orders.notFound") }, { status: 404 });
    const admin = getSupabaseAdmin();
    const { data: existingRow } = await admin.from("orders").select("*").eq("id", id).eq("business_id", user.uid).maybeSingle();
    if (!existingRow) return NextResponse.json({ error: t("orders.notFound") }, { status: 404 });
    const existing = rowToOrder(existingRow as Record<string, unknown>);

    // Cancelled is TERMINAL. It's also what makes the restock below
    // single-shot - a second cancel can never return stock twice.
    if (existing.orderStatus === "cancelled") {
      return NextResponse.json({ error: t("orders.alreadyCancelled") }, { status: 409 });
    }

    if (status === "cancelled") {
      if (existing.reservationStatus === "reserved") {
        // Unpaid order (M3): close the customer's Stripe page FIRST, so they
        // cannot pay for an order that is about to be cancelled. If Stripe
        // says it is already paid, the order is not released here: the
        // payment is being fulfilled and the owner cancels it as a paid
        // order (which refunds). Should a payment still land after release,
        // settlePaidOrder refunds it automatically.
        const sessionId = String((existingRow as Record<string, unknown>).stripe_session_id || "");
        if (sessionId) {
          const where = await stripeForLedger((existingRow as Record<string, unknown>).stripe_direct_account, String((existingRow as Record<string, unknown>).business_id || ""));
          const options = where.requestOptions;
          try {
            await where.stripe.checkout.sessions.expire(sessionId, {}, options);
          } catch (expireError) {
            const session = await where.stripe.checkout.sessions.retrieve(sessionId, {}, options).catch(() => null);
            if (session?.status === "complete") {
              return NextResponse.json({ error: t("orders.justPaid") }, { status: 409 });
            }
            if (session?.status !== "expired") throw expireError;
          }
        }
        // The RPC atomically frees stock_reserved and any benefit hold, and
        // stamps order_status=cancelled itself.
        await releaseOrderReservation(id);
        return NextResponse.json({ success: true, note: t("orders.stockReturned") });
      }
      const paidOrder = existing.paymentStatus === "paid" || existing.reservationStatus === "fulfilled";
      // A paid order is refunded IN FULL when the shop cancels it. Refunded
      // first, so a refund Stripe refuses leaves the order live rather than
      // cancelled-but-charged. Refunded where it was paid
      // (src/lib/connectRouting.ts). The Stripe idempotency key makes two
      // simultaneous cancels produce ONE refund.
      let refundId: string | null = null;
      const paymentIntentId = String((existingRow as Record<string, unknown>).stripe_payment_intent_id || "");
      const directAccount = (existingRow as Record<string, unknown>).stripe_direct_account;
      const cardCount = existing.lines.filter(line => line.kind === "gift_card")
        .reduce((total, line) => total + line.quantity, 0);
      if (paidOrder && cardCount > 0 && !paymentIntentId) {
        return NextResponse.json({ error: t("orders.cardReview") }, { status: 409 });
      }
      if (paidOrder && paymentIntentId) {
        const where = await stripeForLedger(directAccount, String((existingRow as Record<string, unknown>).business_id || ""));
        if (cardCount > 0) {
          const [hold] = await admin.sql(HOLD_ORDER_CARDS, [id, user.uid, cardCount, Date.now()]);
          if (hold?.ok !== true) {
            return NextResponse.json({ error: t("orders.cardReview") }, { status: 409 });
          }
        }
        const refund = await where.stripe.refunds.create(
          {
            payment_intent: paymentIntentId,
            ...where.refundParams,
            metadata: { reason: "order_cancelled_by_business", orderId: id },
          },
          { idempotencyKey: `order-cancel-refund-${id}`, ...where.requestOptions }
        );
        refundId = refund.id;
      }
      if (paidOrder) {
        // M4 + L7: ONE database call puts everything back - stock, the gift
        // card balance, loyalty points or the discount use the order spent -
        // takes back the points it earned, suspends gift cards it issued
        // (when refunded), and marks it cancelled. It locks the order row and
        // refuses a second cancel, so two clicks cannot restock twice.
        const { error: cancelError } = await admin.rpc("cancel_paid_order", {
          p_order: id,
          p_business: user.uid,
          p_refund: refundId ? { refundId, at: Date.now() } : null,
        });
        if (!cancelError) return NextResponse.json({ success: true, note: t("orders.stockReturnedPaid") });
        if (/order_already_cancelled/.test(cancelError.message)) {
          return NextResponse.json({ error: t("orders.alreadyCancelled") }, { status: 409 });
        }
        if (cancelError.code !== "PGRST202") throw new Error(cancelError.message);
        // Before migration 0066 the function does not exist: the old path
        // below (stock only, guarded by a conditional status update).
      }
      const priorExtra = ((existingRow as Record<string, unknown>).extra ?? {}) as Record<string, unknown>;
      const { data: claimed, error } = await admin
        .from("orders")
        .update({
          order_status: status,
          ...(refundId ? { extra: { ...priorExtra, cancellationRefund: { refundId, at: Date.now() } } } : {}),
        })
        .eq("id", id)
        .neq("order_status", "cancelled")
        .select("id");
      if (error) throw new Error(error.message);
      if (!claimed || claimed.length === 0) return NextResponse.json({ error: t("orders.alreadyCancelled") }, { status: 409 });
      if (paidOrder) {
        // Gift cards bought in a refunded order must not stay spendable.
        if (refundId) {
          await admin.from("gift_cards").update({ status: "suspended" }).eq("order_id", id).eq("status", "active");
        }
        for (const line of existing.lines) {
          if (line.kind !== "physical" || !isUuid(line.productId)) continue;
          const { data: productRow } = await admin.from("products").select("stock").eq("id", line.productId).maybeSingle();
          if (productRow) {
            await admin.from("products").update({ stock: Number(productRow.stock || 0) + line.quantity }).eq("id", line.productId);
          }
        }
        return NextResponse.json({ success: true, note: t("orders.stockReturnedPaid") });
      }
      return NextResponse.json({ success: true });
    }

    const { error } = await admin.from("orders").update({ order_status: status }).eq("id", id).eq("business_id", user.uid).neq("order_status", "cancelled");
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("orders.updateFailed"), locale) }, { status: serverErrorStatus(error) }); }
}
