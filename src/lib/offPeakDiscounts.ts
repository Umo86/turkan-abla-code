// Pure, dependency-free logic so it can be imported from both client components
// (to show a badge on open slots) and the bookings API route (Node runtime,
// admin SDK) without pulling in any Firebase client code there.

/** Most off-peak ("quiet time") discount rules one business may keep. */
export const MAX_OFF_PEAK_RULES = 10;

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface OffPeakDiscountRule {
  id: string;
  label: string;
  discountPercent: number; // 1-90
  days: string[]; // subset of DAY_NAMES
  startTime: string; // "HH:mm", local time
  endTime: string; // "HH:mm", local time (exclusive)
}

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function localDayAndMinutes(atMillis: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(atMillis));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    dayName: get("weekday"),
    minutesOfDay: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** The highest-discount off-peak rule matching a given local moment, or null. */
export function matchingOffPeakDiscount(
  rules: OffPeakDiscountRule[] | undefined,
  atMillis: number,
  timeZone = "Europe/London"
): OffPeakDiscountRule | null {
  if (!Number.isFinite(atMillis) || !rules || rules.length === 0) return null;
  const { dayName, minutesOfDay } = localDayAndMinutes(atMillis, timeZone);

  const applicable = rules.filter(
    (rule) =>
      rule.days.includes(dayName) &&
      minutesOfDay >= toMinutes(rule.startTime) &&
      minutesOfDay < toMinutes(rule.endTime)
  );
  if (applicable.length === 0) return null;
  return applicable.reduce((best, rule) => (rule.discountPercent > best.discountPercent ? rule : best));
}

/** Valid rules only: a usable percentage and a non-empty window. */
export function validOffPeakRules(rules: OffPeakDiscountRule[] | undefined | null): OffPeakDiscountRule[] {
  if (!Array.isArray(rules)) return [];
  return rules.filter(
    (rule) =>
      rule &&
      Number(rule.discountPercent) > 0 &&
      Array.isArray(rule.days) &&
      rule.days.length > 0 &&
      typeof rule.startTime === "string" &&
      typeof rule.endTime === "string"
  );
}

/** The biggest quiet-time discount a business offers (0 when it has none). */
export function bestOffPeakPercent(rules: OffPeakDiscountRule[] | undefined | null): number {
  return validOffPeakRules(rules).reduce((best, rule) => Math.max(best, Math.round(Number(rule.discountPercent))), 0);
}

/** Price after a percentage discount, rounded to whole pence. */
export function applyPercentOff(price: number, percent: number): number {
  return Math.round(Number(price) * (1 - percent / 100) * 100) / 100;
}

/**
 * Valid rules that apply today on the venue clock and have not finished
 * yet (a 09:00-12:00 rule is gone by 14:00). Used for the "Today's deals"
 * strip, where an expired window would send people to a slot that is no
 * longer discounted.
 */
export function offPeakRulesLeftToday(
  rules: OffPeakDiscountRule[] | undefined | null,
  atMillis: number,
  timeZone = "Europe/London"
): OffPeakDiscountRule[] {
  const { dayName, minutesOfDay } = localDayAndMinutes(atMillis, timeZone);
  return validOffPeakRules(rules).filter(
    (rule) => rule.days.includes(dayName) && minutesOfDay < toMinutes(rule.endTime)
  );
}

/**
 * The rules a business has stored. The profile editor writes them to
 * businesses.extra (/api/account/business-profile) and the dashboard reads
 * extra first; the bookings routes and the quiet-deals cron read settings
 * first. One reader for all, in the WRITER's order: extra, then the legacy
 * settings copy (rows from before the editor wrote extra).
 */
export function storedOffPeakRules(settings: unknown, extra: unknown): OffPeakDiscountRule[] {
  const fromExtra = extra && typeof extra === "object" ? (extra as Record<string, unknown>).offPeakDiscounts : undefined;
  if (Array.isArray(fromExtra)) return fromExtra as OffPeakDiscountRule[];
  const fromSettings = settings && typeof settings === "object" ? (settings as Record<string, unknown>).offPeakDiscounts : undefined;
  return Array.isArray(fromSettings) ? (fromSettings as OffPeakDiscountRule[]) : [];
}
