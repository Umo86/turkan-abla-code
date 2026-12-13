// The one minimum-age rule for account registration.
//
// Business owners must be 18 or over, customers 16 or over. The same function
// decides it in the browser (for a fast message) and on the server (the real
// gate: /api/account/bootstrap and /api/account/onboarding).
//
// Import-free on purpose, like the rest of the pure lib modules, so
// `node --test` can load it directly.
//
// "Today" is the calendar date in Europe/London, whatever the server's or the
// visitor's own timezone: Vercel runs in UTC, and without a fixed zone someone
// turning 18 today could be refused for an hour every summer night.

export const OWNER_MIN_AGE = 18;
export const CUSTOMER_MIN_AGE = 16;
/** Older than this is a typo, not an applicant. */
export const MAX_PLAUSIBLE_AGE = 120;

export type RegistrationAccountType = "business" | "customer";

/**
 *  - "ok"        old enough
 *  - "under_age" a real, plausible date of birth that is below the minimum
 *  - "invalid"   missing, malformed, impossible (31 February), in the future,
 *                or implausibly old. Never reported as "under age".
 */
export type AgeCheckResult = "ok" | "under_age" | "invalid";

/** Error codes the registration APIs return alongside the translated message. */
export const AGE_ERROR_CODES = {
  underAge: "under_age",
  invalid: "dob_invalid",
  required: "age_required",
} as const;

export interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number;
}

export function minimumAgeFor(accountType: RegistrationAccountType): number {
  return accountType === "business" ? OWNER_MIN_AGE : CUSTOMER_MIN_AGE;
}

const londonDateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's calendar date in Europe/London. */
export function londonToday(now: Date = new Date()): CalendarDate {
  const parts = londonDateFormat.formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Strict "YYYY-MM-DD" of a date that really exists; null for anything else. */
export function parseDateOfBirth(value: unknown): CalendarDate | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  if (day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/**
 * Completed years of age on `today`. The birthday itself counts, so someone
 * born on 29 November 2008 is 18 on 29 November 2026. A 29 February birthday
 * falls on 1 March in a year without one.
 */
export function ageOn(dob: CalendarDate, today: CalendarDate): number {
  const hadBirthday = today.month > dob.month || (today.month === dob.month && today.day >= dob.day);
  return today.year - dob.year - (hadBirthday ? 0 : 1);
}

export function checkMinimumAge(dobIso: unknown, minimumAge: number, now: Date = new Date()): AgeCheckResult {
  const dob = parseDateOfBirth(dobIso);
  if (!dob) return "invalid";
  const today = londonToday(now);
  const isFuture =
    dob.year > today.year ||
    (dob.year === today.year && (dob.month > today.month || (dob.month === today.month && dob.day > today.day)));
  if (isFuture) return "invalid";
  const age = ageOn(dob, today);
  if (age > MAX_PLAUSIBLE_AGE) return "invalid";
  return age >= minimumAge ? "ok" : "under_age";
}

// ---------------------------------------------------------------------------
// The three-select date of birth field (DateOfBirthSelect).
// ---------------------------------------------------------------------------

/** What the three selects hold: "" until chosen. */
export interface DobParts {
  day: string;
  month: string;
  year: string;
}

export const EMPTY_DOB: DobParts = { day: "", month: "", year: "" };

export function isDobComplete(parts: DobParts): boolean {
  return Boolean(parts.day && parts.month && parts.year);
}

/** "YYYY-MM-DD" once all three are chosen, otherwise "". Not validated here. */
export function dobPartsToIso(parts: DobParts): string {
  if (!isDobComplete(parts)) return "";
  return `${parts.year.padStart(4, "0")}-${parts.month.padStart(2, "0")}-${parts.day.padStart(2, "0")}`;
}

export function isoToDobParts(value: unknown): DobParts {
  const dob = parseDateOfBirth(value);
  if (!dob) return { ...EMPTY_DOB };
  return { day: String(dob.day), month: String(dob.month), year: String(dob.year) };
}

/** Years offered by the year select, newest first. */
export function dobYearOptions(now: Date = new Date()): number[] {
  const current = londonToday(now).year;
  return Array.from({ length: MAX_PLAUSIBLE_AGE + 1 }, (_, index) => current - index);
}

/** What the form should say about the selects, before any request is made. */
export type DobFormState = "incomplete" | AgeCheckResult;

export function checkDobParts(parts: DobParts, minimumAge: number, now: Date = new Date()): DobFormState {
  if (!isDobComplete(parts)) return "incomplete";
  return checkMinimumAge(dobPartsToIso(parts), minimumAge, now);
}
