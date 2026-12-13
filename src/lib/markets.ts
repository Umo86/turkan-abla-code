/**
 * Country -> currency group, and whether a business there can take card
 * payments online (through its OWN Stripe account, via Stripe Connect).
 *
 * Owner decision (5 Dec 2026): ANYONE, in ANY country, may sign up - business
 * or customer. Every country in src/lib/worldCountries.ts is accepted. What a
 * business PAYS the platform is the same everywhere: the Bronze / Silver /
 * Gold plans in src/lib/plans.ts, billed in GBP, with no commission on any
 * booking. Add-ons are billed in GBP too.
 *
 * Only two things still follow the country, and neither is advertised:
 *
 *   1. The currency the business's OWN prices and customer payments are in.
 *      The database allows GBP, EUR and TRY (supabase/migrations/0032), so:
 *        EUR  the European countries that always priced in EUR (EU 27, NO,
 *             LI, CH, and IS on old rows) plus the other euro users (AD, MC,
 *             SM, VA, ME, XK and the EU's overseas regions);
 *        TRY  Turkey;
 *        GBP  everywhere else - the UK and Gibraltar, and the default for
 *             every other country.
 *      No existing business changes currency: every country offered before
 *      keeps exactly the currency it had.
 *
 *   2. Card payments online. Only where Stripe Connect can onboard the
 *      business's own account (STRIPE_CONNECT_COUNTRY_CODES). Everywhere else
 *      customers book online and pay at the business (cash only) - the rule
 *      Turkey always had, now general.
 *
 * "Market" (GB / EU / TR) is kept as an INTERNAL name for the currency group
 * (GBP / EUR / TRY): pricingModel.ts and the admin tables read it. It is never
 * shown to customers or businesses as a place.
 *
 * Dependency-free on purpose (node --test type-strips this file and cannot
 * resolve `@/` aliases) - the same rule as plans.ts and onlineCharge.ts.
 */

import { WORLD_COUNTRIES, worldCountry, worldCountryName } from "./worldCountries.ts";

export type MarketId = "GB" | "EU" | "TR";

/** Currencies a business's services, offers, products and bookings may be priced in. */
export type SupportedCurrency = "GBP" | "EUR" | "TRY";

/** The single currency every platform fee charged to a business is billed in. */
export const BUSINESS_BILLING_CURRENCY = "GBP" as const;

/** The 27 EU member states. */
export const EU_MEMBER_CODES = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
] as const;

/** EEA members outside the EU that Stripe supports, plus Switzerland. */
export const EEA_EXTRA_CODES = ["LI", "NO", "CH"] as const;

/**
 * The European countries whose VAT / registration rules the set-up forms
 * apply (EU 27 + NO, LI, CH). Iceland is in isEuMarketCountry too, as before.
 */
export const EU_MARKET_COUNTRY_CODES: readonly string[] = [...EU_MEMBER_CODES, ...EEA_EXTRA_CODES];

/**
 * Countries where Stripe Connect can onboard a business's OWN account with
 * card payments, for this platform (a UK Stripe platform). A STATIC list, so
 * it is the same on every server and in every test.
 *
 * Source (checked 30 Nov 2026, unchanged 5 Dec 2026): Stripe Connect docs,
 * "Cross-border payouts" / supported countries for a UK platform - connected
 * accounts with card payments are supported in the UK, the EEA and
 * Switzerland - and stripe.com/global, which does NOT list Iceland.
 *
 * To add a country (e.g. the US), confirm with Stripe that a UK platform can
 * create an owner-controlled account there with card_payments, then add it
 * here: everything else (the payment choice, the Payouts tab, the Connect
 * route) follows this list.
 */
export const STRIPE_CONNECT_COUNTRY_CODES: readonly string[] = ["GB", "GI", ...EU_MEMBER_CODES, ...EEA_EXTRA_CODES];
const STRIPE_CONNECT = new Set(STRIPE_CONNECT_COUNTRY_CODES);

/**
 * Countries whose businesses price in EUR. The European countries that always
 * did (they keep it), plus the other places that use the euro.
 */
const EUR_COUNTRIES = new Set<string>([
  ...EU_MARKET_COUNTRY_CODES,
  "IS", // offered until 30 Nov 2026 at EUR; old rows keep it
  "AD", "MC", "SM", "VA", "ME", "XK", // euro users outside the EU
  "AX", "GF", "GP", "MQ", "RE", "YT", "BL", "MF", "PM", // EU regions / French overseas
]);

const currencyOfCode = (code: string): SupportedCurrency => (code === "TR" ? "TRY" : EUR_COUNTRIES.has(code) ? "EUR" : "GBP");
const marketOfCurrency = (currency: SupportedCurrency): MarketId => (currency === "EUR" ? "EU" : currency === "TRY" ? "TR" : "GB");

/**
 * A country a business (or customer) may register in: every country in the
 * world (src/lib/worldCountries.ts), with what follows from it.
 */
export interface BusinessCountry {
  /** ISO 3166-1 alpha-2. */
  code: string;
  /** Internal currency group - see the note at the top. */
  market: MarketId;
  /** Currency of the business's prices and CUSTOMER payments. */
  currency: SupportedCurrency;
  /** Stripe Connect (card payments + payouts) is available here. */
  stripeConnect: boolean;
  name: { en: string; tr: string };
}

export const BUSINESS_COUNTRIES: readonly BusinessCountry[] = WORLD_COUNTRIES.map((c) => {
  const currency = currencyOfCode(c.code);
  return { code: c.code, market: marketOfCurrency(currency), currency, stripeConnect: STRIPE_CONNECT.has(c.code), name: c.name };
});

const BY_CODE = new Map<string, BusinessCountry>(BUSINESS_COUNTRIES.map((c) => [c.code, c]));

const codeOf = (value: unknown): string => (typeof value === "string" ? value.trim().toUpperCase() : "");

/** The country (case-insensitive), or null for anything that is not a real country code. */
export function businessCountry(value: unknown): BusinessCountry | null {
  return BY_CODE.get(codeOf(value)) ?? null;
}

/** Kept for callers that read stored rows: every real country is known. */
export function knownBusinessCountry(value: unknown): BusinessCountry | null {
  return businessCountry(value);
}

/** Name of a country in the UI language; the code when unknown. */
export function businessCountryName(code: unknown, locale: string): string {
  return worldCountry(code) ? worldCountryName(code, locale) : codeOf(code);
}

/** Every country a business may sign up in - every country in the world. */
export const BUSINESS_COUNTRY_CODES: readonly string[] = BUSINESS_COUNTRIES.map((c) => c.code);

/** Can a business here onboard to Stripe Connect? (STRIPE_CONNECT_COUNTRY_CODES) */
export function isStripeConnectCountry(value: unknown): boolean {
  return STRIPE_CONNECT.has(codeOf(value));
}

/**
 * The server-side gate for a business country a request SUBMITS.
 *   "ok"          a real country code
 *   "absent"      nothing submitted
 *   "unsupported" anything else (junk, "XX", a made-up code) - refuse it
 * `stored` is accepted for call-site compatibility; every real code is ok.
 */
export function checkSubmittedBusinessCountry(submitted: unknown, stored?: unknown): "ok" | "absent" | "unsupported" {
  void stored;
  const code = codeOf(submitted);
  if (!code) return "absent";
  return BY_CODE.has(code) ? "ok" : "unsupported";
}

/** Stable error code for "that is not a country code" (every route uses it). */
export const COUNTRY_NOT_SUPPORTED = "country_not_supported" as const;

export interface MarketDefinition {
  id: MarketId;
  /** Currency the business's prices and customer bookings are in. */
  bookingCurrency: SupportedCurrency;
}

export const MARKETS: Record<MarketId, MarketDefinition> = {
  GB: { id: "GB", bookingCurrency: "GBP" },
  EU: { id: "EU", bookingCurrency: "EUR" },
  TR: { id: "TR", bookingCurrency: "TRY" },
};

/** A real country code (any country in the world). */
export function isSupportedCountry(value: unknown): boolean {
  return businessCountry(value) !== null;
}

/**
 * Clamps any stored or submitted country to a real code. Unknown, empty or
 * malformed values become GB - the historical default, and the one every
 * existing row without a country already behaves as.
 */
export function normalizeCountry(value: unknown): string {
  return businessCountry(value)?.code ?? "GB";
}

/** The European VAT/registration rules apply (EU 27, NO, LI, CH, and IS on old rows). */
export function isEuMarketCountry(value: unknown): boolean {
  const code = codeOf(value);
  return code === "IS" || EU_MARKET_COUNTRY_CODES.includes(code);
}

/**
 * Must a business with premises here give a postcode? Only where postcodes
 * are universal and their format is known: the UK, Gibraltar and the European
 * countries. Optional everywhere else (Turkey, and the many countries where
 * addresses have no postcode).
 */
export function postcodeRequiredIn(country: unknown): boolean {
  const code = codeOf(country);
  return code === "GB" || code === "GI" || isEuMarketCountry(code);
}

export function marketForCountry(country: unknown): MarketId {
  return businessCountry(normalizeCountry(country))?.market ?? "GB";
}

export function marketOf(country: unknown): MarketDefinition {
  return MARKETS[marketForCountry(country)];
}

/** The currency a business in this country prices services and takes bookings in. */
export function currencyForCountry(country: unknown): SupportedCurrency {
  return marketOf(country).bookingCurrency;
}

/**
 * Can a business here offer card payments online (its own Stripe account)?
 * Only in a Stripe Connect country. A missing country is GB, as everywhere.
 */
export function takesOnlinePayments(country: unknown): boolean {
  return isStripeConnectCountry(normalizeCountry(country));
}

/** Anything unrecognised is GBP - the historical default for every stored row. */
export function normalizeCurrency(value: unknown): SupportedCurrency {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (code === "EUR") return "EUR";
  if (code === "TRY") return "TRY";
  return "GBP";
}

export type CurrencySymbol = "£" | "€" | "₺";

export function currencySymbol(currency: unknown): CurrencySymbol {
  const code = normalizeCurrency(currency);
  if (code === "EUR") return "€";
  if (code === "TRY") return "₺";
  return "£";
}

/** Stripe wants lower-case ISO codes. */
export function stripeCurrency(currency: unknown): "gbp" | "eur" | "try" {
  return normalizeCurrency(currency).toLowerCase() as "gbp" | "eur" | "try";
}

/**
 * Money in the given currency.
 *
 * GBP and EUR are formatted with en-GB grouping in both UI languages ("£1,250",
 * "€1,250") - the same house rule as formatMoneyGbp: Turkish grouping swaps the
 * comma and full stop and makes a price read a thousand times off. Lira keeps
 * tr-TR formatting, as every TRY surface already did.
 */
export function formatMoney(
  minor: number,
  currency: unknown,
  options?: { alwaysPence?: boolean }
): string {
  const code = normalizeCurrency(currency);
  const pence = Math.round(Number.isFinite(minor) ? minor : 0);
  // Never round a price to whole units: £20.50 must not read £21 (r54 E1).
  // A whole amount still reads "£20".
  const showPence = options?.alwaysPence || pence % 100 !== 0;
  return new Intl.NumberFormat(code === "TRY" ? "tr-TR" : "en-GB", {
    style: "currency",
    currency: code,
    minimumFractionDigits: showPence ? 2 : 0,
    maximumFractionDigits: showPence ? 2 : 0,
  }).format(pence / 100);
}

/**
 * IANA zone stored on the matching profile. Display metadata only. For a
 * country with several zones it is the capital's / most populous one.
 */
const COUNTRY_TIMEZONES: Record<string, string> = {
  GB: "Europe/London", GI: "Europe/Gibraltar", TR: "Europe/Istanbul",
  AT: "Europe/Vienna", BE: "Europe/Brussels", BG: "Europe/Sofia", HR: "Europe/Zagreb",
  CY: "Asia/Nicosia", CZ: "Europe/Prague", DK: "Europe/Copenhagen", EE: "Europe/Tallinn",
  FI: "Europe/Helsinki", FR: "Europe/Paris", DE: "Europe/Berlin", GR: "Europe/Athens",
  HU: "Europe/Budapest", IE: "Europe/Dublin", IT: "Europe/Rome", LV: "Europe/Riga",
  LT: "Europe/Vilnius", LU: "Europe/Luxembourg", MT: "Europe/Malta", NL: "Europe/Amsterdam",
  PL: "Europe/Warsaw", PT: "Europe/Lisbon", RO: "Europe/Bucharest", SK: "Europe/Bratislava",
  SI: "Europe/Ljubljana", ES: "Europe/Madrid", SE: "Europe/Stockholm", IS: "Atlantic/Reykjavik",
  LI: "Europe/Vaduz", NO: "Europe/Oslo", CH: "Europe/Zurich",
  GG: "Europe/Guernsey", JE: "Europe/Jersey", IM: "Europe/Isle_of_Man",
  AD: "Europe/Andorra", MC: "Europe/Monaco", SM: "Europe/San_Marino", VA: "Europe/Vatican",
  AL: "Europe/Tirane", BA: "Europe/Sarajevo", ME: "Europe/Podgorica", MK: "Europe/Skopje",
  RS: "Europe/Belgrade", XK: "Europe/Belgrade", MD: "Europe/Chisinau", UA: "Europe/Kyiv",
  BY: "Europe/Minsk", RU: "Europe/Moscow", GE: "Asia/Tbilisi", AM: "Asia/Yerevan",
  AZ: "Asia/Baku", KZ: "Asia/Almaty", UZ: "Asia/Tashkent", TM: "Asia/Ashgabat",
  KG: "Asia/Bishkek", TJ: "Asia/Dushanbe", AE: "Asia/Dubai", SA: "Asia/Riyadh",
  QA: "Asia/Qatar", KW: "Asia/Kuwait", BH: "Asia/Bahrain", OM: "Asia/Muscat",
  IL: "Asia/Jerusalem", PS: "Asia/Hebron", JO: "Asia/Amman", LB: "Asia/Beirut",
  SY: "Asia/Damascus", IQ: "Asia/Baghdad", IR: "Asia/Tehran", EG: "Africa/Cairo",
  MA: "Africa/Casablanca", DZ: "Africa/Algiers", TN: "Africa/Tunis", LY: "Africa/Tripoli",
  NG: "Africa/Lagos", GH: "Africa/Accra", KE: "Africa/Nairobi", ZA: "Africa/Johannesburg",
  IN: "Asia/Kolkata", PK: "Asia/Karachi", BD: "Asia/Dhaka", CN: "Asia/Shanghai",
  HK: "Asia/Hong_Kong", JP: "Asia/Tokyo", KR: "Asia/Seoul", SG: "Asia/Singapore",
  MY: "Asia/Kuala_Lumpur", TH: "Asia/Bangkok", ID: "Asia/Jakarta", PH: "Asia/Manila",
  VN: "Asia/Ho_Chi_Minh", AU: "Australia/Sydney", NZ: "Pacific/Auckland",
  US: "America/New_York", CA: "America/Toronto", MX: "America/Mexico_City",
  BR: "America/Sao_Paulo", AR: "America/Argentina/Buenos_Aires", CL: "America/Santiago",
  CO: "America/Bogota", PE: "America/Lima",
};

export function timezoneForCountry(country: unknown): string {
  return COUNTRY_TIMEZONES[normalizeCountry(country)] ?? "Europe/London";
}

/**
 * Best guess of where a visitor is from their device's time zone (the
 * browser's Intl zone), or null for a zone not in the table. Used only as a
 * starting value the person can change - never from the site language
 * (r54 E5: a Turkish speaker in London is in GB).
 */
export function countryForTimeZone(zone: unknown): string | null {
  const value = typeof zone === "string" ? zone.trim() : "";
  if (!value) return null;
  for (const [country, tz] of Object.entries(COUNTRY_TIMEZONES)) {
    if (tz === value) return country;
  }
  // Common aliases the table does not list.
  if (value === "Europe/Belfast") return "GB";
  if (value === "Asia/Istanbul") return "TR";
  if (value === "Europe/Kiev") return "UA";
  return null;
}
