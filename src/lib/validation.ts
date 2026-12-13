// Shared validation & sanitization helpers used across every form in the app.
// Applied at submit-time (not per-keystroke).
//
// The user-facing sentences live in ../lib/i18n/messages/validation.ts and are
// read through `translate()` with an explicit `locale` argument. This module is
// imported by node tests, so it must stay free of the "@/" alias and of
// anything React-coupled - the locale is passed IN, never pulled from
// LocaleContext. Relative imports carry an explicit ".ts" extension for the
// same reason (see tsconfig's allowImportingTsExtensions note).

import type { Locale } from "./i18n/config.ts";
import { translate } from "./i18n/t.ts";
import { validationMessages } from "./i18n/messages/validation.ts";
import { checkMinimumAge, OWNER_MIN_AGE } from "./ageCheck.ts";

type ValidationKey = keyof (typeof validationMessages)["en"];

function v(locale: Locale, key: ValidationKey, vars?: Record<string, string | number>): string {
  return translate(validationMessages, locale, key, vars);
}

export const MAX_LENGTHS = {
  name: 80,
  nickname: 40,
  addressLine: 160,
  postcode: 12,
  phone: 20,
  interestNote: 200,
  reviewComment: 1000,
  offerText: 500,
  serviceName: 80,
};

/** Trim, strip angle brackets (basic XSS guard), and enforce a max length. */
export function sanitizeText(input: string | null | undefined, maxLen: number = 200): string {
  if (!input) return "";
  const stripped = input.replace(/[<>]/g, "").trim();
  return stripped.slice(0, maxLen);
}

/** Rejects obvious script/event-handler injection patterns. Returns true if input looks safe. */
/**
 * A URL that is safe to render into an <a href> - absolute http(s) only.
 * Anything else ("javascript:...", "data:...", relative paths, garbage)
 * returns "" so the caller renders no link at all. STORED business content
 * (social links) goes through this both at write time and at render time -
 * render-side too because rows written before the write-side check exist.
 */
export function safeHttpUrl(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

export function assertSafe(input: string | null | undefined): boolean {
  if (!input) return true;
  const dangerous = /<\s*script|javascript:|<[^>]*\son\w+\s*=|<\s*iframe/i;
  return !dangerous.test(input);
}

export function isValidEmail(email: string): boolean {
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Accepts any international E.164 number: a leading +, a non-zero country digit,
 * then 7-15 total digits. Firebase rejects genuinely malformed numbers anyway, so
 * this only needs to catch obvious typos rather than restrict which countries can
 * register.
 */
export function isValidPhone(phone: string): boolean {
  if (!phone) return false;
  return /^\+[1-9]\d{6,14}$/.test(phone.replace(/[\s-()]/g, ""));
}

/**
 * Sanitizes and formats a raw phone string into standard E.164 format (+[country code][number]).
 * Returns null if the phone number is invalid.
 */
export function sanitizeAndFormatPhone(
  rawPhone: string | null | undefined,
  defaultCountryCode = "+44"
): string | null {
  if (!rawPhone || typeof rawPhone !== "string") return null;

  let trimmed = rawPhone.trim();
  if (!trimmed) return null;

  // Reject characters that are not digits, plus, parentheses, spaces, dashes, dots, or tabs
  if (/[^\d+\-(). \t]/.test(trimmed)) {
    return null;
  }

  // Reject if + is placed anywhere other than index 0 or if there are multiple + signs
  if (trimmed.indexOf("+") > 0 || (trimmed.match(/\+/g) || []).length > 1) {
    return null;
  }

  // Check if (0) or (00) parenthetical trunk prefix is present
  let hadParentheticalZero = false;
  if (/\(0+\)/.test(trimmed)) {
    hadParentheticalZero = true;
    trimmed = trimmed.replace(/\(0+\)/g, "");
  }

  // Remove formatting delimiters
  let cleaned = trimmed.replace(/[\s\-().\t]/g, "");
  if (!cleaned) return null;

  const defaultCc = defaultCountryCode.startsWith("+")
    ? defaultCountryCode
    : "+" + defaultCountryCode;

  // Handle leading prefixes:
  if (cleaned.startsWith("00")) {
    cleaned = "+" + cleaned.slice(2);
  } else if (cleaned.startsWith("0")) {
    cleaned = defaultCc + cleaned.slice(1);
  } else if (!cleaned.startsWith("+")) {
    cleaned = "+" + cleaned;
  }

  // Handle explicit redundant trunk 0 right after default country code (e.g. +4407700900000 -> +447700900000)
  // unless parenthetical (0) was already removed.
  if (!hadParentheticalZero && cleaned.startsWith(defaultCc + "0")) {
    cleaned = defaultCc + cleaned.slice(defaultCc.length + 1);
  }

  // Validate E.164 format: + followed by a non-zero digit, then 6 to 14 digits (7 to 15 total digits after +)
  if (!/^\+[1-9]\d{6,14}$/.test(cleaned)) {
    return null;
  }

  return cleaned;
}

/**
 * Password policy shared by customer and business signup: at least 6 characters,
 * one capital letter, and one symbol.
 *
 * Returns CODES, not prose. The previous version returned English noun
 * fragments ("at least 6 characters", "a capital letter") that
 * passwordErrorMessage() then comma-joined - a shape that cannot be
 * translated, because Turkish needs the verb and the connector to change with
 * the list rather than gluing nouns together with commas.
 */
export type PasswordIssue = "length" | "capital" | "symbol";

export function passwordRequirementIssues(password: string): PasswordIssue[] {
  const issues: PasswordIssue[] = [];
  if (password.length < 6) issues.push("length");
  if (!/[A-Z]/.test(password)) issues.push("capital");
  if (!/[^A-Za-z0-9]/.test(password)) issues.push("symbol");
  return issues;
}

export function isStrongPassword(password: string): boolean {
  return passwordRequirementIssues(password).length === 0;
}

/**
 * One WHOLE sentence per combination of unmet requirements, chosen per locale.
 * "" when the field is empty or the password already passes, so callers can
 * simply hide the line.
 *
 * `locale` defaults to English so existing call sites keep compiling.
 */
const PASSWORD_ERROR_KEYS: Record<string, ValidationKey> = {
  length: "password.error.length",
  capital: "password.error.capital",
  symbol: "password.error.symbol",
  "length,capital": "password.error.lengthCapital",
  "length,symbol": "password.error.lengthSymbol",
  "capital,symbol": "password.error.capitalSymbol",
  "length,capital,symbol": "password.error.all",
};

export function passwordErrorMessage(password: string, locale: Locale = "en"): string {
  if (!password) return "";
  const issues = passwordRequirementIssues(password);
  if (issues.length === 0) return "";
  const key = PASSWORD_ERROR_KEYS[issues.join(",")] ?? "password.error.all";
  return v(locale, key);
}

/** The grey hint under an untouched password field. */
export function passwordHint(locale: Locale = "en"): string {
  return v(locale, "password.hint");
}

/**
 * True when the date of birth is a real date and the person is at least
 * `years` old today. A thin wrapper over checkMinimumAge() in ageCheck.ts, so
 * every age gate in the app (browser and server) is the same calculation, with
 * "today" taken in Europe/London.
 */
export function isAtLeast(dobIso: string, years: number): boolean {
  return checkMinimumAge(dobIso, years) === "ok";
}

/**
 * Computed `max` for a <input type="date"> so under-age dates are discouraged.
 *
 * Built from the LOCAL date parts. `.toISOString()` converts to UTC first, which
 * shifted the boundary by a day for anyone west of Greenwich near midnight.
 */
export function maxDobForAge(years: number): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

// Named wrappers: `maxDobForAge16()` reads better at the call site than
// `maxDobForAge(16)`, and keeping them avoids churning six files.
/** Customers must be 16 or over. */
export const isAtLeast16 = (dobIso: string): boolean => isAtLeast(dobIso, 16);
export const maxDobForAge16 = (): string => maxDobForAge(16);
/** Business owners must be 18 or over. */
export const isAtLeast18 = (dobIso: string): boolean => isAtLeast(dobIso, 18);
export const maxDobForAge18 = (): string => maxDobForAge(18);

/**
 * Friendly "You're X years, Y months old" line shown next to the date-of-birth
 * field during onboarding, right above the confirm-your-age checkbox. Returns ""
 * for an invalid or empty date so callers can just hide the line.
 *
 * Composed from six whole sentences rather than by pluralising two fragments:
 * English pluralises the years and the months independently, Turkish pluralises
 * neither and puts the whole thing in a different order.
 *
 * `locale` defaults to English so existing call sites keep compiling.
 */
export function formatAgeFromDob(dobIso: string, locale: Locale = "en"): string {
  if (!dobIso) return "";
  const dob = new Date(`${dobIso}T00:00:00`);
  if (isNaN(dob.getTime())) return "";
  const today = new Date();
  if (dob > today) return "";

  let years = today.getFullYear() - dob.getFullYear();
  let months = today.getMonth() - dob.getMonth();
  if (today.getDate() < dob.getDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return "";

  if (months === 0) {
    return years === 1 ? v(locale, "age.oneYear") : v(locale, "age.manyYears", { years });
  }
  if (years === 1) {
    return months === 1
      ? v(locale, "age.oneYearOneMonth")
      : v(locale, "age.oneYearManyMonths", { months });
  }
  return months === 1
    ? v(locale, "age.manyYearsOneMonth", { years })
    : v(locale, "age.manyYearsManyMonths", { years, months });
}

/** "You must be 16 or over to use this platform." - shared by the wizard, the profile page and the API route. */
export function minimumAgeMessage(years: 16 | 18 = 16, locale: Locale = "en"): string {
  return v(locale, years === 18 ? "age.min18" : "age.min16");
}

/**
 * The refusal shown when a registration is turned down for age:
 * "You are under 18 and cannot register." (business owners) or
 * "You are under 16 and cannot register." (customers). One function for the
 * forms and the API routes, so the wording cannot drift between them.
 */
export function underAgeMessage(minimumAge: number, locale: Locale = "en"): string {
  return v(locale, minimumAge >= OWNER_MIN_AGE ? "age.under18" : "age.under16");
}

/** "Choose the day, month and year..." - the selects are not all filled in. */
export function dobIncompleteMessage(locale: Locale = "en"): string {
  return v(locale, "age.dobIncomplete");
}

/** An impossible, future or implausibly old date of birth. */
export function dobInvalidMessage(locale: Locale = "en"): string {
  return v(locale, "age.dobInvalid");
}
