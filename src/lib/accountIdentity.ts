// One email and one phone number per business account, and the free-text
// "Other" business type. Pure and import-light so node --test can pin the
// rules; the routes that enforce them are /api/auth/check-availability (early
// answer), /api/account/bootstrap (creation), /api/account/profile and
// /api/account/business-profile (later changes), backed by the partial unique
// index from migration 0041.

import { normalizePhone } from "./crm/core.ts";

/** Error codes returned alongside the translated message. */
export const IDENTITY_ERROR_CODES = {
  emailTaken: "email_taken",
  phoneTaken: "phone_taken",
  otherCategoryRequired: "other_category_required",
} as const;

/** Name of the partial unique index on business owners' phone numbers (0041). */
export const BUSINESS_PHONE_UNIQUE_INDEX = "profiles_business_phone_unique";

/** Trimmed and lower-cased; "" when it is not a plausible address. */
export function canonicalEmail(value: unknown): string {
  const email = String(value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : "";
}

/**
 * The one form a phone number is compared and stored in: E.164.
 *
 * "+44 7911 123456", "0044 7911 123456", "07911 123456" and "(07911) 123-456"
 * are all +447911123456; "+90 532 123 45 67", "0090 532..." and (with a
 * Turkish default country) "0532 123 45 67" are all +905321234567. Reuses the
 * CRM normaliser so there is one set of rules. "" when it cannot be a number.
 */
export function canonicalPhone(value: unknown, defaultCountry: string = "GB"): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  // "+44 (0)7911 123456": the bracketed trunk zero is not part of the number.
  const withoutTrunk = /^(\+|00)/.test(raw) ? raw.replace(/\(0\)/g, "") : raw;
  let normalised = normalizePhone(withoutTrunk, defaultCountry);
  // "+4407911123456" / "+9005321234567": a trunk zero typed after the code.
  const trunk = /^\+(44|90)0(\d+)$/.exec(normalised);
  if (trunk) normalised = `+${trunk[1]}${trunk[2]}`;
  return /^\+[1-9]\d{6,14}$/.test(normalised) ? normalised : "";
}

/** True when two typed numbers are the same number. Unparseable never matches. */
export function samePhone(a: unknown, b: unknown, defaultCountry: string = "GB"): boolean {
  const left = canonicalPhone(a, defaultCountry);
  return Boolean(left) && left === canonicalPhone(b, defaultCountry);
}

/** A Postgres unique-violation on the business phone index (a lost race). */
export function isBusinessPhoneConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  const text = typeof message === "string" ? message : "";
  return text.includes(BUSINESS_PHONE_UNIQUE_INDEX) && (code === "23505" || /duplicate key|unique/i.test(text));
}

// ---------------------------------------------------------------------------
// "Other" business type
// ---------------------------------------------------------------------------

/** The stored category VALUE that asks for a description. Never translated. */
export const OTHER_CATEGORY = "Other";
export const OTHER_CATEGORY_MIN = 2;
export const OTHER_CATEGORY_MAX = 60;

/**
 * What the owner typed after choosing "Other", made safe to store: plain text
 * (angle brackets and control characters removed), whitespace collapsed,
 * trimmed. Returns "" when the result is not 2-60 characters - callers treat
 * that as "missing". Output is still escaped by React wherever it is shown.
 */
export function cleanOtherCategory(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    // Invisible and direction-changing characters (zero-width, bidi overrides
    // and isolates, BOM): they can flip or hide text on a public page.
    .replace(/[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const length = [...text].length;
  if (length < OTHER_CATEGORY_MIN || length > OTHER_CATEGORY_MAX) return "";
  return text;
}

/**
 * The business type to SHOW: the owner's own words instead of a bare "Other".
 * Only for display - filters and matching keep using the stored category.
 */
export function displayCategory(category: unknown, otherCategory: unknown): string {
  const value = typeof category === "string" ? category : "";
  if (value !== OTHER_CATEGORY) return value;
  return cleanOtherCategory(otherCategory) || value;
}
