import "server-only";

import { unstable_cache } from "next/cache";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { PUBLIC_CITY_COLUMNS, publicCitiesFromRows, publishedCategories } from "@/lib/publicCities";

/**
 * Cities with at least one published listing (src/lib/publicCities.ts),
 * cached for five minutes across requests. Throws on a database error:
 * unstable_cache does not keep a thrown result, so a blip cannot pin an
 * empty list (the same rule as localSeoServer.ts).
 */
async function loadPublicCities() {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select(PUBLIC_CITY_COLUMNS)
    .eq("listing_status", "published");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Record<string, unknown>[];
  return { cities: publicCitiesFromRows(rows), categories: publishedCategories(rows) };
}

export const getPublicCities = unstable_cache(loadPublicCities, ["public-cities-v1"], { revalidate: 300 });
