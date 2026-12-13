// r26 fix 1: customer postcodes are checked (browser AND server) and stored
// in their normal form; the public business address shows the normal form.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { checkCustomerPostcode, isCustomerPostcode, normaliseCustomerPostcode, normalisePostcodesInText } from "../src/lib/postcode.ts";
import { invalidSentPostcode, mergeRecommendationPreferences } from "../src/lib/recommendationPreferences.ts";
import { peopleMessages } from "../src/lib/i18n/messages/people.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("customer postcode: junk refused, area or full postcode accepted, blank allowed", () => {
  assert.equal(isCustomerPostcode("GB", "ZZZZ99999"), false);
  assert.deepEqual(checkCustomerPostcode("GB", "ZZZZ99999"), { ok: false });
  assert.deepEqual(checkCustomerPostcode("GB", "e8 3dl"), { ok: true, value: "E8 3DL" });
  assert.deepEqual(checkCustomerPostcode("GB", "sw1a1aa"), { ok: true, value: "SW1A 1AA" });
  assert.deepEqual(checkCustomerPostcode("GB", " n1 "), { ok: true, value: "N1" });
  assert.deepEqual(checkCustomerPostcode("GB", ""), { ok: true, value: "" });
  assert.deepEqual(checkCustomerPostcode("TR", "34349"), { ok: true, value: "34349" });
  assert.deepEqual(checkCustomerPostcode("TR", "E8 3DL"), { ok: false });
  assert.deepEqual(checkCustomerPostcode("NL", "1012 ab"), { ok: true, value: "1012 AB" });
  assert.equal(normaliseCustomerPostcode("DE", "ABC"), "");
});

test("merge stores the normal form and drops stored junk", () => {
  const merged = mergeRecommendationPreferences({ country: "GB", postcodes: ["ZZZZ99999"] }, { country: "GB", postcode: "e8 3dl", postcodes: ["e8 3dl", "n1", "E8 3DL"] });
  assert.equal(merged.postcode, "E8 3DL");
  assert.deepEqual(merged.postcodes, ["E8 3DL", "N1"]);
  const healed = mergeRecommendationPreferences({ country: "GB", postcode: "ZZZZ99999", postcodes: ["ZZZZ99999", "N1"] }, {});
  assert.equal(healed.postcode, "");
  assert.deepEqual(healed.postcodes, ["N1"]);
});

test("a SENT bad postcode is refused; blank and already-stored values are not", () => {
  assert.equal(invalidSentPostcode({}, { country: "GB", postcode: "ZZZZ99999", postcodes: ["ZZZZ99999"] }), true);
  assert.equal(invalidSentPostcode({}, { country: "GB", postcodes: ["N1", "zzzz99999"] }), true);
  assert.equal(invalidSentPostcode({}, { country: "GB", postcode: "", postcodes: [] }), false);
  assert.equal(invalidSentPostcode({}, { country: "GB", postcode: "e8 3dl", postcodes: ["e8 3dl"] }), false);
  // Country comes from the stored row when the save does not send one.
  assert.equal(invalidSentPostcode({ country: "TR" }, { postcodes: ["N1"] }), true);
  // Saved before this check existed: not a new mistake, the merge drops it.
  assert.equal(invalidSentPostcode({ country: "GB", postcodes: ["ZZZZ99999"] }, { country: "GB", postcodes: ["ZZZZ99999"] }), false);
});

test("the routes and the forms use the shared rule", () => {
  const onboarding = read("src/app/api/account/onboarding/route.ts");
  assert.match(onboarding, /invalidSentPostcode\(storedPreferences, preferences\)/);
  assert.match(onboarding, /account\.invalidPostcode/);
  const profile = read("src/app/api/account/profile/route.ts");
  assert.match(profile, /invalidSentPostcode\(/);
  assert.match(profile, /checkCustomerPostcode\(/);
  const picker = read("src/components/LocationPicker.tsx");
  assert.match(picker, /normaliseCustomerPostcode\(country, raw\)/);
  assert.match(picker, /<FieldError id=\{`\$\{idPrefix\}-postcode-error`\}/);
  assert.match(read("src/components/ProfilePage.tsx"), /checkCustomerPostcode\(country, postcode\)/);
  assert.match(read("src/lib/commerceServer.ts"), /isPostcodeFor\(country, address\.postcode\)/);
});

test("public business address shows postcodes in their normal form", () => {
  assert.equal(normalisePostcodesInText("12 Mare St, e8 3dl"), "12 Mare St, E8 3DL");
  assert.equal(normalisePostcodesInText("Flat 2a, sw1a1aa London"), "Flat 2a, SW1A 1AA London");
  assert.equal(normalisePostcodesInText("Unit e8, Hackney"), "Unit e8, Hackney");
  assert.equal(normalisePostcodesInText(undefined), "");
  assert.match(read("src/app/api/businesses/route.ts"), /normalisePostcodesInText\(String\(extra\.businessAddress/);
  assert.match(read("src/app/business/[id]/BusinessProfileClient.tsx"), /normalisePostcodesInText\(publicProfile\.address\)/);
});

test("new postcode keys exist in both languages", () => {
  assert.ok(apiMessages.en["account.invalidPostcode"] && apiMessages.tr["account.invalidPostcode"]);
  for (const key of ["location.postcodeInvalidGb", "location.postcodeInvalidTr", "location.postcodeInvalidOther"]) {
    assert.ok(peopleMessages.en[key] && peopleMessages.tr[key], key);
  }
});

// Final check r28: an address that merely contains postcode-shaped text is
// not rewritten ("W1 3rd floor" was stored as "W1 3RD floor").
test("address text: floor ordinals after an outward code are left as typed", () => {
  assert.equal(normalisePostcodesInText("Suite W1 3rd floor"), "Suite W1 3rd floor");
  assert.equal(normalisePostcodesInText("Unit 5, Block E1 1st Floor, e8 3dl"), "Unit 5, Block E1 1st Floor, E8 3DL");
  assert.equal(normalisePostcodesInText("Office A1 2nd, London"), "Office A1 2nd, London");
  assert.equal(normalisePostcodesInText("n1 9gu, 4th floor"), "N1 9GU, 4th floor");
  assert.equal(normalisePostcodesInText("PO Box 12, B1 2AB"), "PO Box 12, B1 2AB");
});

test("customer postcodes: a spread of valid UK, Turkish and European ones is accepted", () => {
  const cases = [
    ["GB", "SW1A 1AA", "SW1A 1AA"], ["GB", "N1", "N1"], ["GB", "EC1A1BB", "EC1A 1BB"], ["GB", "BT1 1AA", "BT1 1AA"],
    ["GB", "GY1 1AA", "GY1 1AA"], ["GB", "sw1a 1aa", "SW1A 1AA"], ["TR", "34710", "34710"], ["FR", "75008", "75008"],
    ["DE", "10115", "10115"], ["NL", "1011 AB", "1011 AB"], ["IE", "D02 X285", "D02 X285"],
  ];
  for (const [country, typed, stored] of cases) assert.deepEqual(checkCustomerPostcode(country, typed), { ok: true, value: stored }, `${country} ${typed}`);
  assert.deepEqual(checkCustomerPostcode("GB", ""), { ok: true, value: "" }, "blank stays allowed");
  assert.deepEqual(checkCustomerPostcode("GB", "ZZZZ99999"), { ok: false });
});
