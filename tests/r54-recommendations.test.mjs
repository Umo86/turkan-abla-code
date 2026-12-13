// r54 E5 (country follows the city, not the site language) and E14 (match
// reasons and categories in the reader's language).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rankBusinesses, inCustomerArea, matchReasonEnglish } from "../src/lib/recommendations.ts";
import { countryForCity, cityKey } from "../src/lib/locations.ts";
import { countryForTimeZone } from "../src/lib/markets.ts";
import { homeMessages, matchReasonText } from "../src/lib/i18n/messages/home.ts";
import { languageDisplayName } from "../src/lib/languageNames.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const business = (overrides = {}) => ({
  id: "b1", businessName: "London Hair", rating: 4,
  matchingProfile: {
    country: "GB", city: "London", postcode: "N16 7HU",
    services: [{ category: "Hair Styling", price: 30, currency: "GBP" }],
    deliveryModes: ["physical"], languages: ["Turkish"], accessibility: [],
    availability: { sameDay: false, evenings: false, weekends: false, maxAdvanceDays: 90 },
    latitude: null, longitude: null,
    ...overrides,
  },
});
const prefs = (overrides = {}) => ({
  services: ["Hair Styling"], deliveryModes: ["physical"], country: "TR", city: "London",
  preferredTimes: [], languages: ["Turkish"], accessibility: [], budgetByCategory: {}, timing: "flexible",
  ...overrides,
});

test("E5: city decides the country when it clearly belongs to another one", () => {
  assert.equal(countryForCity("London"), "GB");
  assert.equal(countryForCity("london", "TR"), "GB");
  assert.equal(countryForCity("İzmir"), "TR");
  assert.equal(countryForCity("Istanbul", "GB"), "TR");
  assert.equal(countryForCity("Nowhereville"), null);
  assert.equal(cityKey("İSTANBUL"), cityKey("istanbul"));
  assert.equal(inCustomerArea({ country: "TR", city: "London" }, { country: "GB", city: "London" }), true);
  assert.equal(inCustomerArea({ country: "TR", city: "London" }, { country: "TR", city: "Istanbul" }), false);
  assert.equal(inCustomerArea({ country: "GB", city: "Istanbul" }, { country: "TR", city: "Istanbul" }), true);
  // A city on no list: same stored country, or the business's own city.
  assert.equal(inCustomerArea({ country: "DE", city: "Kleinstadt" }, { country: "DE", city: "Other" }), true);
  assert.equal(inCustomerArea({ country: "TR", city: "Kleinstadt" }, { country: "DE", city: "Kleinstadt" }), true);
  assert.equal(inCustomerArea({ country: "TR", city: "" }, { country: "GB", city: "London" }), false);
});

test("E5: a Turkish-language customer who typed London gets the London business", () => {
  const ranked = rankBusinesses(prefs(), [business(), business({ country: "TR", city: "Istanbul" })]);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].matchingProfile.city, "London");
});

test("E5: onboarding no longer presets the country from the site language", () => {
  const src = read("src/app/customer/onboarding/page.tsx");
  assert.doesNotMatch(src, /locale === "tr" \? "TR"/);
  assert.doesNotMatch(src, /locale === "tr" \? "\+90"/);
  assert.match(src, /countryForTimeZone\(zone\)/);
  assert.match(src, /countryForCity\(next\.city, next\.country\)/);
  assert.equal(countryForTimeZone("Europe/London"), "GB");
  assert.equal(countryForTimeZone("Europe/Istanbul"), "TR");
  assert.equal(countryForTimeZone("Asia/Istanbul"), "TR");
  assert.equal(countryForTimeZone("Mars/Base"), null);
});

test("E14: reasons come with codes; English sentences kept for old readers", () => {
  const [item] = rankBusinesses(prefs({ country: "GB" }), [business()]);
  assert.ok(Array.isArray(item.matchReasonCodes) && item.matchReasonCodes.length > 0);
  assert.deepEqual(item.matchReasons, item.matchReasonCodes.map(matchReasonEnglish));
  assert.deepEqual(item.matchReasonCodes[0], { code: "offers", value: "Hair Styling" });
});

test("E14: every reason code reads in Turkish", () => {
  const tr = (key, vars) => {
    let text = homeMessages.tr[key];
    assert.ok(text, key);
    for (const [k, v] of Object.entries(vars || {})) text = text.replace(`{${k}}`, String(v));
    return text;
  };
  const category = (v) => homeMessages.tr[`category.${v}`] ?? v;
  const helpers = { locale: "tr", category, language: (v) => languageDisplayName(v, "tr") };
  const codes = [
    { code: "offers", value: "Hair Styling" }, { code: "distance", value: "2.4" }, { code: "postcode" },
    { code: "city", value: "London" }, { code: "mobile" }, { code: "online" }, { code: "atVenue" },
    { code: "sameDay" }, { code: "evenings" }, { code: "weekends" }, { code: "budget" }, { code: "speaks", value: "Turkish" },
  ];
  const texts = codes.map((reason) => matchReasonText(reason, tr, helpers));
  assert.equal(texts[0], "Saç Tasarımı hizmeti veriyor");
  assert.equal(texts[1], "2,4 km uzakta");
  for (const text of texts) {
    assert.doesNotMatch(text, /\b(Offers|Based in|away|Speaks|Within|appointments)\b/, text);
  }
});

test("E14: category chips and buttons use the label, not the stored English value", () => {
  const profile = read("src/components/ProfilePage.tsx");
  assert.match(profile, /\{categoryLabel\(cat\)\}/);
  const dash = read("src/app/customer/dashboard/page.tsx");
  assert.match(dash, /\{categoryLabel\(interest\)\}/);
  assert.match(dash, /reasonLabels\(item\)\.map/);
  assert.equal(homeMessages.en["category.Hair Color"], "Hair Colour");
});
