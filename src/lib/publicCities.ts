/**
 * The cities a CUSTOMER search box may suggest: only cities that have at least
 * one published listing (owner, 30 Nov 2026: "only show city names in the
 * search box if there is a listing in that city").
 *
 * "Published" is the public API's own rule - isPublishedBusinessRow in
 * publicDataSafety.mjs: listing_status = published, not rejected/suspended
 * and, in production, not a test record - so hidden, draft, suspended and
 * test listings never put a city in the list.
 *
 * Names are grouped Turkish-aware (foldForSearch: "istanbul", "İstanbul",
 * " ISTANBUL " are one city). The name shown is the platform's curated
 * spelling when the city is in the pick list (locations.ts keeps "Istanbul"
 * ASCII, shown as "İstanbul" to Turkish readers by cityDisplayName), else the
 * spelling most listings use. /discover compares with searchEquals, so any
 * spelling filters the same listings.
 *
 * Only the city name and a count leave the server - no business data.
 * Pure and relative-import only, so node --test can load it.
 */

import { isPublishedBusinessRow } from "./publicDataSafety.mjs";
import { customSearchCategories } from "./searchCategories.ts";
import { foldForSearch } from "./textSearch.ts";
import { cityNames } from "./locations.ts";

export function publishedCategories(rows: readonly Record<string, unknown>[], production?: boolean) {
  return [...new Set(rows.filter(row => isPublishedBusinessRow(row, production))
    .flatMap(row => customSearchCategories(row.extra as Record<string, unknown> | null)))];
}

export interface PublicCity {
  /** The name to show and to put in ?city= (stored spelling). */
  name: string;
  /** Number of published listings in the city. */
  count: number;
}

/** The columns isPublishedBusinessRow and the city lookup need. */
export const PUBLIC_CITY_COLUMNS = "business_name, company_name, slug, borough, listing_status, trust_state, matching_profile, extra";

const CURATED = new Map<string, string>();
for (const names of Object.values(cityNames)) {
  for (const name of names) if (!CURATED.has(foldForSearch(name))) CURATED.set(foldForSearch(name), name);
}

/** The city a listing is in: matching_profile.city, else the legacy borough column (as /discover reads it). */
export function listingCity(row: Record<string, unknown>): string {
  const profile = row.matching_profile && typeof row.matching_profile === "object" ? (row.matching_profile as Record<string, unknown>) : {};
  const raw = typeof profile.city === "string" && profile.city.trim() ? profile.city : typeof row.borough === "string" ? row.borough : "";
  return raw.trim().replace(/\s+/g, " ");
}

/**
 * Published listings -> one entry per city, alphabetical (it fills a pick list).
 * `production` is passed through to isPublishedBusinessRow (it defaults to
 * NODE_ENV there, exactly as /api/businesses does).
 */
export function publicCitiesFromRows(rows: readonly Record<string, unknown>[], production?: boolean): PublicCity[] {
  const groups = new Map<string, { count: number; spellings: Map<string, number> }>();
  for (const row of rows) {
    if (!(production === undefined ? isPublishedBusinessRow(row) : isPublishedBusinessRow(row, production))) continue;
    const city = listingCity(row);
    const key = foldForSearch(city);
    if (!key) continue;
    const group = groups.get(key) ?? { count: 0, spellings: new Map<string, number>() };
    group.count += 1;
    group.spellings.set(city, (group.spellings.get(city) ?? 0) + 1);
    groups.set(key, group);
  }
  const out: PublicCity[] = [];
  for (const [key, group] of groups) {
    const common = [...group.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    const name = CURATED.get(key) ?? (common === common.toLowerCase() ? common.charAt(0).toUpperCase() + common.slice(1) : common);
    out.push({ name, count: group.count });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
