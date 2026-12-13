import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// r33 limited business sign-up to the Stripe Connect countries plus Türkiye.
// r45 (5 Dec 2026): anyone in any country may sign up. The Stripe Connect
// list survives only as the rule for card payments (STRIPE_CONNECT_COUNTRY_CODES).

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const markets = await import("../src/lib/markets.ts");
const {
  BUSINESS_COUNTRIES, BUSINESS_COUNTRY_CODES, EU_MARKET_COUNTRY_CODES, STRIPE_CONNECT_COUNTRY_CODES,
  businessCountryName, checkSubmittedBusinessCountry, currencyForCountry,
  isStripeConnectCountry, isSupportedCountry, marketForCountry, normalizeCountry,
  takesOnlinePayments, timezoneForCountry, COUNTRY_NOT_SUPPORTED,
} = markets;
const { SUPPORTED_COUNTRIES } = await import("../src/lib/countries.ts");
const { decideCountry, storedBusinessCountry } = await import("../src/lib/countryLock.ts");
const { pricingModelForCountry } = await import("../src/lib/pricingModel.ts");
const { isAllowedSmsDestination } = await import("../src/lib/smsDestinations.ts");
const { callingCodeForCountry } = await import("../src/lib/businessFields.ts");

const EU27 = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];

test("one list: every country in the world; card payments only in the Stripe Connect list", () => {
  const codes = BUSINESS_COUNTRIES.map((c) => c.code);
  assert.equal(new Set(codes).size, codes.length, "no duplicates");
  for (const code of ["GB", "GI", "TR", "DE", "US", "CA", "AU", "AE", "AZ", "KZ", "IS", "XK"]) assert.equal(isSupportedCountry(code), true, code);
  assert.deepEqual([...BUSINESS_COUNTRY_CODES], codes, "derived from the table");
  assert.deepEqual([...STRIPE_CONNECT_COUNTRY_CODES].sort(), ["GB", "GI", ...EU27, "NO", "LI", "CH"].sort());
  assert.deepEqual([...EU_MARKET_COUNTRY_CODES].sort(), [...EU27, "NO", "LI", "CH"].sort());
  assert.deepEqual(SUPPORTED_COUNTRIES.map((c) => c.code).sort(), [...codes].sort(), "pickers read the same table");
  assert.match(read("src/lib/markets.ts"), /stripe\.com\/global/);
});

test("each country has its currency group, Stripe flag and EN/TR names; no existing currency changed", () => {
  for (const c of BUSINESS_COUNTRIES) {
    assert.equal(c.currency, { GB: "GBP", EU: "EUR", TR: "TRY" }[c.market], c.code);
    assert.equal(c.currency, currencyForCountry(c.code), c.code);
    assert.equal(marketForCountry(c.code), c.market, c.code);
    assert.ok(c.name.en && c.name.tr, c.code);
    assert.equal(c.stripeConnect, STRIPE_CONNECT_COUNTRY_CODES.includes(c.code), c.code);
  }
  // Every country offered before 5 Dec 2026 keeps its currency.
  for (const code of ["GB", "GI"]) assert.equal(currencyForCountry(code), "GBP", code);
  for (const code of [...EU27, "NO", "LI", "CH", "IS"]) assert.equal(currencyForCountry(code), "EUR", code);
  assert.equal(currencyForCountry("TR"), "TRY");
  const tr = (code) => businessCountryName(code, "tr");
  assert.equal(tr("GB"), "Birleşik Krallık");
  assert.equal(tr("DE"), "Almanya");
  assert.equal(tr("TR"), "Türkiye");
  assert.equal(tr("GI"), "Cebelitarık");
  assert.equal(tr("NL"), "Hollanda");
  assert.equal(businessCountryName("GB", "en"), "United Kingdom");
});

test("Gibraltar: GBP, the same plans, Stripe Connect, +350", () => {
  assert.equal(currencyForCountry("GI"), "GBP");
  assert.equal(takesOnlinePayments("GI"), true);
  assert.deepEqual(pricingModelForCountry("GI").planIds, ["free", "small", "big"]);
  assert.equal(timezoneForCountry("GI"), "Europe/Gibraltar");
  assert.equal(callingCodeForCountry("GI"), "+350");
  assert.equal(isAllowedSmsDestination("+35057123456"), true);
});

test("Türkiye and Iceland: real countries, cash only (not Stripe Connect countries)", () => {
  for (const code of ["TR", "IS"]) {
    assert.equal(isStripeConnectCountry(code), false, code);
    assert.equal(takesOnlinePayments(code), false, code);
    assert.equal(pricingModelForCountry(code).onlinePayments, false, code);
  }
  assert.equal(normalizeCountry("is"), "IS");
  assert.equal(currencyForCountry("IS"), "EUR", "an old IS row keeps its currency");
  assert.deepEqual(decideCountry("IS", "IS"), { country: "IS", refused: false });
  assert.deepEqual(decideCountry("IS", "DE"), { country: "IS", refused: true }, "still locked for the owner");
  assert.equal(storedBusinessCountry({ matching_profile: { country: "IS" } }), "IS");
  assert.equal(isAllowedSmsDestination("+3546123456"), true);
});

test("the server gate: any real country ok, absent absent, junk refused", () => {
  assert.equal(checkSubmittedBusinessCountry("de"), "ok");
  assert.equal(checkSubmittedBusinessCountry("US"), "ok");
  assert.equal(checkSubmittedBusinessCountry("IS"), "ok");
  assert.equal(checkSubmittedBusinessCountry(""), "absent");
  assert.equal(checkSubmittedBusinessCountry(undefined), "absent");
  assert.equal(checkSubmittedBusinessCountry("XX"), "unsupported");
  assert.equal(checkSubmittedBusinessCountry("EU"), "unsupported");
  assert.equal(COUNTRY_NOT_SUPPORTED, "country_not_supported");
});

test("customer onboarding notice names no country list", async () => {
  const { customerMessages } = await import("../src/lib/i18n/messages/customer.ts");
  for (const locale of ["en", "tr"]) {
    const notice = customerMessages[locale]["onboarding.countriesNotice"];
    assert.doesNotMatch(notice, /Iceland|İzlanda|Gibraltar|Cebelitarık|Norway|Norveç/);
  }
});
