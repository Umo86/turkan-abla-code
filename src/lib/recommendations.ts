import type { CustomerRecommendationPreferences, PublicBusinessDTO } from "@/lib/onboarding";
import { cityKey, countryForCity } from "./locations.ts";

/**
 * Why a business matched, as a code plus its value, so the page can say it in
 * the reader's language (r54 E14). `matchReasons` keeps the English sentence
 * for older readers of the API.
 */
export type MatchReasonCode =
  | { code: "offers"; value: string }
  | { code: "distance"; value: string }
  | { code: "postcode" }
  | { code: "city"; value: string }
  | { code: "mobile" }
  | { code: "online" }
  | { code: "atVenue" }
  | { code: "sameDay" }
  | { code: "evenings" }
  | { code: "weekends" }
  | { code: "budget" }
  | { code: "speaks"; value: string }
  | { code: "access"; value: string };

export type Recommendation = PublicBusinessDTO & {
  /** Raw ranking score, 35-124. Used for ordering. NOT a percentage. */
  score: number;
  /** `score` rescaled to 0-100 for display. See toMatchPercent. */
  matchPercent: number;
  matchReasons: string[];
  matchReasonCodes: MatchReasonCode[];
};

/** The English sentence for a reason code (API compatibility, logs). */
export function matchReasonEnglish(reason: MatchReasonCode): string {
  switch (reason.code) {
    case "offers": return `Offers ${reason.value}`;
    case "distance": return `${reason.value} km away`;
    case "postcode": return "Matches your postcode";
    case "city": return `Based in ${reason.value}`;
    case "mobile": return "Offers mobile appointments";
    case "online": return "Offers online appointments";
    case "atVenue": return "Offers appointments at their location";
    case "sameDay": return "Same-day availability";
    case "evenings": return "Evening appointments";
    case "weekends": return "Weekend appointments";
    case "budget": return "Within your typical budget";
    case "speaks": return `Speaks ${reason.value}`;
    case "access": return reason.value;
  }
}

/**
 * Is this business in the place the customer asked about? The stored country
 * normally decides, but a customer's country used to be preset from the site
 * language (Turkish -> TR) while they typed "London". A city that clearly
 * belongs to another country (it is on that country's list and not on the
 * chosen one's), or that is the business's own city when the city is on no
 * list at all, wins over the stored country (r54 E5).
 */
export function inCustomerArea(
  preferences: Pick<CustomerRecommendationPreferences, "country" | "city">,
  profile: { country?: string | null; city?: string | null },
): boolean {
  const businessCountry = String(profile.country || "");
  const chosen = String(preferences.country || "");
  const city = String(preferences.city || "");
  const cityCountry = city ? countryForCity(city, chosen || undefined) : null;
  if (cityCountry) return businessCountry === cityCountry;
  if (businessCountry === chosen) return true;
  return Boolean(city && profile.city && cityKey(city) === cityKey(String(profile.city)));
}

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRadians = (value: number) => value * Math.PI / 180;
  const earthRadiusKm = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const list = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const coord = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * Stored preferences and matching profiles are jsonb written by several
 * versions of the app, so any field may be missing. A settings save once
 * dropped `budgetByCategory` and every recommendation request then 500ed on
 * `budgetByCategory[category]` (QA C2). Missing fields now mean "no signal".
 */
function tolerantPreferences(raw: CustomerRecommendationPreferences): CustomerRecommendationPreferences {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<CustomerRecommendationPreferences>;
  return {
    ...(p as CustomerRecommendationPreferences),
    services: list<string>(p.services),
    deliveryModes: list(p.deliveryModes),
    preferredTimes: list<string>(p.preferredTimes),
    languages: list<string>(p.languages),
    accessibility: list<string>(p.accessibility),
    budgetByCategory: p.budgetByCategory && typeof p.budgetByCategory === "object" ? p.budgetByCategory : {},
    latitude: coord(p.latitude),
    longitude: coord(p.longitude),
  };
}

export function rankBusinesses(
  rawPreferences: CustomerRecommendationPreferences,
  businesses: PublicBusinessDTO[],
): Recommendation[] {
  const preferences = tolerantPreferences(rawPreferences);
  return businesses.flatMap((business) => {
    const rawProfile = business.matchingProfile;
    if (!rawProfile) return [];
    const profile = {
      ...rawProfile,
      // Entries are objects written by the server; a stray null must not crash the ranker.
      services: list<typeof rawProfile.services[number]>(rawProfile.services).filter((service) => Boolean(service) && typeof service === "object"),
      deliveryModes: list<typeof rawProfile.deliveryModes[number]>(rawProfile.deliveryModes),
      languages: list<string>(rawProfile.languages),
      accessibility: list<string>(rawProfile.accessibility),
      latitude: coord(rawProfile.latitude),
      longitude: coord(rawProfile.longitude),
    };
    if (!inCustomerArea(preferences, profile)) return [];

    // The only hard requirement is interest: does this business offer at least
    // one service in a category the customer said they want? Delivery mode,
    // distance, budget, timing etc. below are ranking signals, not exclusion
    // filters - a business that does both mobile and in-salon work shouldn't
    // disappear for a customer who only ticked "mobile", as long as they offer
    // the service somewhere. If nothing matches interest, the caller shows a
    // "no businesses match your interests yet" message instead of a wall of
    // irrelevant results.
    const matchingServices = profile.services.filter((service) => preferences.services.includes(service.category));
    if (matchingServices.length === 0) return [];
    const distance = preferences.latitude !== null && preferences.longitude !== null && profile.latitude !== null && profile.longitude !== null
      ? distanceKm(preferences.latitude, preferences.longitude, profile.latitude, profile.longitude)
      : null;

    let score = 35;
    const reasons: MatchReasonCode[] = [{ code: "offers", value: matchingServices[0].category }];
    const samePostcode = Boolean(preferences.postcode && profile.postcode && preferences.postcode.toUpperCase() === profile.postcode.toUpperCase());
    const sameCity = Boolean(preferences.city && profile.city && cityKey(preferences.city) === cityKey(profile.city));
    if (distance !== null) { score += Math.max(0, 25 - Math.min(25, distance)); reasons.push({ code: "distance", value: distance.toFixed(1) }); }
    else if (samePostcode) { score += 25; reasons.push({ code: "postcode" }); }
    else if (sameCity) { score += 18; reasons.push({ code: "city", value: String(profile.city) }); }

    const sharedModes = profile.deliveryModes.filter((mode) => preferences.deliveryModes.includes(mode));
    if (sharedModes.length) { score += 10; reasons.push({ code: sharedModes.includes("mobile") ? "mobile" : sharedModes.includes("online") ? "online" : "atVenue" }); }

    const availability = profile.availability || { sameDay: false, evenings: false, weekends: false, maxAdvanceDays: 90 };
    if (preferences.timing === "asap" && availability.sameDay) { score += 15; reasons.push({ code: "sameDay" }); }
    if (preferences.preferredTimes.includes("Evenings") && availability.evenings) { score += 7; reasons.push({ code: "evenings" }); }
    if (preferences.preferredTimes.includes("Weekends") && availability.weekends) { score += 7; reasons.push({ code: "weekends" }); }

    // Placeholders are categories captured at onboarding with no price yet, so
    // their £0 must not read as "cheapest in town" - that would let a business
    // that has never set a price outrank one whose real prices are in budget.
    const budgetMatch = matchingServices.filter((service) => service.placeholder !== true).some((service) => {
      const budget = preferences.budgetByCategory[service.category];
      // budget is undefined when the category has no entry: no budget, a match.
      return !budget?.max || (budget.currency === service.currency && service.price <= budget.max);
    });
    if (budgetMatch) { score += 10; reasons.push({ code: "budget" }); }

    const sharedLanguages = profile.languages.filter((language) => preferences.languages.includes(language));
    if (sharedLanguages.length) { score += 5; reasons.push({ code: "speaks", value: sharedLanguages[0] }); }
    const accessMatches = profile.accessibility.filter((item) => preferences.accessibility.includes(item));
    if (accessMatches.length) { score += 5; reasons.push({ code: "access", value: accessMatches[0] }); }
    score += Math.min(5, Number(business.rating) || 0);

    const rounded = Math.round(score);
    const top = reasons.slice(0, 4);
    return [{ ...business, score: rounded, matchPercent: toMatchPercent(rounded), matchReasons: top.map(matchReasonEnglish), matchReasonCodes: top }];
  }).sort((a, b) => b.score - a.score || b.rating - a.rating);
}

/**
 * Everything that clears the category filter starts at this base.
 * Ceiling = 35 base + 25 proximity + 10 delivery + 15 same-day + 7 evenings
 *         + 7 weekends + 10 budget + 5 language + 5 accessibility + 5 rating.
 */
export const SCORE_FLOOR = 35;
export const SCORE_CEILING = 124;

/**
 * The raw score on a 0-100 scale, for the "% Match" badge.
 *
 * `score` itself is left untouched, so ordering and every existing test are
 * unaffected - the sort still keys on `score`, and this is a strictly
 * increasing function of it.
 *
 * Rescaled from the FLOOR rather than divided by the ceiling: plain division
 * would show a category-only match as "28%", which reads as a poor match when
 * it is in fact the minimum any result can score, and no result could ever
 * display below 28. Measuring the earned range uses the full 0-100 and makes
 * 100% actually reachable.
 */
export function toMatchPercent(score: number): number {
  const earned = (score - SCORE_FLOOR) / (SCORE_CEILING - SCORE_FLOOR);
  return Math.max(0, Math.min(100, Math.round(earned * 100)));
}
