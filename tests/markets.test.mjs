import test from "node:test";
import assert from "node:assert/strict";

const {
  BUSINESS_BILLING_CURRENCY,
  BUSINESS_COUNTRY_CODES,
  EU_MARKET_COUNTRY_CODES,
  MARKETS,
  currencyForCountry,
  currencySymbol,
  formatMoney,
  isSupportedCountry,
  marketForCountry,
  normalizeCountry,
  normalizeCurrency,
  stripeCurrency,
  takesOnlinePayments,
  timezoneForCountry,
} = await import("../src/lib/markets.ts");
const { PLANS, priceMinorFor } = await import("../src/lib/plans.ts");
const { ledgerFor } = await import("../src/lib/onlineCharge.ts");
const { SUPPORTED_COUNTRIES } = await import("../src/lib/countries.ts");
const { listCities, isPlausiblePostcode } = await import("../src/lib/locations.ts");

// Owner decisions, pinned (5 Dec 2026: anyone in any country may sign up;
// GB/EU/TR below are now the internal currency groups):
//   GB  prices in GBP; card online via the business's own Stripe account
//   EU  EU 27 + LI/NO + CH: prices in EUR; card online via its own Stripe
//       (Iceland removed 30 Nov 2026: Stripe does not support it; a stored IS
//       row keeps the EU market as a legacy country, without online payments)
//   TR  prices in TRY; no Stripe accounts for Turkish businesses: pay at the salon
//   5 Dec 2026: the SAME Bronze/Silver/Gold plans in every market, billed in
//   GBP, and no commission anywhere.

test("market resolution: GB, TR and every EU/EEA country", () => {
  assert.equal(marketForCountry("GB"), "GB");
  assert.equal(marketForCountry("TR"), "TR");
  for (const code of ["DE", "FR", "NL", "BE", "AT", "IE", "ES", "IT", "PL", "SE", "CY", "MT"]) {
    assert.equal(marketForCountry(code), "EU", `${code} is in the EU market`);
  }
  for (const code of ["NO", "IS", "LI", "CH"]) {
    assert.equal(marketForCountry(code), "EU", `${code} (EEA/CH) is served as the EU market`);
  }
  assert.equal(EU_MARKET_COUNTRY_CODES.length, 30, "27 EU members + LI, NO, CH (Iceland is not a Stripe country)");
  assert.equal(EU_MARKET_COUNTRY_CODES.includes("IS"), false);
});

test("market resolution is case-insensitive and fails safe to GB", () => {
  assert.equal(marketForCountry("de"), "EU");
  assert.equal(marketForCountry(" tr "), "TR");
  for (const junk of [undefined, null, "", "XX", "ZZ", 42, {}]) {
    assert.equal(marketForCountry(junk), "GB", `${String(junk)} -> GB`);
    assert.equal(normalizeCountry(junk), "GB");
  }
  assert.equal(normalizeCountry("fr"), "FR");
  // 5 Dec 2026: every country is supported; the US prices in GBP (the default).
  assert.equal(isSupportedCountry("US"), true);
  assert.equal(marketForCountry("US"), "GB");
  assert.equal(normalizeCountry("us"), "US");
  assert.equal(isSupportedCountry("CH"), true);
});

test("currency per market", () => {
  assert.equal(currencyForCountry("GB"), "GBP");
  assert.equal(currencyForCountry("DE"), "EUR");
  assert.equal(currencyForCountry("CH"), "EUR", "the owner chose EUR for the whole European market");
  assert.equal(currencyForCountry("TR"), "TRY", "TR services are listed in lira, paid at the salon");
  assert.equal(currencyForCountry(undefined), "GBP");

  assert.equal(stripeCurrency("EUR"), "eur");
  assert.equal(normalizeCurrency("eur"), "EUR");
  assert.equal(normalizeCurrency("TRY"), "TRY");
  assert.equal(normalizeCurrency("USD"), "GBP", "unknown currencies are GBP, the historical default");
  assert.equal(currencySymbol("EUR"), "€");
  assert.equal(currencySymbol("TRY"), "₺");
  assert.equal(currencySymbol("GBP"), "£");
});

test("money is formatted in the booking's currency", () => {
  assert.equal(formatMoney(2400, "EUR"), "€24");
  assert.equal(formatMoney(1250, "EUR"), "€12.50");
  assert.equal(formatMoney(125000, "EUR"), "€1,250", "en-GB grouping, never 1.250");
  assert.equal(formatMoney(2000, "GBP"), "£20");
  assert.equal(formatMoney(500, "GBP", { alwaysPence: true }), "£5.00");
  assert.match(formatMoney(150000, "TRY"), /₺/);
});

test("every platform fee is billed in GBP, in every market", () => {
  assert.equal(BUSINESS_BILLING_CURRENCY, "GBP");
  // Plans are GBP-only: there is deliberately no EUR price to pick.
  for (const plan of Object.values(PLANS)) {
    assert.equal("prices" in plan, false, `${plan.id} carries a single GBP price`);
  }
  assert.equal(priceMinorFor("small", "monthly"), 2000);
  assert.equal(priceMinorFor("small", "annual"), 20000);
  assert.equal(priceMinorFor("big", "monthly"), 3500);
  assert.equal(priceMinorFor("big", "annual"), 30000);
});

test("EU businesses take card payments in euros, and keep all of it", () => {
  assert.equal(takesOnlinePayments("DE"), true);
  assert.equal(MARKETS.EU.bookingCurrency, "EUR");
  // No commission: a €80 booking goes to the business in full, like £80.
  for (const plan of ["free", "small", "big"]) {
    for (const tier of ["new", "repeat"]) {
      const ledger = ledgerFor(8000, tier, "marketplace", plan);
      assert.equal(ledger.commissionMinor, 0);
      assert.equal(ledger.vendorNetMinor, 8000);
    }
  }
});

test("Turkey: no market-specific price, no Stripe, no commission", () => {
  for (const market of Object.values(MARKETS)) {
    assert.deepEqual(Object.keys(market).sort(), ["bookingCurrency", "id"], `${market.id} carries no price or commission flag`);
  }
  assert.equal(takesOnlinePayments("TR"), false);
  assert.equal(takesOnlinePayments("GB"), true);
  assert.equal(takesOnlinePayments("DE"), true);
});

test("pickers offer exactly the countries the server accepts - every country", () => {
  const codes = SUPPORTED_COUNTRIES.map((c) => c.code).sort();
  assert.deepEqual(codes, [...BUSINESS_COUNTRY_CODES].sort());
  assert.equal(codes.length, 250, "249 ISO 3166-1 codes + XK");
});

test("EU cities are suggestions only, and never fall back to UK cities", () => {
  assert.ok(listCities("DE").includes("Berlin"));
  assert.ok(listCities("NL").includes("Amsterdam"));
  assert.ok(listCities("FR").includes("Paris"));
  assert.ok(listCities("BE").includes("Brussels"));
  assert.ok(listCities("AT").includes("Vienna"));
  assert.deepEqual([...listCities("LU")], [], "no curated list -> free text, not London");
  assert.ok(listCities("GB").includes("London"));
  assert.equal(isPlausiblePostcode("DE", "10115"), true);
  assert.equal(isPlausiblePostcode("NL", "1012 AB"), true);
});

test("timezones follow the country", () => {
  assert.equal(timezoneForCountry("DE"), "Europe/Berlin");
  assert.equal(timezoneForCountry("TR"), "Europe/Istanbul");
  assert.equal(timezoneForCountry("nonsense"), "Europe/London");
});
