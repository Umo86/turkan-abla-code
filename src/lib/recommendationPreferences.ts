import { currencyForCountry, normalizeCountry } from "./markets.ts";
import type { CustomerRecommendationPreferences, DeliveryMode } from "./onboarding.ts";
import { normaliseCustomerPostcode } from "./postcode.ts";

/**
 * The one place a customer's `profiles.recommendation_preferences` is built.
 *
 * Two callers write it: the onboarding wizard (/api/account/onboarding) and
 * Settings > Personal details (/api/account/profile). Each sends only the keys
 * its form owns. Both used to REPLACE the stored object with what they sent,
 * so a settings save wiped `budgetByCategory`, `radiusKm`, `latitude`,
 * `longitude` and `sensitivePreferencesConsent` - and the ranker then crashed
 * reading `budgetByCategory[category]` (QA C2).
 *
 * Rule: a key the caller SENT is validated and replaces the stored value; a key
 * it did not send keeps the stored value (re-validated). Nothing is ever
 * granted that was not asked for: `sensitivePreferencesConsent` is only true
 * when this request says `true`, or when it is omitted and the stored value is
 * already `true`. An explicit `false` (a withdrawal) always wins.
 */

const DELIVERY_MODES: readonly DeliveryMode[] = ["physical", "mobile", "online"];
const TIMINGS = ["asap", "this_week", "this_month", "flexible"] as const;
const PRACTITIONER = ["no_preference", "woman", "man", "non_binary"] as const;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function stringArray(value: unknown, max = 20): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 80)).filter(Boolean).slice(0, max);
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function coordinate(value: unknown, limit: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= -limit && value <= limit ? value : null;
}

export function mergeRecommendationPreferences(
  storedRaw: unknown,
  incomingRaw: unknown,
  options: { completed?: boolean } = {}
): CustomerRecommendationPreferences {
  const stored = record(storedRaw);
  const incoming = record(incomingRaw);
  // The value to use for `key`: the incoming one when the caller sent the key,
  // otherwise whatever is stored.
  const pick = (key: string): unknown => (key in incoming ? incoming[key] : stored[key]);

  const services = stringArray(pick("services"));
  let deliveryModes = stringArray(pick("deliveryModes"), 3).filter((item): item is DeliveryMode => (DELIVERY_MODES as readonly string[]).includes(item));
  if (options.completed) {
    // No default for `services` (r19): "Hair & Styling" is not a category, so
    // it matched no business, and the treatments step can be skipped - an
    // interest she never chose must not appear. Empty is honest.
    if (deliveryModes.length === 0) deliveryModes = ["physical"];
  }
  const country = normalizeCountry(pick("country"));
  const currency = currencyForCountry(country);

  const rawBudgets = record(pick("budgetByCategory"));
  const budgetByCategory = Object.fromEntries(
    services.map((service) => {
      const budget = record(rawBudgets[service]);
      const max = Number(budget.max);
      return [service, { ...(Number.isFinite(max) && max > 0 ? { max: Math.min(max, 100000) } : {}), currency }];
    })
  );

  const radius = Number(pick("radiusKm"));
  const timing = String(pick("timing"));
  const practitioner = String(pick("practitionerPreference"));
  const consent = "sensitivePreferencesConsent" in incoming
    ? incoming.sensitivePreferencesConsent === true
    : stored.sensitivePreferencesConsent === true;

  // Stored coordinates belong to the stored place. A save that changes the
  // city or country without sending new coordinates must not keep the old
  // ones (the ranker would say "2,500 km away" and skip the same-city match).
  const sameText = (a: unknown, b: unknown) => text(a, 80).toLowerCase() === text(b, 80).toLowerCase();
  const placeMoved =
    !("latitude" in incoming || "longitude" in incoming) &&
    (("city" in incoming && !sameText(incoming.city, stored.city)) || ("country" in incoming && normalizeCountry(incoming.country) !== normalizeCountry(stored.country)));

  return {
    schemaVersion: 1,
    services,
    country,
    city: text(pick("city"), 80),
    area: text(pick("area"), 80),
    // Stored in their normal form ("e8 3dl" -> "E8 3DL"); anything that is not
    // a postcode for this country is dropped. The routes refuse a SENT bad
    // postcode first (invalidSentPostcode), so this only heals stored rows.
    postcode: normaliseCustomerPostcode(country, text(pick("postcode"), 16)),
    postcodes: [...new Set(stringArray(pick("postcodes"), 10).map((entry) => normaliseCustomerPostcode(country, entry)).filter(Boolean))],
    latitude: placeMoved ? null : coordinate(pick("latitude"), 90),
    longitude: placeMoved ? null : coordinate(pick("longitude"), 180),
    radiusKm: Math.min(100, Math.max(1, Number.isFinite(radius) && radius > 0 ? radius : 10)),
    deliveryModes,
    timing: (TIMINGS as readonly string[]).includes(timing) ? (timing as CustomerRecommendationPreferences["timing"]) : "flexible",
    preferredTimes: stringArray(pick("preferredTimes"), 6),
    budgetByCategory,
    languages: stringArray(pick("languages"), 10),
    accessibility: stringArray(pick("accessibility"), 10),
    practitionerPreference: (PRACTITIONER as readonly string[]).includes(practitioner)
      ? (practitioner as CustomerRecommendationPreferences["practitionerPreference"])
      : "no_preference",
    sensitivePreferencesConsent: consent,
  };
}

/**
 * Did this save SEND a postcode that is not a postcode for its country?
 * Blank is fine (the field is optional). The country is the one the request
 * sends, or the stored one when it sends none. Used by /api/account/onboarding
 * and /api/account/profile to answer 400 rather than store "ZZZZ99999".
 */
export function invalidSentPostcode(storedRaw: unknown, incomingRaw: unknown): boolean {
  const stored = record(storedRaw);
  const incoming = record(incomingRaw);
  const country = normalizeCountry("country" in incoming ? incoming.country : stored.country);
  const sent: unknown[] = [];
  if ("postcode" in incoming) sent.push(incoming.postcode);
  if (Array.isArray(incoming.postcodes)) sent.push(...incoming.postcodes);
  // A bad value that is ALREADY stored (saved before this check existed) is
  // not her new mistake: it is dropped by the merge instead of blocking the
  // save of the rest of the form.
  const already = new Set(
    [stored.postcode, ...(Array.isArray(stored.postcodes) ? stored.postcodes : [])]
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim().toUpperCase())
  );
  return sent.some(
    (value) => typeof value === "string" && value.trim() !== "" && !already.has(value.trim().toUpperCase()) && !normaliseCustomerPostcode(country, value)
  );
}
