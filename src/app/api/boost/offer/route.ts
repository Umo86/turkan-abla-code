import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, requireServerRole, enforceDurableRateLimit, serverErrorStatus } from "@/lib/serverAuth";
import { OFFER_BOOST_DAYS, getPlatformPricing } from "@/lib/platformPricing";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Starts a one-off Checkout Session for a business to pin one of its own offers
 * to the top of /offers for OFFER_BOOST_DAYS.
 *
 * The price is read server-side from platformConfig and the offer's ownership is
 * verified against trusted data, so neither can be influenced by the caller. No
 * Connect transfer_data: this is platform revenue, so funds stay on the platform
 * account.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`boost-offer:${user.uid}`, 20, 60 * 60 * 1000);

    const { offerId } = await request.json();
    if (!offerId || typeof offerId !== "string") {
      return NextResponse.json({ error: t("boost.missingOfferId") }, { status: 400 });
    }

    const { data: offer, error: offerError } = await getSupabaseAdmin()
      .from("special_offers")
      .select("id, business_id, title, status, expires_at")
      .eq("id", offerId)
      .maybeSingle();
    if (offerError) throw new Error(offerError.message);
    if (!offer) {
      return NextResponse.json({ error: t("boost.offerGone") }, { status: 404 });
    }
    if (String(offer.business_id) !== user.uid) {
      return NextResponse.json({ error: t("boost.ownOffersOnly") }, { status: 403 });
    }
    // Featuring pins an offer ABOVE the others, so there has to be a live offer
    // to pin: an unpublished one would buy top placement for something nobody
    // can open. Publishing it first is free - it comes with the plan.
    if (offer.status !== "active") {
      return NextResponse.json({ error: t("boost.publishFirst") }, { status: 400 });
    }
    if (!offer.expires_at || new Date(offer.expires_at).getTime() <= Date.now()) {
      return NextResponse.json({ error: t("boost.offerExpired") }, { status: 400 });
    }

    const pricing = await getPlatformPricing();
    const origin = request.headers.get("origin") || new URL(request.url).origin;

    const session = await getStripe().checkout.sessions.create({
      mode: "payment",
      line_items: [{
        price_data: {
          currency: "gbp",
          product_data: {
            name: `Featured offer placement (${OFFER_BOOST_DAYS} days)`,
            description: `Pins "${offer.title}" to the top of Turkan Abla offers for ${OFFER_BOOST_DAYS} days.`,
          },
          unit_amount: pricing.offerBoost7dMinor,
        },
        quantity: 1,
      }],
      customer_email: user.email || undefined,
      success_url: `${origin}/dashboard?boost=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/dashboard?boost=cancelled`,
      metadata: {
        purpose: "offer_boost",
        offerId,
        businessId: user.uid,
        days: String(OFFER_BOOST_DAYS),
      },
    });

    return NextResponse.json({ url: session.url });
  } catch (error: unknown) {
    console.error("offer boost checkout error:", error);
    const message = publicErrorMessage(error, t("boost.startFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
