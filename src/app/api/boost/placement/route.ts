import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, requireServerRole, enforceDurableRateLimit, serverErrorStatus } from "@/lib/serverAuth";
import {
  CATEGORY_SLOT_CAP,
  HOMEPAGE_SLOT_CAP,
  PLACEMENT_DURATIONS,
  getPlatformPricing,
  isPlacementDuration,
  isPlacementKind,
  placementPriceMinor,
  placementSlotCap,
} from "@/lib/platformPricing";
import { activePlacementsForListing, placementSlotsTaken } from "@/lib/placementSlotsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/** The `businesses` fields this route needs, in one read. */
type PromotionRow = {
  matching_profile: { services?: Array<{ category?: string }> } | null;
  extra: Record<string, unknown> | null;
};

async function readPromotionRow(businessId: string): Promise<PromotionRow> {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select("matching_profile, extra")
    .eq("id", businessId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as PromotionRow | null) ?? { matching_profile: null, extra: null };
}

/**
 * The categories a business is allowed to buy the top slot in: its own primary
 * category plus whatever its services fall under. Buying the top of an unrelated
 * category would be paid placement in front of the wrong customers, which is
 * worse for the marketplace than the slot is worth.
 *
 * Reads `businesses` - the same record the public listing renders from - so this
 * can never offer a category the listing does not actually match on. It used to
 * read the Firestore `users` doc, which no longer exists on this branch, so
 * every category slot was rejected as ineligible.
 */
function eligibleCategories(row: PromotionRow): string[] {
  const extra = (row.extra ?? {}) as Record<string, unknown>;
  const services = Array.isArray(row.matching_profile?.services) ? row.matching_profile.services : [];
  const categories = new Set<string>();
  if (typeof extra.primaryCategory === "string" && extra.primaryCategory) categories.add(extra.primaryCategory);
  for (const entry of Array.isArray(extra.secondaryCategories) ? extra.secondaryCategories : []) {
    if (typeof entry === "string" && entry) categories.add(entry);
  }
  for (const service of services) {
    if (typeof service?.category === "string" && service.category) categories.add(service.category);
  }
  return [...categories];
}

/** Current promotion state plus the prices, categories and live slot counts the panel needs. */
export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);

    const row = await readPromotionRow(user.uid);
    const extra = (row.extra ?? {}) as Record<string, unknown>;
    const categories = eligibleCategories(row);

    // The business's own live holdings now come from placement_slots, not the
    // dead extra.placements blob - returned in the same { homepage: { until },
    // category: { until, category } } shape the panel already consumes.
    const holdings = (await activePlacementsForListing()).get(user.uid);
    const placements: Record<string, { until: number; category?: string }> = {};
    if (holdings?.homepage) placements.homepage = { until: holdings.homepage };
    if (holdings?.category) placements.category = { until: holdings.category.until, category: holdings.category.name };

    return NextResponse.json({
      searchBoost: extra.searchBoost ?? null,
      placements,
      categories,
      durations: PLACEMENT_DURATIONS,
      homepageSlots: { cap: HOMEPAGE_SLOT_CAP, taken: await placementSlotsTaken("homepage") },
      categorySlots: Object.fromEntries(
        await Promise.all(
          categories.map(async (category) => [
            category,
            { cap: CATEGORY_SLOT_CAP, taken: await placementSlotsTaken("category", category) },
          ])
        )
      ),
    });
  } catch (error: unknown) {
    console.error("placement state error:", error);
    const message = publicErrorMessage(error, t("boost.placementLoadFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

/**
 * Sells a marketplace placement slot - the homepage or the top of one service
 * category, for 7 or 30 fixed days. Supply is capped (6 homepage, 4 per
 * category, from platformPricing.ts), enforced hard by claim_placement_slot at
 * grant time; this route only pre-screens so nobody pays for an obviously
 * full surface.
 *
 * Same one-off Checkout mechanism as offer_boost, and likewise platform revenue,
 * so there is deliberately no Connect transfer_data. Prices are read server-side
 * from platform_config; the caller only names which slot and duration it wants.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`boost-placement:${user.uid}`, 20, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    if (!isPlacementKind(body.kind)) {
      return NextResponse.json({ error: t("boost.choosePlacement") }, { status: 400 });
    }
    const kind = body.kind;
    if (!isPlacementDuration(body.duration)) {
      return NextResponse.json({ error: t("boost.chooseDuration") }, { status: 400 });
    }
    const duration = body.duration;
    const days = PLACEMENT_DURATIONS[duration];
    const category = typeof body.category === "string" ? body.category.trim().slice(0, 80) : "";
    if (kind === "category" && !category) {
      return NextResponse.json({ error: t("boost.chooseCategory") }, { status: 400 });
    }

    // Only a published listing is worth promoting - and paying to promote a
    // draft would be an obvious complaint.
    const { data: business, error: readError } = await getSupabaseAdmin()
      .from("businesses")
      .select("business_name, listing_status")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!business || business.listing_status !== "published") {
      return NextResponse.json(
        { error: t("boost.publishListingFirst") },
        { status: 409 }
      );
    }

    const holdings = (await activePlacementsForListing()).get(user.uid);

    if (kind === "category") {
      const allowed = eligibleCategories(await readPromotionRow(user.uid));
      if (!allowed.includes(category)) {
        return NextResponse.json(
          { error: t("boost.categoryNotOffered"), categories: allowed },
          { status: 400 }
        );
      }
      // One live category slot per business. Extending the category it already
      // tops is fine; buying a second category while the first is live is not -
      // that would let one business quietly occupy scarce slots everywhere.
      if (holdings?.category && holdings.category.name !== category) {
        return NextResponse.json({ error: t("boost.categoryAlreadyLive") }, { status: 409 });
      }
    }

    // SOFT sold-out check - ADVISORY ONLY. The hard, race-proof check lives in
    // the claim_placement_slot SQL function (advisory lock + count under it) at
    // grant time; this one exists so a business is not sent to Stripe for a
    // surface that is already visibly full. A holder extending its own slot is
    // always allowed through - an extension never consumes a slot.
    const alreadyHolds = kind === "homepage" ? Boolean(holdings?.homepage) : holdings?.category?.name === category;
    if (!alreadyHolds) {
      const taken = await placementSlotsTaken(kind, kind === "category" ? category : undefined);
      if (taken >= placementSlotCap(kind)) {
        return NextResponse.json({ error: t("boost.slotsSoldOut") }, { status: 409 });
      }
    }

    const pricing = await getPlatformPricing();
    const amountMinor = placementPriceMinor(pricing, kind, duration);
    const origin = request.headers.get("origin") || new URL(request.url).origin;

    const label = kind === "homepage" ? "Homepage placement" : `Top of ${category}`;

    const session = await getStripe().checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "gbp",
            product_data: {
              name: `${label} (${days} days)`,
              description:
                kind === "homepage"
                  ? `Features ${business.business_name || "your business"} on the Turkan Abla homepage for ${days} days.`
                  : `Places ${business.business_name || "your business"} at the top of ${category} for ${days} days.`,
            },
            unit_amount: amountMinor,
          },
          quantity: 1,
        },
      ],
      customer_email: user.email || undefined,
      // `slot`, not `placement`: /api/boost/search already returns to
      // ?placement=success for the recurring search subscription, and two
      // different products sharing one flag makes the dashboard confirm the
      // wrong purchase. ?tab=growth lands the buyer on the growth tab, where
      // the featured-slots card that owns the confirm effect lives.
      success_url: `${origin}/dashboard?tab=growth&slot=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/dashboard?tab=growth&slot=cancelled`,
      metadata: {
        purpose: "placement_boost",
        businessId: user.uid,
        kind,
        category,
        duration,
        days: String(days),
      },
    });

    return NextResponse.json({ url: session.url, amountMinor, days });
  } catch (error: unknown) {
    console.error("placement boost error:", error);
    const message = publicErrorMessage(error, t("boost.placementPurchaseFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
