/**
 * Prices the platform charges businesses for paid promotion. Stored in
 * `platformConfig/pricing` so a super admin can change them from /gs without a
 * deploy, and merged over these defaults so a missing or partial doc can never
 * break checkout.
 *
 * These values are always read server-side at charge time. The client is never
 * trusted to supply a price - it only ever displays what this returns.
 *
 * No top-level runtime imports on purpose: the pricing table and the slot
 * caps are imported by tests/placements.test.mjs under node --test, which can
 * resolve neither the "@/" alias nor "server-only" (same rule as plans.ts and
 * promotionsServer.ts). The Supabase client is loaded lazily inside
 * getPlatformPricing, which the tests never execute.
 */
const getAdmin = async () => (await import("@/lib/supabaseAdmin")).getSupabaseAdmin();

export interface PlatformPricing {
  /** One-off charge to pin a single offer to the top for 7 days. */
  offerBoost7dMinor: number;
  /** Recurring weekly charge for priority placement in search results. */
  searchBoostWeeklyMinor: number;
  /** Recurring monthly charge for priority placement in search results. */
  searchBoostMonthlyMinor: number;
  /** One-off charge for a 7-day slot on the marketplace homepage. */
  homepagePlacementWeeklyMinor: number;
  /** One-off charge for a 30-day slot on the marketplace homepage. */
  homepagePlacementMonthlyMinor: number;
  /** One-off charge for a 7-day slot at the top of one service category. */
  categoryPlacementWeeklyMinor: number;
  /** One-off charge for a 30-day slot at the top of one service category. */
  categoryPlacementMonthlyMinor: number;
  /** One-off charge to email the opted-in customer mailing list once. */
  emailBlastMinor: number;
  currency: "GBP";
}

export const DEFAULT_PLATFORM_PRICING: PlatformPricing = {
  // RUNNING an offer is included in the plan (plans.ts: offersPerMonth and
  // offerMaxDays) and costs nothing - the £7 seven-day listing fee is gone.
  // FEATURING one, which pins it above everybody else's, is still a £5 add-on:
  // a different product, sold to businesses that already have the offer live.
  // TR businesses pay the same - this is platform revenue billed in GBP, like
  // their plan.
  // EU businesses pay these in GBP too: every platform fee is billed in
  // sterling on the UK account, in every market (src/lib/markets.ts).
  offerBoost7dMinor: 500,
  searchBoostWeeklyMinor: 1500,
  searchBoostMonthlyMinor: 4500,
  // Placement slots are capacity-limited (6 homepage, 4 per category - the
  // caps below), which is what justifies these prices. Category above homepage
  // is DELIBERATE - the owner's pricing: a category top slot is shown to
  // customers already looking for exactly that service, so it converts better
  // than the general-audience homepage.
  homepagePlacementWeeklyMinor: 6500,
  homepagePlacementMonthlyMinor: 20000,
  categoryPlacementWeeklyMinor: 8000,
  categoryPlacementMonthlyMinor: 25000,
  emailBlastMinor: 5000,
  currency: "GBP",
};

/** Days a single offer boost purchase lasts. */
export const OFFER_BOOST_DAYS = 7;

/** Guard rail so a fat-fingered admin edit can't create a £10,000 charge. */
const MAX_PRICE_MINOR = 100_000;

export const PRICE_FIELDS = [
  "offerBoost7dMinor",
  "searchBoostWeeklyMinor",
  "searchBoostMonthlyMinor",
  "homepagePlacementWeeklyMinor",
  "homepagePlacementMonthlyMinor",
  "categoryPlacementWeeklyMinor",
  "categoryPlacementMonthlyMinor",
  "emailBlastMinor",
] as const;

/** Placement products sold as one-off fixed-length slots. */
export const PLACEMENT_KINDS = ["homepage", "category"] as const;
export type PlacementKind = (typeof PLACEMENT_KINDS)[number];

export function isPlacementKind(value: unknown): value is PlacementKind {
  return typeof value === "string" && (PLACEMENT_KINDS as readonly string[]).includes(value);
}

/** The two windows a placement slot is sold in, in days. */
export const PLACEMENT_DURATIONS = { week: 7, month: 30 } as const;
export type PlacementDuration = keyof typeof PLACEMENT_DURATIONS;

export function isPlacementDuration(value: unknown): value is PlacementDuration {
  return typeof value === "string" && value in PLACEMENT_DURATIONS;
}

/**
 * The slot caps: how many businesses can hold each surface at once. THE ONLY
 * HOME of these numbers - claim_placement_slot (migration 0020) takes them as
 * p_cap rather than hard-coding a copy, so the sales copy, the dashboard
 * scarcity line and the database check can never disagree.
 */
export const HOMEPAGE_SLOT_CAP = 6;
export const CATEGORY_SLOT_CAP = 4;

export function placementSlotCap(kind: PlacementKind): number {
  return kind === "homepage" ? HOMEPAGE_SLOT_CAP : CATEGORY_SLOT_CAP;
}

export function placementPriceMinor(
  pricing: PlatformPricing,
  kind: PlacementKind,
  duration: PlacementDuration
): number {
  if (kind === "homepage") {
    return duration === "week" ? pricing.homepagePlacementWeeklyMinor : pricing.homepagePlacementMonthlyMinor;
  }
  return duration === "week" ? pricing.categoryPlacementWeeklyMinor : pricing.categoryPlacementMonthlyMinor;
}

export type PriceField = (typeof PRICE_FIELDS)[number];

/** True when `value` is a whole number of pence within the allowed range. */
export function isValidPriceMinor(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_PRICE_MINOR;
}

export async function getPlatformPricing(): Promise<PlatformPricing> {
  try {
    const admin = await getAdmin();
    const { data: row } = await admin.from("platform_config").select("value").eq("key", "pricing").maybeSingle();
    const data = (row?.value && typeof row.value === "object" ? row.value : {}) as Record<string, unknown>;
    const merged = { ...DEFAULT_PLATFORM_PRICING };
    for (const field of PRICE_FIELDS) {
      if (isValidPriceMinor(data[field])) merged[field] = data[field] as number;
    }
    return merged;
  } catch (error) {
    // Never let a config read failure block a purchase.
    console.error("platform pricing read failed, using defaults:", error);
    return { ...DEFAULT_PLATFORM_PRICING };
  }
}
