/**
 * Field rules for what a business tells us during sign-up and in the dashboard
 * checklist. Each `clean*` function returns either the value to store or a
 * short error CODE; the browser maps the code to a translated message next to
 * the field (src/lib/i18n/messages/businessOnboarding.ts, `fieldError.<code>`),
 * and the server returns the same codes in `{ fields: { name: code } }`.
 *
 * The same functions run in the browser (fast feedback) and on the server
 * (the real rule). Dependency-free apart from relative .ts imports so
 * `node --test` can load it directly.
 */

import { canonicalEmail, canonicalPhone } from "./accountIdentity.ts";
import { isAllowedContactPhone } from "./smsDestinations.ts";
import { WORLD_CALLING_CODES, WORLD_COUNTRIES } from "./worldCountries.ts";
import { isPostcodeFor, isUkPostcodeDistrict, normalisePostcode } from "./postcode.ts";
import { normalizeSocialLink } from "./socialLinks.ts";
import { hoursProblems } from "./hoursValidation.ts";

export const FIELD_ERRORS = {
  required: "required",
  phone: "invalid_phone",
  email: "invalid_email",
  website: "invalid_website",
  postcode: "invalid_postcode",
  district: "invalid_district",
  companyNumber: "invalid_company_number",
  registration: "invalid_registration",
  taxNumber: "invalid_tax_number",
  mersis: "invalid_mersis",
  vat: "invalid_vat",
  instagram: "invalid_instagram",
  /** A social link that is not a profile on its platform (key `socials.<index>`). */
  social: "invalid_social",
  tooShort: "too_short",
  tooLong: "too_long",
  choice: "invalid_choice",
  hours: "invalid_hours",
  noOpenDay: "no_open_day",
  date: "invalid_date",
  radius: "invalid_radius",
  /** A business country is fixed once on record - see countryLock.ts. */
  countryLocked: "country_locked",
  phoneTaken: "phone_taken",
  ageRequired: "age_required",
} as const;

export type FieldErrorCode = (typeof FIELD_ERRORS)[keyof typeof FIELD_ERRORS];
export type FieldErrors = Record<string, FieldErrorCode>;
export type Cleaned<T> = { ok: true; value: T } | { ok: false; error: FieldErrorCode };

const ok = <T>(value: T): Cleaned<T> => ({ ok: true, value });
const fail = <T>(error: FieldErrorCode): Cleaned<T> => ({ ok: false, error });

/** Plain text: control characters and angle brackets removed, spaces collapsed. */
export function plainText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * r28: a required text field that WAS SENT may not be empty or only spaces.
 * Keys that were not sent are left alone (PATCH keeps what is stored). The
 * answer is the routes' usual field-error shape (`fields`: key -> code).
 */
export function blankRequiredFields(body: Record<string, unknown>, keys: readonly string[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const key of keys) {
    if (key in body && isBlankRequiredText(body[key], NAME_KEYS.has(key))) errors[key] = FIELD_ERRORS.required;
  }
  return errors;
}

/** The required keys that hold a NAME (a person's, a business's, a service's or a product's). */
const NAME_KEYS = new Set(["name", "displayName", "businessName"]);

// Characters that print nothing: controls, format characters (zero-width
// space/joiners, word joiner, BOM, bidi marks), every kind of space, and the
// Hangul fillers that render blank.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Z}\u115F\u1160\u3164\uFFA0]/gu;

/**
 * Final check r28: is this required text blank for the reader? Not text, or
 * nothing left once invisible characters (and the < > plainText strips) are
 * gone - "\u200B" or "\u2060\u00A0" used to pass as a name. A NAME must also
 * hold at least one letter or digit, so "..." or an emoji alone is not one.
 * Used by the routes (blankRequiredFields) and by the forms, so both agree.
 */
export function isBlankRequiredText(value: unknown, isName = false): boolean {
  if (typeof value !== "string") return true;
  const visible = value.replace(/[<>]/g, "").replace(INVISIBLE, "");
  if (!visible) return true;
  return isName && !/[\p{L}\p{N}]/u.test(visible);
}

/** Required text of a given length. */
export function cleanRequiredText(value: unknown, min: number, max: number): Cleaned<string> {
  const text = plainText(value, max + 1);
  if (!text) return fail(FIELD_ERRORS.required);
  if ([...text].length < min) return fail(FIELD_ERRORS.tooShort);
  if ([...text].length > max) return fail(FIELD_ERRORS.tooLong);
  return ok(text);
}

/**
 * A contact phone number. "" is allowed when `required` is false (it clears
 * the field). Stored in E.164; any country's number is accepted (never
 * premium-rate ranges) - the same rule as sign-up.
 */
export function cleanPhone(value: unknown, country = "GB", required = false): Cleaned<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return required ? fail(FIELD_ERRORS.required) : ok("");
  const canonical = canonicalPhone(raw, country || "GB");
  if (!canonical || !isAllowedContactPhone(canonical)) return fail(FIELD_ERRORS.phone);
  return ok(canonical);
}

/**
 * The calling code for every country (src/lib/worldCountries.ts) - anyone in
 * any country may sign up, so the owner's mobile may be from anywhere.
 */
export const BUSINESS_CALLING_CODES: Readonly<Record<string, string>> = Object.fromEntries(
  WORLD_COUNTRIES.filter((c) => c.callingCode).map((c) => [c.code, c.callingCode])
);

/** "" when the country has no entry. */
export function callingCodeForCountry(country: unknown): string {
  return BUSINESS_CALLING_CODES[String(country ?? "").toUpperCase()] ?? "";
}

const KNOWN_CALLING_CODES = new Set(WORLD_CALLING_CODES);

/**
 * The owner's mobile at sign-up, with the calling code chosen EXPLICITLY
 * beside the number (it defaults from the business country on the same step).
 * Nothing is guessed: "0532 123 45 67" typed under +44 is a UK number or
 * nothing, never silently a Turkish one, so the same real number cannot exist
 * once as +44... and once as +90... on two accounts.
 *
 *  - a number typed with its own "+" or "00" prefix must carry that same code;
 *  - otherwise one national trunk zero is dropped (Italy keeps it) and the
 *    code is put in front;
 *  - the result must be a valid number for its code (UK: 07..., TR: 05...),
 *    never a premium range.
 */
export function cleanMobileWithCallingCode(value: unknown, callingCode: unknown, required = true): Cleaned<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return required ? fail(FIELD_ERRORS.required) : ok("");
  const code = typeof callingCode === "string" ? callingCode.trim() : "";
  if (!KNOWN_CALLING_CODES.has(code)) return fail(FIELD_ERRORS.phone);
  let digits = raw.replace(/[\s().-]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  let candidate: string;
  if (digits.startsWith("+")) {
    candidate = digits.replace(/^\+(44|90)0/, "+$1");
    if (!candidate.startsWith(code)) return fail(FIELD_ERRORS.phone);
  } else {
    if (!/^\d{5,14}$/.test(digits)) return fail(FIELD_ERRORS.phone);
    const national = code === "+39" ? digits : digits.replace(/^0/, "");
    candidate = `${code}${national}`;
  }
  if (!/^\+[1-9]\d{6,14}$/.test(candidate)) return fail(FIELD_ERRORS.phone);
  // Sign-up asks for a MOBILE: UK 07..., Türkiye 05...
  if (code === "+44" && !/^\+447\d{9}$/.test(candidate)) return fail(FIELD_ERRORS.phone);
  if (code === "+90" && !/^\+905\d{9}$/.test(candidate)) return fail(FIELD_ERRORS.phone);
  return isAllowedContactPhone(candidate) ? ok(candidate) : fail(FIELD_ERRORS.phone);
}

export function cleanEmail(value: unknown, required = false): Cleaned<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return required ? fail(FIELD_ERRORS.required) : ok("");
  const email = canonicalEmail(raw);
  return email ? ok(email) : fail(FIELD_ERRORS.email);
}

/**
 * A website. "" clears it. "example.com" is accepted and stored as
 * "https://example.com/"; anything that is not http(s) with a real host name
 * ("not a website", "javascript:...") is refused. It is shown as a link on the
 * public page, so only http(s) may ever be stored.
 */
export function cleanWebsite(value: unknown): Cleaned<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return ok("");
  if (/\s/.test(raw) || raw.length > 200) return fail(FIELD_ERRORS.website);
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return fail(FIELD_ERRORS.website);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(url.hostname)) return fail(FIELD_ERRORS.website);
    return ok(url.href);
  } catch {
    return fail(FIELD_ERRORS.website);
  }
}

/**
 * Instagram from "@name", "name" or an instagram.com link. "" clears it.
 * The value is the link to store: the SAME normaliser the profile editor and
 * /api/account/business-profile use (socialLinks.ts), so "@salon" typed in
 * the checklist and in Profile > Social media both become
 * https://www.instagram.com/salon/.
 */
export function cleanInstagram(value: unknown): Cleaned<string> {
  const result = normalizeSocialLink("Instagram", typeof value === "string" ? value : "");
  return result.ok ? ok(result.url) : fail(FIELD_ERRORS.instagram);
}

/** A postcode for the business's country. `required` false lets "" through. */
export function cleanPostcode(value: unknown, country: string, required: boolean): Cleaned<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return required ? fail(FIELD_ERRORS.required) : ok("");
  return isPostcodeFor(country, raw) ? ok(normalisePostcode(country, raw)) : fail(FIELD_ERRORS.postcode);
}

/** A UK postcode district ("N1", "SW1A") or a full postcode, for a travel area. */
export function cleanPostcodeDistrict(value: unknown, country: string): Cleaned<string> {
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!raw) return fail(FIELD_ERRORS.required);
  if (country === "GB") {
    if (isUkPostcodeDistrict(raw)) return ok(raw);
    if (isPostcodeFor("GB", raw)) return ok(normalisePostcode("GB", raw));
    return fail(FIELD_ERRORS.district);
  }
  return /^[A-Z0-9][A-Z0-9 -]{0,9}$/.test(raw) ? ok(raw) : fail(FIELD_ERRORS.district);
}

// ---------------------------------------------------------------------------
// Company and tax identifiers
// ---------------------------------------------------------------------------

/**
 * UK Companies House number: 8 characters - 8 digits, or 2 letters + 6 digits
 * (SC, NI, OC for an LLP...). Spaces are ignored.
 */
export function cleanUkCompanyNumber(value: unknown): Cleaned<string> {
  const raw = typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : "";
  if (!raw) return fail(FIELD_ERRORS.required);
  return /^(\d{8}|[A-Z]{2}\d{6})$/.test(raw) ? ok(raw) : fail(FIELD_ERRORS.companyNumber);
}

/** A registration number elsewhere: letters, digits, spaces, dot, slash or dash. */
export function cleanRegistrationNumber(value: unknown, required = false): Cleaned<string> {
  const raw = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!raw) return required ? fail(FIELD_ERRORS.required) : ok("");
  return /^[A-Za-z0-9][A-Za-z0-9 ./-]{1,39}$/.test(raw) && /\d/.test(raw) ? ok(raw.toUpperCase()) : fail(FIELD_ERRORS.registration);
}

/** True for an 11-digit T.C. Kimlik No with valid check digits. */
export function isValidTckn(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const d = value.split("").map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  if (tenth !== d[9]) return false;
  const eleventh = d.slice(0, 10).reduce((sum, digit) => sum + digit, 0) % 10;
  return eleventh === d[10];
}

/**
 * Turkish tax number: a 10-digit vergi kimlik numarası (VKN), or - for a sole
 * trader (şahıs işletmesi) - the 11-digit T.C. kimlik numarası, which is a
 * national ID and is treated as sensitive (see `isTckn`). Format only for the
 * VKN; the TCKN check digits are verified.
 */
export function cleanTrTaxNumber(value: unknown, allowTckn: boolean): Cleaned<{ value: string; isTckn: boolean }> {
  const raw = typeof value === "string" ? value.replace(/\s+/g, "") : "";
  if (!raw) return fail(FIELD_ERRORS.required);
  if (/^\d{10}$/.test(raw)) return ok({ value: raw, isTckn: false });
  if (allowTckn && isValidTckn(raw)) return ok({ value: raw, isTckn: true });
  return fail(FIELD_ERRORS.taxNumber);
}

/** MERSİS number: 16 digits. */
export function cleanMersis(value: unknown, required: boolean): Cleaned<string> {
  const raw = typeof value === "string" ? value.replace(/\s+/g, "") : "";
  if (!raw) return required ? fail(FIELD_ERRORS.required) : ok("");
  return /^\d{16}$/.test(raw) ? ok(raw) : fail(FIELD_ERRORS.mersis);
}

/** UK VAT number: GB + 9 or 12 digits (GD/HA for government and health bodies). */
export function cleanUkVat(value: unknown): Cleaned<string> {
  let raw = typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : "";
  if (!raw) return fail(FIELD_ERRORS.required);
  if (!raw.startsWith("GB")) raw = `GB${raw}`;
  return /^GB(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/.test(raw) ? ok(raw) : fail(FIELD_ERRORS.vat);
}

/** EU VAT number: two-letter country prefix then 2-13 letters/digits. */
export function cleanEuVat(value: unknown, country: string): Cleaned<string> {
  let raw = typeof value === "string" ? value.replace(/[\s.-]+/g, "").toUpperCase() : "";
  if (!raw) return fail(FIELD_ERRORS.required);
  const prefix = country === "GR" ? "EL" : country;
  if (!/^[A-Z]{2}/.test(raw)) raw = `${prefix}${raw}`;
  return /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(raw) ? ok(raw) : fail(FIELD_ERRORS.vat);
}

/** Masks an identifier for display: "••••••789". Never returns the full value. */
export function maskIdentifier(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  if (text.length <= 3) return text ? "•••" : "";
  return `${"•".repeat(Math.min(8, text.length - 3))}${text.slice(-3)}`;
}

/** YYYY-MM-DD that is a real date. "" when not. */
export function cleanIsoDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? value : "";
}

// ---------------------------------------------------------------------------
// Opening hours
// ---------------------------------------------------------------------------

export interface OpeningDay {
  day: string;
  open: string;
  close: string;
  isClosed: boolean;
}

/** Stored with ENGLISH weekday names - the booking engine compares them byte for byte. */
export const WEEK_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** A new business opens Monday-Saturday 09:00-18:00, Sunday closed, until it says otherwise. */
export function defaultOpeningHours(): OpeningDay[] {
  return WEEK_DAYS.map((day) => ({ day, open: "09:00", close: "18:00", isClosed: day === "Sunday" }));
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** At least one day open with an opening time before its closing time. */
export function hasOpenDay(hours: unknown): boolean {
  if (!Array.isArray(hours)) return false;
  return hours.some((entry) => {
    const h = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    return h.isClosed !== true && HHMM.test(String(h.open)) && HHMM.test(String(h.close)) && String(h.open) < String(h.close);
  });
}

/**
 * Seven days in Monday-first order. Each open day needs a valid opening time
 * before its closing time; at least one day must be open. Errors are keyed
 * `hours.<Day>` so the grid can mark the row.
 */
export function cleanOpeningHours(value: unknown): { ok: true; value: OpeningDay[] } | { ok: false; errors: FieldErrors } {
  const input = Array.isArray(value) ? value : [];
  const byDay = new Map<string, Record<string, unknown>>();
  for (const entry of input) {
    if (entry && typeof entry === "object") {
      const day = String((entry as Record<string, unknown>).day ?? "");
      if ((WEEK_DAYS as readonly string[]).includes(day)) byDay.set(day, entry as Record<string, unknown>);
    }
  }
  const errors: FieldErrors = {};
  const typed = WEEK_DAYS.map((day) => {
    const h = byDay.get(day) ?? { isClosed: true };
    const isClosed = h.isClosed === true || !byDay.has(day);
    return { day, open: String(h.open ?? "09:00").slice(0, 5), close: String(h.close ?? "18:00").slice(0, 5), isClosed };
  });
  // The one hours rule (hoursValidation.ts), shared with the profile editor
  // and /api/account/business-profile: a close before or at the open time
  // ("18:00 to 09:00", overnight) is refused, never saved as closed.
  for (const problem of hoursProblems(typed, "isClosed")) errors[`hours.${problem.day}`] = FIELD_ERRORS.hours;
  const days: OpeningDay[] = typed.map((h) => ({ ...h, open: HHMM.test(h.open) ? h.open : "09:00", close: HHMM.test(h.close) ? h.close : "18:00" }));
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  if (!hasOpenDay(days)) return { ok: false, errors: { hours: FIELD_ERRORS.noOpenDay } };
  return { ok: true, value: days };
}
