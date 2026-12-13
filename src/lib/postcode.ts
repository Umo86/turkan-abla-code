/**
 * Postcode checks for the markets businesses sign up in.
 *
 * Shape checks only: a postcode that passes is WELL FORMED, not proven to
 * exist (there is no address-lookup service behind this yet). Used in the
 * browser for a fast message and on the server as the real rule
 * (/api/account/onboarding, /api/account/business-setup).
 *
 * Dependency-free so `node --test` can load it directly.
 */

/**
 * A full UK postcode, any case, with or without the space: "N1 9GU",
 * "sw1a1aa", "EC1A 1BB". Also the special "GIR 0AA". BFPO is not accepted -
 * a forces address is not a place customers can book.
 */
const UK_FULL = /^(GIR ?0AA|[A-PR-UWYZ](?:[0-9][0-9A-HJKPSTUW]?|[A-HK-Y][0-9][0-9ABEHMNPRV-Y]?) ?[0-9][ABD-HJLNP-UW-Z]{2})$/i;

/** The outward code alone ("N1", "SW1A", "E14"), used for travel areas. */
const UK_DISTRICT = /^[A-PR-UWYZ](?:[0-9][0-9A-HJKPSTUW]?|[A-HK-Y][0-9][0-9ABEHMNPRV-Y]?)$/i;

export function isUkPostcode(value: unknown): boolean {
  return typeof value === "string" && UK_FULL.test(value.trim());
}

export function isUkPostcodeDistrict(value: unknown): boolean {
  return typeof value === "string" && UK_DISTRICT.test(value.trim());
}

/** "sw1a1aa" -> "SW1A 1AA". Returns "" for anything that is not a UK postcode. */
export function formatUkPostcode(value: unknown): string {
  if (!isUkPostcode(value)) return "";
  const compact = String(value).replace(/\s+/g, "").toUpperCase();
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

/**
 * European postcode formats, for the countries in the EU market
 * (src/lib/markets.ts). Each is the national format; the example is what the
 * error message shows. A country missing from the table falls back to a
 * loose "letters, digits, space or dash" check.
 */
export const EU_POSTCODE_FORMATS: Record<string, { pattern: RegExp; example: string }> = {
  AT: { pattern: /^\d{4}$/, example: "1010" },
  BE: { pattern: /^\d{4}$/, example: "1000" },
  BG: { pattern: /^\d{4}$/, example: "1000" },
  CH: { pattern: /^\d{4}$/, example: "8001" },
  CY: { pattern: /^\d{4}$/, example: "1010" },
  CZ: { pattern: /^\d{3} ?\d{2}$/, example: "110 00" },
  DE: { pattern: /^\d{5}$/, example: "10115" },
  DK: { pattern: /^\d{4}$/, example: "1050" },
  EE: { pattern: /^\d{5}$/, example: "10111" },
  ES: { pattern: /^\d{5}$/, example: "28001" },
  FI: { pattern: /^\d{5}$/, example: "00100" },
  FR: { pattern: /^\d{5}$/, example: "75001" },
  GR: { pattern: /^\d{3} ?\d{2}$/, example: "105 57" },
  HR: { pattern: /^\d{5}$/, example: "10000" },
  HU: { pattern: /^\d{4}$/, example: "1051" },
  IE: { pattern: /^[A-Z]\d[\dW] ?[A-Z\d]{4}$/i, example: "D02 X285" },
  IS: { pattern: /^\d{3}$/, example: "101" },
  IT: { pattern: /^\d{5}$/, example: "00118" },
  LI: { pattern: /^\d{4}$/, example: "9490" },
  LT: { pattern: /^(LT-)?\d{5}$/i, example: "01100" },
  LU: { pattern: /^(L-)?\d{4}$/i, example: "1009" },
  LV: { pattern: /^(LV-)?\d{4}$/i, example: "LV-1010" },
  MT: { pattern: /^[A-Z]{3} ?\d{4}$/i, example: "VLT 1117" },
  NL: { pattern: /^\d{4} ?[A-Z]{2}$/i, example: "1012 AB" },
  NO: { pattern: /^\d{4}$/, example: "0150" },
  PL: { pattern: /^\d{2}-\d{3}$/, example: "00-001" },
  PT: { pattern: /^\d{4}-\d{3}$/, example: "1000-001" },
  RO: { pattern: /^\d{6}$/, example: "010011" },
  SE: { pattern: /^\d{3} ?\d{2}$/, example: "111 22" },
  SI: { pattern: /^\d{4}$/, example: "1000" },
  SK: { pattern: /^\d{3} ?\d{2}$/, example: "811 01" },
};

const LOOSE = /^[A-Z0-9][A-Z0-9 -]{1,9}$/i;

/** Turkish postcodes are five digits. Optional in Türkiye: the il/ilçe is what matters. */
export function isTrPostcode(value: unknown): boolean {
  return typeof value === "string" && /^\d{5}$/.test(value.trim());
}

/** Is this a well-formed postcode for the given country (ISO code)? */
export function isPostcodeFor(country: string, value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const code = String(country || "").toUpperCase();
  if (code === "GB") return isUkPostcode(trimmed);
  if (code === "TR") return isTrPostcode(trimmed);
  const format = EU_POSTCODE_FORMATS[code];
  return format ? format.pattern.test(trimmed) : LOOSE.test(trimmed);
}

/** The example shown in "Example: N1 9GU". */
export function postcodeExample(country: string): string {
  const code = String(country || "").toUpperCase();
  if (code === "GB") return "N1 9GU";
  if (code === "TR") return "34710";
  return EU_POSTCODE_FORMATS[code]?.example ?? "";
}

/** Stored form: UK postcodes formatted "SW1A 1AA", others trimmed and upper-cased. */
export function normalisePostcode(country: string, value: unknown): string {
  const code = String(country || "").toUpperCase();
  if (code === "GB") return formatUkPostcode(value);
  return String(value ?? "").trim().toUpperCase().replace(/\s+/g, " ").slice(0, 16);
}

/**
 * A postcode a CUSTOMER types (onboarding step 3, Settings > Personal
 * details): "the postcodes you would travel to". In the UK an outward code
 * alone ("N1", "SW1A") is as useful as a full postcode, so both are accepted;
 * elsewhere the country's own format applies (isPostcodeFor).
 */
export function isCustomerPostcode(country: string, value: unknown): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  const code = String(country || "").toUpperCase() || "GB";
  if (code === "GB") return isUkPostcode(value) || isUkPostcodeDistrict(value);
  return isPostcodeFor(code, value);
}

/** Stored form of a customer postcode: "e8 3dl" -> "E8 3DL", "n1" -> "N1". "" when not valid. */
export function normaliseCustomerPostcode(country: string, value: unknown): string {
  if (!isCustomerPostcode(country, value)) return "";
  const code = String(country || "").toUpperCase() || "GB";
  if (code === "GB" && isUkPostcodeDistrict(value)) return String(value).trim().toUpperCase();
  return normalisePostcode(code, value);
}

/**
 * Forgiving check for an optional customer postcode field: blank is fine
 * (`{ ok: true, value: "" }`), a well-formed one comes back in its stored
 * form, anything else is `{ ok: false }`. Used by the browser for the field
 * message and by the API routes as the real rule.
 */
export function checkCustomerPostcode(country: string, value: unknown): { ok: true; value: string } | { ok: false } {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return { ok: true, value: "" };
  const stored = normaliseCustomerPostcode(country, raw);
  return stored ? { ok: true, value: stored } : { ok: false };
}

/**
 * Free text that may contain a UK postcode typed in any case ("12 Mare St,
 * e8 3dl"): each full UK postcode in it is rewritten in its stored form
 * ("E8 3DL"). Everything else is left exactly as typed. Used for the public
 * business address.
 */
const UK_FULL_IN_TEXT = /(^|[^A-Z0-9])((?:[A-PR-UWYZ](?:[0-9][0-9A-HJKPSTUW]?|[A-HK-Y][0-9][0-9ABEHMNPRV-Y]?)) ?[0-9][ABD-HJLNP-UW-Z]{2})(?=$|[^A-Z0-9])/gi;
// "W1 3rd floor", "Block E1 1st Floor": an outward code followed by an
// ordinal has the shape of a postcode ("W1 3RD") but is not one. When the
// inward part, as typed, is a lower-case ordinal (1st, 2nd, 3rd, 4th...), the
// text is left exactly as typed (final check r28: it was stored as "3RD").
const ORDINAL_INWARD = /\s?(?:1st|2nd|3rd|[04-9]th)$/;
export function normalisePostcodesInText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(UK_FULL_IN_TEXT, (match, before: string, postcode: string) =>
    ORDINAL_INWARD.test(postcode) ? match : `${before}${formatUkPostcode(postcode)}`);
}
