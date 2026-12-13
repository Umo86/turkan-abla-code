import { safeOfferImageUrl } from "@/lib/offerRules";
import { NextResponse } from "next/server";
import { effectivePaymentMethodsForRow } from "@/lib/paymentMethods";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { isOfferBoosted, type OfferRow } from "@/lib/offersServer";
import { canFeatureOffers } from "@/lib/plans";
import { resolveBusinessPlans } from "@/lib/subscriptionsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { withOwnCardState } from "@/lib/businessStripeKeysServer";

export const dynamic = "force-dynamic";

/**
 * The public offers feed for /offers.
 *
 * Supabase now, not Firestore: offers are written by /api/business/offers, so
 * this is the same store the writers use. Only 'active' offers still inside
 * their run window are shown - the window is the business's PLAN allowance
 * (7 days on Small, 30 on Big), not a paid listing - and only for businesses
 * that are themselves published.
 */
export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from("special_offers")
      .select(
        "id, business_id, title, description, original_price, discounted_price, currency, offer_type, services, quantity, sold, is_flash_sale, session_count, image_url, status, expires_at, boosted_at, extra"
      )
      .eq("status", "active")
      .limit(500);
    if (error) throw new Error(error.message);

    const now = Date.now();
    const liveOffers = ((data ?? []) as OfferRow[]).filter((offer) => {
      const ends = offer.expires_at ? new Date(offer.expires_at).getTime() : 0;
      return Number.isFinite(ends) && ends > now;
    });

    const businessIds = [...new Set(liveOffers.map((offer) => offer.business_id))];
    const { data: businessRows, error: bizError } = businessIds.length
      ? await admin
          .from("businesses")
          .select("id, business_name, company_name, slug, logo, header_image, borough, listing_status, trust_state, matching_profile, stripe_connect_account_id, stripe_connect_charges_enabled, payment_methods, extra")
          .in("id", businessIds)
      : { data: [], error: null };
    if (bizError) throw new Error(bizError.message);

    // Own keys' card state from the USABLE saved keys (G1/G3).
    const publicBusinesses = new Map(
      (await withOwnCardState((businessRows ?? []) as Record<string, unknown>[]))
        .filter((row) => isPublishedBusinessRow(row))
        .map((row) => [String(row.id), row]),
    );

    // Featured offers are a Big-plan perk: they rank right after paid boosts.
    const plans = await resolveBusinessPlans([...publicBusinesses.keys()]);

    const offers = liveOffers.flatMap((offer) => {
      const business = publicBusinesses.get(offer.business_id);
      if (!business) return [];
      const originalPrice = Number(offer.original_price || 0);
      const discountedPrice = Number(offer.discounted_price || 0);
      if (originalPrice <= 0 || discountedPrice < 0 || discountedPrice >= originalPrice) return [];
      const remaining = typeof offer.quantity === "number" ? Math.max(0, offer.quantity - Number(offer.sold || 0)) : null;
      if (remaining === 0) return [];

      const matchingProfile = (business.matching_profile ?? {}) as Record<string, unknown>;
      return [{
        id: offer.id,
        businessId: offer.business_id,
        businessSlug: String(business.slug || ""),
        businessName: String(business.business_name || business.company_name || "Beauty Business"),
        businessLocation: String(matchingProfile.city || business.borough || ""),
        title: String(offer.title || "Special offer"),
        description: String(offer.description || ""),
        originalPrice,
        discountedPrice,
        currency: offer.currency || String(matchingProfile.currency || "GBP"),
        expiresAt: offer.expires_at,
        remaining,
        offerType: offer.offer_type || "services",
        services: Array.isArray(offer.services)
          ? (offer.services as Record<string, unknown>[]).map((service) => ({
              name: String(service.name || "Service"),
              duration: Number(service.duration || 0),
              // Shown on the deal page's "What's included" list.
              price: Number(service.price || 0),
            }))
          : [],
        giftCardValue: typeof (offer.extra as Record<string, unknown> | null)?.giftCardValue === "number"
          ? Number((offer.extra as Record<string, unknown>).giftCardValue)
          : null,
        isFlashSale: offer.is_flash_sale === true,
        sessionCount: typeof offer.session_count === "number" ? offer.session_count : null,
        savingPercent: Math.round(((originalPrice - discountedPrice) / originalPrice) * 100),
        // Only the business's own upload (M6); any other link shows the fallback photo.
        imageUrl: safeOfferImageUrl(offer.image_url, String(offer.business_id)),
        businessImage: String(business.header_image || business.logo || ""),
        // No card payments (a cash-only business, Stripe not connected or not
        // ready, or Turkey) -> the offer is redeemed and paid at the venue, and
        // /api/checkout refuses it. The UI must show "book at the venue".
        venueOnly: !((business.stripe_connect_account_id || business.own_stripe_charges_enabled === true) && effectivePaymentMethodsForRow(business).card),
        // Paid placement. Surfaced so the UI can label it as promoted, which is
        // required when ranking is influenced by payment.
        isBoosted: isOfferBoosted(offer),
        isFeatured: canFeatureOffers(plans.get(offer.business_id) ?? "free"),
        boostedAt: Number(offer.boosted_at || 0),
      }];
    });

    // Ranked server-side so every client gets the same paid-placement order:
    // boosted first (most recently purchased on top), then featured (Big
    // plan), then flash sales, then whatever ends soonest.
    offers.sort((a, b) => {
      if (a.isBoosted !== b.isBoosted) return a.isBoosted ? -1 : 1;
      if (a.isBoosted && b.isBoosted) return b.boostedAt - a.boostedAt;
      if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
      if (a.isFlashSale !== b.isFlashSale) return a.isFlashSale ? -1 : 1;
      const aEnds = new Date(a.expiresAt ?? "").getTime() || now;
      const bEnds = new Date(b.expiresAt ?? "").getTime() || now;
      return aEnds - bEnds;
    });

    return NextResponse.json(
      { offers },
      // Short cache: a business that just paid to be boosted should see it near-instantly.
      { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=120" } },
    );
  } catch (error) {
    console.error("public offers error:", error);
    return NextResponse.json(
      { error: t("offers.publicUnavailable"), retryable: true },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } },
    );
  }
}
