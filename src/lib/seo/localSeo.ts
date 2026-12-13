/**
 * Programmatic local SEO: /services/[category]/[city](/[area]).
 *
 * Pure and dependency-light on purpose (relative ".ts" imports only, no
 * `@/` alias, no next/*) so `node --test` can load it - the slug <-> data
 * mapping is the one thing that must never silently drift, because a slug that
 * stops resolving turns an indexed URL into a 404.
 *
 * URLs stay ENGLISH in both languages ("lashes-and-brows", "london",
 * "enfield"); only the rendered copy is localised. The locale lives in a
 * cookie, not in the path, so there is one URL per page and no hreflang set.
 */

import { londonBoroughs, serviceCategories } from "../constants.ts";
import { listImageUrl } from "../businessImages.ts";
import { canonicalAreaName } from "../locations.ts";
import { bestOffPeakPercent } from "../offPeakDiscounts.ts";
import type { OffPeakDiscountRule } from "../offPeakDiscounts.ts";

export type SeoLocale = "en" | "tr";

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export interface SeoCategory {
  slug: string;
  /** The stored English value - what /discover filters on. */
  name: string;
  /** Lower-case English plural noun phrase for "{plural} in {place}". */
  enPlural: string;
  /** Lower-case Turkish plural noun phrase (kuaförler, berberler, ...). */
  trPlural: string;
}

/** "Spa & Massage" -> "spa-and-massage". Diacritics folded, ampersand spelled out. */
export function slugifySeo(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Wording per category. Keyed by the stored English value so a category added
 * to constants.ts without wording here simply gets no landing page (the test
 * fails loudly) rather than a page with a half-translated heading.
 * "Other" has no page: it is not a search term.
 */
const CATEGORY_COPY: Record<string, { enPlural: string; trPlural: string }> = {
  "Hair Styling": { enPlural: "hair stylists", trPlural: "kuaförler" },
  "Hair Color": { enPlural: "hair colour specialists", trPlural: "saç boyama uzmanları" },
  "Hair Extensions": { enPlural: "hair extension specialists", trPlural: "saç kaynağı uzmanları" },
  "Barbering": { enPlural: "barbers", trPlural: "berberler" },
  "Spa & Massage": { enPlural: "massage and spa therapists", trPlural: "masaj ve spa uzmanları" },
  "Nails": { enPlural: "nail technicians", trPlural: "tırnak uzmanları" },
  "Manicure": { enPlural: "manicurists", trPlural: "manikür uzmanları" },
  "Pedicure": { enPlural: "pedicure specialists", trPlural: "pedikür uzmanları" },
  "Facials & Skin": { enPlural: "facial and skincare specialists", trPlural: "cilt bakımı uzmanları" },
  "Aesthetics": { enPlural: "aesthetics clinics", trPlural: "estetik uzmanları" },
  "Botox & Fillers": { enPlural: "botox and filler specialists", trPlural: "botoks ve dolgu uzmanları" },
  "Makeup": { enPlural: "makeup artists", trPlural: "makyaj uzmanları" },
  "Lashes & Brows": { enPlural: "lash and brow specialists", trPlural: "kaş ve kirpik uzmanları" },
  "Laser Hair Removal": { enPlural: "laser hair removal clinics", trPlural: "lazer epilasyon merkezleri" },
  "Waxing": { enPlural: "waxing specialists", trPlural: "ağda uzmanları" },
  "Threading": { enPlural: "threading specialists", trPlural: "ip epilasyonu uzmanları" },
  "Teeth Whitening": { enPlural: "teeth whitening specialists", trPlural: "diş beyazlatma uzmanları" },
  "Tanning": { enPlural: "tanning studios", trPlural: "bronzlaşma stüdyoları" },
  "Piercing": { enPlural: "piercing studios", trPlural: "piercing stüdyoları" },
  "Tattoo": { enPlural: "tattoo artists", trPlural: "dövme stüdyoları" },
};

export const SEO_CATEGORIES: readonly SeoCategory[] = serviceCategories
  .filter((name) => name !== "Other" && name in CATEGORY_COPY)
  .map((name) => ({ slug: slugifySeo(name), name, ...CATEGORY_COPY[name] }));

const CATEGORY_BY_SLUG = new Map(SEO_CATEGORIES.map((category) => [category.slug, category]));
const CATEGORY_BY_NAME = new Map(SEO_CATEGORIES.map((category) => [category.name, category]));

export function categoryFromSlug(slug: string): SeoCategory | null {
  return CATEGORY_BY_SLUG.get(slug) ?? null;
}

export function categoryFromName(name: string): SeoCategory | null {
  return CATEGORY_BY_NAME.get(name) ?? null;
}

// ---------------------------------------------------------------------------
// Cities and London boroughs
// ---------------------------------------------------------------------------

export interface SeoCity {
  slug: string;
  /** Stored value (matchingProfile.city). Istanbul/Izmir keep their ASCII spelling. */
  name: string;
  country: "GB" | "TR";
  /** Display name in Turkish, and its locative ("-de/-da") as a whole word. */
  trName: string;
  trLocative: string;
}

export const SEO_CITIES: readonly SeoCity[] = [
  { slug: "london", name: "London", country: "GB", trName: "Londra", trLocative: "Londra’da" },
  { slug: "istanbul", name: "Istanbul", country: "TR", trName: "İstanbul", trLocative: "İstanbul’da" },
  { slug: "ankara", name: "Ankara", country: "TR", trName: "Ankara", trLocative: "Ankara’da" },
  { slug: "izmir", name: "Izmir", country: "TR", trName: "İzmir", trLocative: "İzmir’de" },
  { slug: "antalya", name: "Antalya", country: "TR", trName: "Antalya", trLocative: "Antalya’da" },
];

const CITY_BY_SLUG = new Map(SEO_CITIES.map((city) => [city.slug, city]));

export function cityFromSlug(slug: string): SeoCity | null {
  return CITY_BY_SLUG.get(slug) ?? null;
}

/**
 * Turkish locative of each London borough, written out by hand. Vowel harmony
 * and consonant voicing follow how the English name is PRONOUNCED, so no rule
 * can derive these; the awkward ones ("Kingston upon Thames", "Lewisham") use
 * the neutral "... bölgesinde" instead of guessing a suffix.
 */
const BOROUGH_TR_LOCATIVE: Record<string, string> = {
  "Barking and Dagenham": "Barking ve Dagenham bölgesinde",
  "Barnet": "Barnet’te",
  "Bexley": "Bexley’de",
  "Brent": "Brent’te",
  "Bromley": "Bromley’de",
  "Camden": "Camden’da",
  "City of London": "City of London bölgesinde",
  "Croydon": "Croydon’da",
  "Ealing": "Ealing’de",
  "Enfield": "Enfield’de",
  "Greenwich": "Greenwich’te",
  "Hackney": "Hackney’de",
  "Hammersmith and Fulham": "Hammersmith ve Fulham bölgesinde",
  "Haringey": "Haringey’de",
  "Harrow": "Harrow’da",
  "Havering": "Havering’de",
  "Hillingdon": "Hillingdon’da",
  "Hounslow": "Hounslow’da",
  "Islington": "Islington’da",
  "Kensington and Chelsea": "Kensington ve Chelsea bölgesinde",
  "Kingston upon Thames": "Kingston upon Thames bölgesinde",
  "Lambeth": "Lambeth’te",
  "Lewisham": "Lewisham bölgesinde",
  "Merton": "Merton’da",
  "Newham": "Newham bölgesinde",
  "Redbridge": "Redbridge’de",
  "Richmond upon Thames": "Richmond upon Thames bölgesinde",
  "Southwark": "Southwark bölgesinde",
  "Sutton": "Sutton’da",
  "Tower Hamlets": "Tower Hamlets bölgesinde",
  "Waltham Forest": "Waltham Forest bölgesinde",
  "Wandsworth": "Wandsworth bölgesinde",
  "Westminster": "Westminster’da",
};

export interface SeoArea {
  slug: string;
  /** Borough name as stored in londonBoroughs. */
  name: string;
  trLocative: string;
}

export const LONDON_AREAS: readonly SeoArea[] = Object.keys(londonBoroughs).map((name) => ({
  slug: slugifySeo(name),
  name,
  trLocative: BOROUGH_TR_LOCATIVE[name] ?? `${name} bölgesinde`,
}));

const AREA_BY_SLUG = new Map(LONDON_AREAS.map((area) => [area.slug, area]));

/** Areas exist for London boroughs only; any other city has none. */
export function areaFromSlug(city: SeoCity, slug: string): SeoArea | null {
  return city.slug === "london" ? (AREA_BY_SLUG.get(slug) ?? null) : null;
}

export function areasForCity(city: SeoCity): readonly SeoArea[] {
  return city.slug === "london" ? LONDON_AREAS : [];
}

// ---------------------------------------------------------------------------
// Resolving a URL
// ---------------------------------------------------------------------------

export interface SeoPlace {
  category: SeoCategory;
  city: SeoCity;
  area: SeoArea | null;
}

/** null for any slug that is not a real page - the route then 404s. */
export function resolvePlace(categorySlug: string, citySlug: string, areaSlug?: string): SeoPlace | null {
  const category = categoryFromSlug(categorySlug);
  const city = cityFromSlug(citySlug);
  if (!category || !city) return null;
  if (areaSlug === undefined) return { category, city, area: null };
  const area = areaFromSlug(city, areaSlug);
  return area ? { category, city, area } : null;
}

export function localSeoPath(category: SeoCategory, city: SeoCity, area?: SeoArea | null): string {
  return `/services/${category.slug}/${city.slug}${area ? `/${area.slug}` : ""}`;
}

/** The /discover link carrying the same filters (values are the stored English strings). */
export function discoverHref(place: { category?: SeoCategory | null; city: SeoCity; area?: SeoArea | null }): string {
  const params = new URLSearchParams();
  if (place.category) params.set("category", place.category.name);
  params.set("city", place.city.name);
  if (place.area) params.set("area", place.area.name);
  return `/discover?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// Businesses
// ---------------------------------------------------------------------------

/** The public, already-safe projection of a published business row. */
export interface SeoBusiness {
  id: string;
  /** Path segment for /business/[id]: the slug, falling back to the id. */
  handle: string;
  name: string;
  image: string;
  country: string;
  city: string;
  area: string;
  borough: string;
  categories: string[];
  rating: number;
  ratingCount: number;
  quietPercent: number;
}

/** Case-, diacritic- and Turkish-dotless-i-insensitive comparison key. */
export function foldPlace(value: string): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .trim();
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * A raw `public.businesses` row -> SeoBusiness. The caller has ALREADY applied
 * isPublishedBusinessRow; this only reshapes. Private fields (phone, email,
 * address) are never read.
 */
export function toSeoBusiness(row: Record<string, unknown>): SeoBusiness | null {
  const name = String(row.business_name || row.company_name || "").trim();
  if (!name) return null;
  const extra = asRecord(row.extra);
  const profile = asRecord(row.matching_profile);
  const services = Array.isArray(profile.services) ? profile.services : [];
  const categories = new Set<string>();
  for (const service of services) {
    const category = asRecord(service).category;
    if (typeof category === "string" && category) categories.add(category);
  }
  if (typeof extra.primaryCategory === "string" && extra.primaryCategory) categories.add(extra.primaryCategory);
  if (Array.isArray(extra.secondaryCategories)) {
    for (const category of extra.secondaryCategories) if (typeof category === "string" && category) categories.add(category);
  }
  const ratingSum = typeof row.rating_sum === "number" ? row.rating_sum : 0;
  const ratingCount = typeof row.rating_count === "number" ? row.rating_count : 0;
  const rules = Array.isArray(extra.offPeakDiscounts) ? (extra.offPeakDiscounts as OffPeakDiscountRule[]) : [];
  return {
    id: String(row.id ?? ""),
    handle: String(row.slug || row.id || ""),
    name,
    // Never an inline data: URL - SEO pages list every business, and the
    // unstable_cache entry would hold megabytes of base64.
    image:
      listImageUrl(row.header_image, String(row.id ?? ""), "header") ||
      listImageUrl(row.logo, String(row.id ?? ""), "logo"),
    country: String(profile.country || "GB"),
    city: String(profile.city || row.borough || ""),
    area: String(profile.localArea || extra.localArea || ""),
    borough: String(row.borough || ""),
    categories: [...categories],
    rating: ratingCount > 0 ? ratingSum / ratingCount : 0,
    ratingCount,
    quietPercent: bestOffPeakPercent(rules),
  };
}

const LONDON_BOROUGH_KEYS = new Set(LONDON_AREAS.map((area) => foldPlace(area.name)));

export function isInCity(business: SeoBusiness, city: SeoCity): boolean {
  if (foldPlace(business.city) === foldPlace(city.name)) return true;
  if (city.slug !== "london") return false;
  // A London business whose stored "city" is a borough, or whose city is blank.
  return [business.city, business.borough, business.area].some((value) => LONDON_BOROUGH_KEYS.has(foldPlace(canonicalAreaName(value))));
}

export function isInArea(business: SeoBusiness, area: SeoArea): boolean {
  const key = foldPlace(area.name);
  return [business.area, business.city, business.borough].some((value) => foldPlace(canonicalAreaName(value)) === key);
}

export function matchBusinesses(businesses: readonly SeoBusiness[], place: SeoPlace): SeoBusiness[] {
  return businesses
    .filter((business) => business.categories.includes(place.category.name))
    .filter((business) => isInCity(business, place.city))
    .filter((business) => !place.area || isInArea(business, place.area));
}

/** Highest quiet-time percentage across businesses, plus how many offer one. */
export function dealSummary(businesses: readonly SeoBusiness[]): { count: number; percent: number } {
  const deals = businesses.filter((business) => business.quietPercent > 0);
  return { count: deals.length, percent: deals.reduce((best, business) => Math.max(best, business.quietPercent), 0) };
}

export interface ComboCount {
  category: SeoCategory;
  city: SeoCity;
  area: SeoArea | null;
  count: number;
}

/** Every category x city (x London borough) that has at least one business. */
export function countCombos(businesses: readonly SeoBusiness[]): ComboCount[] {
  const combos: ComboCount[] = [];
  for (const category of SEO_CATEGORIES) {
    const ofCategory = businesses.filter((business) => business.categories.includes(category.name));
    if (ofCategory.length === 0) continue;
    for (const city of SEO_CITIES) {
      const inCity = ofCategory.filter((business) => isInCity(business, city));
      if (inCity.length === 0) continue;
      combos.push({ category, city, area: null, count: inCity.length });
      for (const area of areasForCity(city)) {
        const inArea = inCity.filter((business) => isInArea(business, area));
        if (inArea.length > 0) combos.push({ category, city, area, count: inArea.length });
      }
    }
  }
  return combos;
}

// ---------------------------------------------------------------------------
// Small text helpers
// ---------------------------------------------------------------------------

export function capFirst(value: string, locale: SeoLocale): string {
  if (!value) return value;
  // Turkish dotted/dotless i is mapped by hand: a tr-locale case conversion is
  // banned in src/lib (tests/i18n.test.mjs) because it breaks city matching.
  const head = value.charAt(0);
  const first = locale === "tr" && head === "i" ? "İ" : locale === "tr" && head === "ı" ? "I" : head.toUpperCase();
  return first + value.slice(1);
}

/** Display name of a place in the reader's language: "Enfield", "Londra", "İstanbul". */
export function placeName(place: { city: SeoCity; area?: SeoArea | null }, locale: SeoLocale): string {
  if (place.area) return place.area.name;
  return locale === "tr" ? place.city.trName : place.city.name;
}

/** "Enfield, London" / "Enfield, Londra" - for titles and descriptions. */
export function placeFullName(place: { city: SeoCity; area?: SeoArea | null }, locale: SeoLocale): string {
  const city = locale === "tr" ? place.city.trName : place.city.name;
  return place.area ? `${place.area.name}, ${city}` : city;
}

export function placeLocative(place: { city: SeoCity; area?: SeoArea | null }): string {
  return place.area ? place.area.trLocative : place.city.trLocative;
}

/**
 * The variable set every `localSeo.*` message is written against - see the
 * header of src/lib/i18n/messages/localSeo.ts for what each one is.
 */
export function copyVars(
  place: { category: SeoCategory; city: SeoCity; area?: SeoArea | null },
  locale: SeoLocale,
): { plural: string; pluralCap: string; place: string; inPlace: string; inPlaceFull: string } {
  const plural = locale === "tr" ? place.category.trPlural : place.category.enPlural;
  const name = placeName(place, locale);
  const locative = placeLocative(place);
  return {
    plural,
    pluralCap: capFirst(plural, locale),
    place: name,
    inPlace: locale === "tr" ? locative : `in ${name}`,
    inPlaceFull: locale === "tr" ? locative : `in ${placeFullName(place, locale)}`,
  };
}

/** UK pages say "Turkish-speaking"; Turkey pages do not (see the messages header). */
export function marketKey(city: SeoCity): "uk" | "local" {
  return city.country === "GB" ? "uk" : "local";
}
