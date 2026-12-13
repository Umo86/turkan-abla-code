import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// r47 release check (5 Dec 2026): defects found when r44 (avatars), r45
// (worldwide sign-up) and r46 (photos) were checked together.

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

const { getMissingPersonalFields } = await import("../src/lib/profileCompletion.ts");
const { normalizePhone } = await import("../src/lib/crm/core.ts");
const { cleanPhone } = await import("../src/lib/businessFields.ts");
const { paymentMethodsMessages } = await import("../src/lib/i18n/messages/paymentMethods.ts");
const { peopleMessages } = await import("../src/lib/i18n/messages/people.ts");

test("the profile banner does not ask for a postcode where postcodes are optional", () => {
  const business = (country, postcode = "") => ({
    role: "business", displayName: "A B", businessAddress: "1 Street",
    matchingProfile: { country, city: "Somewhere", postcode },
  });
  // No postcodes (or optional ones): never nagged.
  for (const country of ["AE", "US", "TR", "HK"]) assert.ok(!getMissingPersonalFields(business(country)).includes("postcode"), country);
  // Universal postcodes: still asked for.
  for (const country of ["GB", "DE", "GI"]) assert.ok(getMissingPersonalFields(business(country)).includes("postcode"), country);
  // No country on record at all: unchanged (asked).
  assert.ok(getMissingPersonalFields({ role: "customer", name: "A" }).includes("postcode"));
});

test("a North American number typed nationally is accepted for a +1 country", () => {
  assert.equal(normalizePhone("(212) 555-0123", "US"), "+12125550123");
  assert.equal(normalizePhone("416 555 0199", "CA"), "+14165550199");
  assert.deepEqual(cleanPhone("(212) 555-0123", "US"), { ok: true, value: "+12125550123" });
  // Nothing else changes: a UK national number still needs its trunk 0 rule,
  // and ten bare digits are not read as +1 for a non-+1 country.
  assert.equal(normalizePhone("07911 123456", "GB"), "+447911123456");
  assert.equal(normalizePhone("2125550123", "GB"), "");
});

test("the payments help box does not promise Stripe where there is none", () => {
  for (const locale of ["en", "tr"]) {
    const messages = paymentMethodsMessages[locale];
    assert.ok(messages["pm.help.bodyNoCard"], locale);
    assert.doesNotMatch(messages["pm.help.bodyNoCard"], /Stripe/);
  }
  assert.match(read("src/components/business-onboarding/BusinessStartWizard.tsx"), /<PaymentsHelp cardAvailable=\{cardAvailableInCountry\(businessCountry\)\} \/>/);
  assert.match(read("src/components/PayoutsPieces.tsx"), /<PaymentsHelp cardAvailable=\{false\} \/>/);
});

test("the customer postcode field has no UK placeholder or Dutch example outside their countries", () => {
  const picker = read("src/components/LocationPicker.tsx");
  assert.doesNotMatch(picker, /1012 AB/);
  assert.doesNotMatch(picker, /country === "TR" \? t\("location\.postcodePlaceholderTr"\) : t\("location\.postcodePlaceholderGb"\)/);
  for (const locale of ["en", "tr"]) assert.match(peopleMessages[locale]["location.postcodePlaceholderOther"], /\{example\}/);
});
