import { NextResponse } from "next/server";
import { buildTrustedCheckout, fulfillOrder, releaseOrderReservation, reserveCheckout, type CheckoutInput } from "@/lib/commerceServer";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { chargeLocationFor } from "@/lib/paymentsServer";
import { stripeForLedger } from "@/lib/businessStripeKeysServer";
import { isOwnKeysLedger } from "@/lib/connectRouting";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  let orderId = "";
  try {
    await requireAppCheck(request); const user = await requireServerRole(request, ["customer"]);
    // Each call reserves stock (reserve_checkout increments stock_reserved),
    // released only when the Stripe session expires ~24h later. Unthrottled,
    // one customer can burst-reserve a business's whole inventory and deny
    // genuine buyers. Matches the bookings route's per-user durable limit.
    await enforceDurableRateLimit(`checkout-session:${user.uid}`, 30, 60 * 60 * 1000);
    const idempotencyKey = request.headers.get("idempotency-key") || "";
    if (!/^[A-Za-z0-9_-]{16,120}$/.test(idempotencyKey)) return NextResponse.json({ error: t("checkout.idempotencyKeyRequired") }, { status: 400 });
    const input = await request.json() as CheckoutInput & { expectedTotalMinor?: number };
    const trusted = await buildTrustedCheckout(user.uid, input);
    if (input.expectedTotalMinor !== undefined && input.expectedTotalMinor !== trusted.quote.totalMinor) {
      return NextResponse.json({error: locale === "tr" ? "Tutar değişti. Yeni tutarı kontrol edin." : "Prices changed. Review the updated total."}, {status: 409});
    }
    // A business that does not take card payments (cash only, Stripe not
    // ready, Turkey) has no way to be paid online: refused before reserving
    // stock, matching /api/checkout.
    if (!trusted.connectAccountId && trusted.quote.totalMinor > 0) return NextResponse.json({ error: t("checkout.shopNotAcceptingPayments"), venueOnly: true }, { status: 400 });
    const existing = await reserveCheckout(user.uid, trusted, idempotencyKey); orderId = existing.id;
    if (existing.stripeSessionId) {
      // Read from wherever the session was made (the business's own account for a direct charge).
      const { data: priorRow } = await getSupabaseAdmin().from("orders").select("stripe_direct_account").eq("id", orderId).maybeSingle();
      const where = await stripeForLedger(priorRow?.stripe_direct_account, trusted.input.businessId);
      const prior = await where.stripe.checkout.sessions.retrieve(existing.stripeSessionId, {}, where.requestOptions);
      return NextResponse.json({ orderId, url: prior.url, reused: true });
    }
    if (trusted.quote.totalMinor === 0) { await fulfillOrder(orderId); return NextResponse.json({ orderId, completed: true, url: `/checkout/success?order_id=${encodeURIComponent(orderId)}` }); }
    const origin = new URL(request.url).origin;
    if (!trusted.vendor) return NextResponse.json({ error: t("checkout.shopNotAcceptingPayments"), venueOnly: true }, { status: 400 });
    // The customer pays the basket total and the business receives all of it:
    // no fee line, no application fee. A direct charge is made ON the
    // business's own Stripe account (so the coupon must live there too).
    // r58: the business's own Stripe keys when saved, else Connect.
    const { stripe, routing } = chargeLocationFor(trusted.vendor);
    const accountParam = routing.directAccount
      ? `&acct=${encodeURIComponent(routing.directAccount)}${isOwnKeysLedger(routing.directAccount) ? `&biz=${encodeURIComponent(trusted.input.businessId)}` : ""}`
      : "";
    const session = await stripe.checkout.sessions.create({
      mode: "payment", customer_email: user.email || undefined,
      line_items: trusted.quote.lines.map((line) => ({ price_data: { currency: trusted.quote.currency.toLowerCase(), product_data: { name: line.name }, unit_amount: line.unitPriceMinor }, quantity: line.quantity })).concat(trusted.quote.shippingMinor > 0 ? [{ price_data: { currency: trusted.quote.currency.toLowerCase(), product_data: { name: "Shipping" }, unit_amount: trusted.quote.shippingMinor }, quantity: 1 }] : []),
      discounts: trusted.quote.benefitMinor > 0 ? [{ coupon: await stripe.coupons.create({ amount_off: trusted.quote.benefitMinor, currency: trusted.quote.currency.toLowerCase(), duration: "once", name: "Turkan Abla benefit" }, { idempotencyKey: `coupon-${orderId}`, ...routing.requestOptions }).then((coupon) => coupon.id) }] : undefined,
      success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}${accountParam}`,
      cancel_url: `${origin}/business/${trusted.input.businessId}?checkout=cancelled&order_id=${orderId}`,
      metadata: { orderId, customerId: user.uid, businessId: trusted.input.businessId, customerTier: trusted.customerTier },
      ...(trusted.input.fulfillment === "shipping" ? { shipping_address_collection: { allowed_countries: trusted.shippingSettings!.supportedCountries as ("GB" | "TR")[] } } : {}),
      // Legacy destination charge only; never an application fee.
      ...(routing.directAccount ? {} : { payment_intent_data: { ...routing.intentData } }),
    }, { idempotencyKey: `checkout-${orderId}`, ...routing.requestOptions });
    const { error: sessionSaveError } = await getSupabaseAdmin().from("orders").update({ stripe_session_id: session.id, stripe_direct_account: routing.directAccount }).eq("id", orderId);
    if (sessionSaveError) throw new Error(sessionSaveError.message);
    return NextResponse.json({ orderId, url: session.url });
  } catch (error) { if (orderId) await releaseOrderReservation(orderId).catch(() => undefined); return NextResponse.json({ error: publicErrorMessage(error, t("checkout.sessionStartFailed"), locale) }, { status: serverErrorStatus(error) === 500 ? 400 : serverErrorStatus(error) }); }
}
