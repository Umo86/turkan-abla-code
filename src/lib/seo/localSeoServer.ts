import "server-only";

import { unstable_cache } from "next/cache";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { toSeoBusiness, type SeoBusiness } from "./localSeo";

const COLUMNS =
  "id, business_name, company_name, slug, borough, header_image, logo, listing_status, trust_state, rating_sum, rating_count, matching_profile, extra";

/**
 * Published businesses, reduced to what a landing page needs.
 *
 * Uses the SAME gate as /api/businesses (listing_status = published, not
 * rejected/suspended, and - in production - no demo/QA/seed markers), so a
 * fixture listing can never be indexed under a category page. Throws on a
 * database error: unstable_cache does not cache a thrown result, so a blip
 * cannot pin an empty list (and therefore a noindex) for ten minutes.
 */
async function loadBusinesses(): Promise<SeoBusiness[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select(COLUMNS)
    .eq("listing_status", "published");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[])
    .filter((row) => isPublishedBusinessRow(row))
    .map(toSeoBusiness)
    .filter((business): business is SeoBusiness => business !== null);
}

export const getSeoBusinesses = unstable_cache(loadBusinesses, ["local-seo-businesses"], { revalidate: 600 });
