import { NextResponse } from "next/server";
import { stripeCurrency } from "@/lib/markets";
import { OFFER_VOUCHER_PURPOSE } from "@/lib/offerVoucherServer";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { chargeLocationFor, getVendorPaymentAccount, resolveCustomerTier } from "@/lib/paymentsServer";
import { isOwnKeysLedger } from "@/lib/connectRouting";
import { BOOKABLE_BUSINESS_COLUMNS } from "@/lib/bookingServer";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { canCreateOffers } from "@/lib/plans";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Creates a real Stripe Checkout Session for purchasing a special_offers deal.
// Offer pricing and payout destinations are always read from trusted
// server-side records (Supabase, service role) - the browser never chooses
// where marketplace funds are sent. The voucher is issued server-side after
// payment is confirmed in /api/checkout/confirm.
export async function POST(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(req, ["customer"]);
    // Offer checkout opens a Stripe session and reserves stock — throttle so a
    // single account cannot spin up sessions in a loop (promo oracle / DoS).
    await enforceDurableRateLimit(`checkout:${user.uid}`, 30, 15 * 60 * 1000);

    const { offerId, customerName } = await req.json();
    if (!offerId || typeof offerId !== "string") {
      return NextResponse.json({ error: t("boost.missingOfferId") }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const { data: offer, error: offerError } = await admin
      .from("special_offers")
      .select("id, business_id, title, discounted_price, quantity, sold, status, expires_at, currency")
      .eq("id", offerId)
      .maybeSingle();
    if (offerError) throw new Error(offerError.message);
    if (!offer || offer.status !== "active") {
      return NextResponse.json({ error: t("checkout.dealGone") }, { status: 404 });
    }

    if (!offer.expires_at || new Date(offer.expires_at).getTime() <= Date.now()) {
      return NextResponse.json({ error: t("checkout.dealExpired") }, { status: 400 });
    }
    const sold = typeof offer.sold === "number" ? offer.sold : 0;
    if (offer.quantity != null && sold >= offer.quantity) {
      return NextResponse.json({ error: t("checkout.dealSoldOut") }, { status: 400 });
    }

    // M5: the business must still be live (published, not suspended by
    // trust review) and on a plan that runs offers. A downgraded or
    // suspended business's leftover offer is not sold.
    const { data: business } = await admin
      .from("businesses")
      .select(BOOKABLE_BUSINESS_COLUMNS)
      .eq("id", offer.business_id)
      .maybeSingle();
    if (!business || !isPublishedBusinessRow(business) || !canCreateOffers(await resolveBusinessPlan(String(offer.business_id)))) {
      return NextResponse.json({ error: t("checkout.dealGone") }, { status: 404 });
    }
    const businessName = String(business?.business_name || business?.company_name || "this business");

    // Where the money goes is derived from the offer owner in trusted server
    // data. A business that does not take card payments (cash only, Stripe not
    // connected or not ready, or Turkey - no Stripe accounts there) is never
    // charged for online: those offers are redeemed and paid at the venue.
    // r58: own Stripe keys > Connect > pay at the venue.
    const vendor = await getVendorPaymentAccount(offer.business_id);
    // The offer must be priced in the business's market currency (GBP for the
    // UK, EUR for Europe): a lira or mismatched price is never charged online.
    if (!vendor?.accountId || !vendor.chargesEnabled || !vendor.onlinePayments || !vendor.cardEnabled || stripeCurrency(offer.currency) !== vendor.currency) {
      return NextResponse.json(
        { error: t("checkout.payAtVenue"), venueOnly: true },
        { status: 400 }
      );
    }

    const origin = req.headers.get("origin") || new URL(req.url).origin;
    const amount = Math.round(Number(offer.discounted_price) * 100);

    // The customer pays exactly the listed price and the business receives all
    // of it - no commission, no application fee. On an owner-controlled
    // account the session is created ON the business's Stripe account (a
    // direct charge); a legacy Express account gets a destination charge.
    const tier = await resolveCustomerTier(user.uid, offer.business_id);
    const { stripe, routing } = chargeLocationFor(vendor);
    // The success page must know which account to read the session from (and,
    // for the business's own keys, which business's key to read it with).
    const accountParam = routing.directAccount
      ? `&acct=${encodeURIComponent(routing.directAccount)}${isOwnKeysLedger(routing.directAccount) ? `&biz=${encodeURIComponent(String(offer.business_id))}` : ""}`
      : "";

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: vendor.currency,
            product_data: {
              name: offer.title,
              description: `Deal at ${businessName}`,
            },
            unit_amount: amount,
          },
          quantity: 1,
        },
      ],
      customer_email: user.email || undefined,
      success_url: `${origin}/offers/${offerId}/success?session_id={CHECKOUT_SESSION_ID}${accountParam}`,
      cancel_url: `${origin}/offers/${offerId}`,
      metadata: {
        // Lets the webhook issue the voucher even if the buyer never returns
        // to the success page (closed tab, failed redirect).
        purpose: OFFER_VOUCHER_PURPOSE,
        locale,
        offerId,
        businessId: offer.business_id,
        customerId: user.uid,
        customerName: customerName || "",
        customerEmail: user.email || "",
        customerTier: tier,
      },
      // Destination only (legacy). Never an application fee.
      ...(routing.directAccount ? {} : { payment_intent_data: { ...routing.intentData } }),
    }, routing.requestOptions);

    return NextResponse.json({ url: session.url });
  } catch (error: unknown) {
    console.error("checkout error:", error);
    const message = publicErrorMessage(error, t("checkout.startFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
