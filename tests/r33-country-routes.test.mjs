import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// r33/r45: every route that takes a business country checks it with the
// one gate in src/lib/markets.ts. Since 5 Dec 2026 any real country passes.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const markets = await import("../src/lib/markets.ts");

test("every route that takes a business country refuses one outside the list", () => {
  const gate = /checkSubmittedBusinessCountry\([^)]*\) === "unsupported"[\s\S]{0,200}t\("account\.countryNotSupported"\), code: COUNTRY_NOT_SUPPORTED \}, \{ status: 400 \}/;
  for (const file of [
    "src/app/api/account/bootstrap/route.ts",
    "src/app/api/account/profile/route.ts",
    "src/app/api/account/business-profile/route.ts",
  ]) assert.match(read(file), gate, file);
  // Onboarding (business branch): absent -> field "required", unsupported -> refused by name.
  const onboarding = read("src/lib/businessOnboardingServer.ts");
  assert.match(onboarding, /countryCheck === "unsupported"[\s\S]{0,200}t\("account\.countryNotSupported"\), code: COUNTRY_NOT_SUPPORTED/);
  assert.doesNotMatch(onboarding, /isSupportedCountry\(data\.country\)/);
  // Stripe Connect: the country Stripe gets is checked against the list first.
  const connect = read("src/app/api/stripe/create-connect-account/route.ts");
  assert.match(connect, /if \(!isStripeConnectCountry\(connectCountry\)\)[\s\S]{0,200}stripe\.countryNoPayouts/);
  assert.match(connect, /country: connectCountry,/);
  assert.ok(connect.indexOf("isStripeConnectCountry(connectCountry)") < connect.indexOf("stripe.accounts.create"));
});

test("both messages exist in English and Turkish", async () => {
  const { apiMessages } = await import("../src/lib/i18n/messages/api.ts");
  for (const key of ["account.countryNotSupported", "stripe.countryNoPayouts"]) {
    assert.ok(apiMessages.en[key], key);
    assert.ok(apiMessages.tr[key] && apiMessages.tr[key] !== apiMessages.en[key], key);
  }
  assert.equal(apiMessages.en["stripe.turkeyNoPayouts"], undefined, "one general rule, no Turkey-only message");
  const { payoutsMessages } = await import("../src/lib/i18n/messages/payouts.ts");
  for (const key of ["payoutsTab.noCard.title", "payoutsTab.noCard.body"]) assert.ok(payoutsMessages.en[key] && payoutsMessages.tr[key], key);
});

test("cash-only businesses see one general note; nothing is Turkey-specific", () => {
  const tab = read("src/components/PayoutsTab.tsx");
  assert.match(tab, /if \(!online\) return <CountryPaymentsNotice t=\{t\} \/>;/);
  assert.doesNotMatch(read("src/components/PayoutsNudge.tsx"), /isLegacyBusinessCountry/);
  for (const file of ["src/app/api/stripe/create-connect-account/route.ts", "src/app/api/stripe/express-dashboard-link/route.ts"]) {
    assert.doesNotMatch(read(file), /turkeyNoPayouts|=== "TR"/, file);
  }
});

test("admin country change: any real country, names shown", () => {
  const route = read("src/app/api/admin/business-review/route.ts");
  assert.match(route, /checkSubmittedBusinessCountry\(wanted, current\) !== "ok"/);
  assert.match(read("src/app/gs/components/BusinessesTab.tsx"), /BUSINESS_COUNTRY_CODES\.map\(\(code\) => <option key=\{code\} value=\{code\}>\{code\} - \{businessCountryName\(code, "en"\)\}/);
  const { checkSubmittedBusinessCountry } = markets;
  assert.equal(checkSubmittedBusinessCountry("IS", "DE"), "ok");
  assert.equal(checkSubmittedBusinessCountry("XX", "DE"), "unsupported");
});
