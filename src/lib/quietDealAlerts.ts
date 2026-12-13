/**
 * Quiet-time deal alerts - the pure matching half.
 *
 * Decides which businesses' quiet-time (off-peak) rules are worth telling a
 * customer about, given what they said at onboarding: the services they want,
 * where they are, and when they like to book. The cron route
 * (api/cron/quiet-deals) does the I/O and the consent gate; everything that
 * decides WHO-GETS-WHAT lives here so it can be unit-tested without a database.
 *
 * Dependency-free on purpose: `node --test` type-strips this module and cannot
 * resolve `@/` aliases (same rule as availability.ts and marketingConsent.ts).
 * The imports are relative .ts paths to other dependency-free modules.
 *
 * All times are London wall-clock "HH:mm", exactly as rules are stored.
 */

import { validOffPeakRules, type OffPeakDiscountRule } from "./offPeakDiscounts.ts";
import { countryForCity } from "./locations.ts";

/** The four values the customer onboarding stores in recommendation_preferences.preferredTimes. */
export const PREFERRED_TIME_VALUES = ["Weekday mornings", "Weekday afternoons", "Evenings", "Weekends"] as const;

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const ALL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export interface TimeWindow {
  days: string[];
  startMinutes: number;
  endMinutes: number;
}

/**
 * What each onboarding answer means on the clock. Deliberately generous at the
 * edges ("mornings" from 06:00) - the rule itself carries the real hours, this
 * only decides whether it is relevant to the person.
 */
export const PREFERRED_TIME_WINDOWS: Record<string, TimeWindow> = {
  "Weekday mornings": { days: WEEKDAYS, startMinutes: 6 * 60, endMinutes: 12 * 60 },
  "Weekday afternoons": { days: WEEKDAYS, startMinutes: 12 * 60, endMinutes: 17 * 60 },
  Evenings: { days: ALL_DAYS, startMinutes: 17 * 60, endMinutes: 24 * 60 },
  Weekends: { days: ["Saturday", "Sunday"], startMinutes: 0, endMinutes: 24 * 60 },
};

/** The subset of a customer's recommendation_preferences this feature reads. */
export interface QuietDealCustomerPrefs {
  services?: string[] | null;
  country?: string | null;
  city?: string | null;
  preferredTimes?: string[] | null;
}

/** A published business, flattened to what matching needs. */
export interface QuietDealBusiness {
  id: string;
  name: string;
  slug?: string | null;
  country: string;
  city: string;
  /** Mobile businesses may travel to a different city than their base. */
  serviceAreaCity?: string | null;
  /** Category of every service on the matching profile. */
  serviceCategories: string[];
  rules: OffPeakDiscountRule[] | null | undefined;
  rating?: number;
}

export interface QuietDealMatch {
  businessId: string;
  businessName: string;
  slug: string | null;
  city: string;
  /** Highest percentage among the rules that matched this customer's times. */
  bestPercent: number;
  /** The rules that overlap the customer's preferred times, best first. */
  rules: OffPeakDiscountRule[];
  /** The customer's requested categories this business offers. */
  matchedServices: string[];
}

function toMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
  return hours * 60 + minutes;
}

/**
 * Case-, accent- and Turkish-dotted-I-insensitive city key, so "İstanbul",
 * "Istanbul" and " istanbul " are the same place.
 */
export function normaliseCity(value: string | null | undefined): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Do the rule's days and hours overlap this window at all? */
export function ruleOverlapsWindow(rule: OffPeakDiscountRule, window: TimeWindow): boolean {
  const start = toMinutes(rule.startTime);
  const end = toMinutes(rule.endTime);
  if (start === null || end === null || end <= start) return false;
  if (!rule.days.some((day) => window.days.includes(day))) return false;
  return start < window.endMinutes && end > window.startMinutes;
}

/**
 * Does this rule fall in any of the customer's preferred times? A customer who
 * never answered the question (or ticked nothing we recognise) said "any time",
 * so every valid rule is relevant to them.
 */
export function ruleMatchesPreferredTimes(rule: OffPeakDiscountRule, preferredTimes: string[] | null | undefined): boolean {
  const windows = (preferredTimes ?? []).map((value) => PREFERRED_TIME_WINDOWS[value]).filter(Boolean);
  if (windows.length === 0) {
    const start = toMinutes(rule.startTime);
    const end = toMinutes(rule.endTime);
    return start !== null && end !== null && end > start;
  }
  return windows.some((window) => ruleOverlapsWindow(rule, window));
}

/**
 * The businesses worth putting in this customer's digest, best deal first.
 *
 * Hard requirements (all must hold):
 *  - same country, and the business is in (or travels to) the customer's city
 *  - it offers at least one of the customer's chosen service categories
 *    (no chosen categories -> no matches; same hard filter as rankBusinesses)
 *  - at least one valid quiet-time rule overlaps the customer's preferred times
 */
export function matchQuietDeals(
  prefs: QuietDealCustomerPrefs | null | undefined,
  businesses: QuietDealBusiness[],
  options: { limit?: number } = {}
): QuietDealMatch[] {
  if (!prefs) return [];
  const wanted = (prefs.services ?? []).filter((service) => typeof service === "string" && service.length > 0);
  if (wanted.length === 0) return [];
  const city = normaliseCity(prefs.city);
  if (!city) return [];
  // A city that clearly belongs to another country wins over a stored
  // country that was once preset from the site language (r54 E5).
  const country = countryForCity(String(prefs.city || ""), String(prefs.country || "GB")) ?? String(prefs.country || "GB");
  const limit = options.limit ?? 5;

  const matches: (QuietDealMatch & { rating: number })[] = [];
  for (const business of businesses) {
    if (String(business.country || "GB") !== country) continue;
    const inCity = normaliseCity(business.city) === city || (business.serviceAreaCity ? normaliseCity(business.serviceAreaCity) === city : false);
    if (!inCity) continue;

    const matchedServices = [...new Set(business.serviceCategories.filter((category) => wanted.includes(category)))];
    if (matchedServices.length === 0) continue;

    const rules = validOffPeakRules(business.rules)
      .filter((rule) => ruleMatchesPreferredTimes(rule, prefs.preferredTimes))
      .sort((a, b) => Number(b.discountPercent) - Number(a.discountPercent));
    if (rules.length === 0) continue;

    matches.push({
      businessId: business.id,
      businessName: business.name,
      slug: business.slug ?? null,
      city: business.city,
      bestPercent: Math.round(Number(rules[0].discountPercent)),
      rules,
      matchedServices,
      rating: Number(business.rating) || 0,
    });
  }

  return matches
    .sort((a, b) => b.bestPercent - a.bestPercent || b.rating - a.rating || a.businessName.localeCompare(b.businessName))
    .slice(0, Math.max(0, limit))
    .map((match) => ({
      businessId: match.businessId,
      businessName: match.businessName,
      slug: match.slug,
      city: match.city,
      bestPercent: match.bestPercent,
      rules: match.rules,
      matchedServices: match.matchedServices,
    }));
}

/** London calendar date "YYYY-MM-DD" for an instant. */
export function londonDateString(atMillis: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(atMillis));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** "2026-11-15" minus n days, pure calendar arithmetic. */
export function addDaysToDateString(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const stamp = new Date(Date.UTC(year, month - 1, day + days));
  return stamp.toISOString().slice(0, 10);
}

export const DIGEST_MIN_GAP_DAYS = 7;

/**
 * Weekly cap. Compared on London CALENDAR days rather than raw millis, so a
 * daily cron that fires a few minutes earlier than last week still sends on
 * day 7 instead of slipping to day 8 - and can never send twice in 6 days.
 */
export function isDigestDue(lastSentOn: string | null | undefined, todayLondon: string): boolean {
  if (!lastSentOn || !/^\d{4}-\d{2}-\d{2}$/.test(lastSentOn)) return true;
  return lastSentOn <= addDaysToDateString(todayLondon, -DIGEST_MIN_GAP_DAYS);
}

/** Where the cron keeps its marker inside profiles.extra (no schema change). */
export const DIGEST_EXTRA_KEY = "quietDealsDigest";

export function readDigestSentOn(extra: Record<string, unknown> | null | undefined): string | null {
  const bucket = extra?.[DIGEST_EXTRA_KEY];
  if (!bucket || typeof bucket !== "object") return null;
  const sentOn = (bucket as Record<string, unknown>).sentOn;
  return typeof sentOn === "string" ? sentOn : null;
}
