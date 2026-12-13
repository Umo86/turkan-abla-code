const TEST_MARKER = /(^|\b)(e2e|end[- ]?to[- ]?end|phase\s*\d+|seed(?:ed)?|fixture|test (?:deal|salon|business|provider|offer)|demo|qa)($|\b)/i;

function visibleRecordText(record) {
  return [
    record?.businessName,
    record?.displayName,
    record?.title,
    record?.description,
    record?.slug,
  ].filter((value) => typeof value === "string").join(" ");
}

/**
 * Production listings must be explicitly publishable and must not contain
 * common seed/E2E markers. Development and emulator data remains available
 * so local tests can keep using clearly labelled fixtures.
 */
export function isProductionSafePublicRecord(record, production = process.env.NODE_ENV === "production") {
  if (!record || typeof record !== "object") return false;
  if (!production) return true;
  if (record.isTest === true || record.testOnly === true || record.environment === "test") return false;
  return !TEST_MARKER.test(visibleRecordText(record));
}

export function isPublishedBusinessRecord(record, production = process.env.NODE_ENV === "production") {
  return record?.role === "business" &&
    record?.listingStatus === "published" &&
    !["rejected", "suspended"].includes(record?.trustState) &&
    isProductionSafePublicRecord(record, production);
}

/**
 * The same gate for a raw `public.businesses` row.
 *
 * A sibling rather than a rewrite: the function above is shaped for Firestore
 * documents (`record.role`, camelCase `listingStatus`) and would return false
 * for every Supabase row, which would look exactly like "no matches". It is
 * also pinned by tests/public-data-safety.test.mjs and tests/security.test.mjs.
 *
 * There is deliberately no role check here. `public.businesses` rows ARE
 * businesses by construction - the primary key references profiles and there is
 * one row per business - so there is no `role` column to check.
 */
export function isPublishedBusinessRow(row, production = process.env.NODE_ENV === "production") {
  return row?.listing_status === "published" &&
    !["rejected", "suspended"].includes(row?.trust_state) &&
    !(production && isTestBusinessRow(row));
}

/**
 * Is this business a test record that must stay off the public site (QA H8)?
 *
 * The filter exists so seed scripts, E2E runs and QA accounts never show up to
 * real customers in production. It used to match words ANYWHERE in the name,
 * company name or slug ("qa", "demo", "seed", "test salon"...), so a real
 * "Demo Hair" or "Seed Beauty" vanished, with a preview banner telling the
 * owner to finish an onboarding they had finished. Now only:
 *
 *   1. an explicit flag in businesses.extra - `isTestAccount` (what the seed
 *      and test-account scripts write), `isTest` or `testOnly`; or
 *   2. a name that STARTS with the capitalised token TEST, E2E or QA followed
 *      by a space, dash, underscore, colon or the end ("TEST QA Salon",
 *      "E2E-123"), or with a bracketed [TEST]/[E2E]/[QA]/[DEMO] tag.
 *
 * Case matters for (2): "Test Salon" or "Qamar Beauty" is a real name.
 * Callers must select `extra` for (1) to apply.
 */
const TEST_NAME_PREFIX = /^(?:(?:TEST|E2E|QA)(?:[\s\-_:]|$)|\[(?:test|e2e|qa|demo)\])/i;
const TEST_NAME_TOKEN = /^(?:TEST|E2E|QA)(?:[\s\-_:]|$)/;
export function isTestBusinessRow(row) {
  const extra = row?.extra && typeof row.extra === "object" ? row.extra : {};
  if (extra.isTestAccount === true || extra.isTest === true || extra.testOnly === true) return true;
  const name = typeof row?.business_name === "string" ? row.business_name.trim() : "";
  if (TEST_NAME_TOKEN.test(name)) return true;
  // Brackets are unambiguous, so their case does not matter.
  return /^\[/.test(name) && TEST_NAME_PREFIX.test(name);
}

/**
 * Why a business row is hidden from the public, for the owner's own preview
 * banner: "test" (test record, see isTestBusinessRow), "draft", or null.
 */
export function publicHiddenReason(row, production = process.env.NODE_ENV === "production") {
  if (isPublishedBusinessRow(row, production)) return null;
  if (row?.listing_status === "published" && production && isTestBusinessRow(row)) return "test";
  return "draft";
}

export function isActivePublicOfferRecord(record, now = Date.now(), production = process.env.NODE_ENV === "production") {
  if (!isProductionSafePublicRecord(record, production)) return false;
  if (record?.status && record.status !== "active") return false;
  if (!record?.expiresAt) return false;
  const expiry = Date.parse(record.expiresAt);
  return Number.isFinite(expiry) && expiry > now;
}

/**
 * The postcode a listing may show. Published address: the full code. Otherwise
 * only the outward part of a UK-style code ("E1 6AN" -> "E1"), which still
 * places the salon in its district and still matches a postcode-prefix
 * search; a code with no outward/inward split (e.g. Turkey's five digits)
 * identifies a neighbourhood, so it is withheld.
 */
export function publicPostcode(postcode, publishAddress) {
  const value = typeof postcode === "string" ? postcode.trim().toUpperCase() : "";
  if (!value) return "";
  if (publishAddress === true) return value;
  const match = /^([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}$/.exec(value);
  if (match) return match[1];
  if (/^[A-Z]{1,2}\d[A-Z\d]?$/.test(value)) return value;
  return "";
}

/**
 * A coordinate a listing may show. Published address: as stored. Otherwise
 * rounded to two decimals (~1 km), enough for a map pin in the right district
 * and for distance sorting, never the salon's front door. Non-numbers -> null.
 */
export function publicCoordinate(value, publishAddress) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return publishAddress === true ? value : Math.round(value * 100) / 100;
}

/**
 * The matching profile as it may leave the server. A WHITELIST, so a key
 * added to `businesses.matching_profile` later is private until someone
 * decides otherwise. Postcode and coordinates follow the same publish rule
 * as the top-level listing fields (publicPostcode / publicCoordinate): the
 * raw profile used to ship the full postcode and exact lat/lng of a business
 * that had unticked "show my address". Ranking and distance work on the full
 * row server-side BEFORE this is applied.
 */
export function publicMatchingProfile(profile, publishAddress) {
  if (!profile || typeof profile !== "object") return null;
  const services = Array.isArray(profile.services)
    ? profile.services.map((service) => ({
        category: service?.category,
        name: service?.name,
        durationMinutes: service?.durationMinutes,
        price: service?.price,
        currency: service?.currency,
        deliveryModes: Array.isArray(service?.deliveryModes) ? service.deliveryModes : [],
        leadTimeHours: service?.leadTimeHours,
        ...(service?.placeholder === true ? { placeholder: true } : {}),
      }))
    : [];
  const area = profile.serviceArea && typeof profile.serviceArea === "object" ? profile.serviceArea : null;
  return {
    schemaVersion: profile.schemaVersion ?? 1,
    services,
    country: profile.country,
    city: profile.city,
    localArea: profile.localArea,
    postcode: publicPostcode(profile.postcode, publishAddress),
    latitude: publicCoordinate(profile.latitude, publishAddress),
    longitude: publicCoordinate(profile.longitude, publishAddress),
    serviceRadiusKm: profile.serviceRadiusKm,
    // A mobile business's travel area is published coverage, not an address.
    ...(area
      ? {
          serviceArea: {
            city: area.city,
            area: area.area,
            postcodes: Array.isArray(area.postcodes)
              ? area.postcodes.map((code) => publicPostcode(code, false)).filter(Boolean)
              : [],
          },
        }
      : {}),
    deliveryModes: Array.isArray(profile.deliveryModes) ? profile.deliveryModes : [],
    currency: profile.currency,
    timezone: profile.timezone,
    languages: Array.isArray(profile.languages) ? profile.languages : [],
    accessibility: Array.isArray(profile.accessibility) ? profile.accessibility : [],
    availability: profile.availability,
  };
}
