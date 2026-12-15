import type { BusinessMatchingProfile, PublicBusinessDTO, TrustState } from "@/lib/onboarding";
// RELATIVE runtime import - node --test type-strips this file and cannot
// resolve `@/` aliases (the onboarding import above survives only because it
// is type-only and erased).
import { googleRatingBadge } from "./googlePlaces.ts";
import { customSearchCategories } from "./searchCategories.ts";
import { chosenPrimaryCategory } from "./businessCategory.ts";

/**
 * Maps a `public.businesses` row to the public DTO the ranker and the listing
 * UIs consume.
 *
 * Deliberately NOT `server-only`: the test suite imports `.ts` modules directly
 * via node --test, where a `server-only` import throws.
 *
 * The reason this port is cheap: `businesses.matching_profile` already holds
 * camelCase keys identical to BusinessMatchingProfile - /api/account/onboarding
 * writes the object wholesale - and `services[].price` is in MAJOR units, which
 * is exactly what rankBusinesses compares against the customer's budget. So the
 * jsonb casts straight across with no key translation.
 */

export interface BusinessRow {
  id: string;
  business_name: string | null;
  company_name: string | null;
  slug: string | null;
  logo: string | null;
  header_image: string | null;
  borough: string | null;
  listing_status: string;
  trust_state: string;
  rating_sum: number | null;
  rating_count: number | null;
  matching_profile: unknown;
  extra: Record<string, unknown> | null;
}

export function rowToPublicBusiness(row: BusinessRow): PublicBusinessDTO {
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  const profile =
    row.matching_profile && typeof row.matching_profile === "object"
      ? (row.matching_profile as BusinessMatchingProfile)
      : null;

  const services = profile?.services ?? [];
  const prices = services
    .map((service) => Number(service.price))
    .filter((price) => Number.isFinite(price) && price >= 0);

  const ratingCount = Number(row.rating_count) || 0;
  const ratingSum = Number(row.rating_sum) || 0;

  return {
    id: row.id,
    slug: row.slug || "",
    businessName: row.business_name || row.company_name || "Beauty Business",
    // Written into extra by the onboarding route; falling back to the first
    // service's category keeps older rows labelled correctly.
    primaryCategory: chosenPrimaryCategory(extra, services[0]?.category),
    customCategories: customSearchCategories(extra),
    secondaryCategories: Array.isArray(extra.secondaryCategories) ? (extra.secondaryCategories as string[]) : [],
    city: profile?.city || row.borough || "",
    area: profile?.localArea || row.borough || "",
    postcode: profile?.postcode || "",
    country: profile?.country || "GB",
    // No Supabase source for either. Verified harmless: neither the customer
    // dashboard render nor /discover's normaliser reads `description`, and
    // nothing writes `header_image` yet.
    description: "",
    headerImage: row.header_image || "",
    logo: row.logo || "",
    rating: ratingCount > 0 ? ratingSum / ratingCount : 0,
    ratingCount,
    // Same predicate as /api/businesses - the two public mappers must agree.
    googleRating: googleRatingBadge(extra, ratingCount),
    trustState: row.trust_state as TrustState,
    verified: row.trust_state === "verified",
    currency: profile?.currency || "GBP",
    startingPriceMinor: prices.length > 0 ? Math.round(Math.min(...prices) * 100) : null,
    startingServiceName: services[0]?.name || "",
    serviceCount: services.length,
    deliveryModes: profile?.deliveryModes ?? [],
    nextAvailabilityLabel: "",
    matchingProfile: profile,
  };
}
