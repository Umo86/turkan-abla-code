import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { rankBusinesses, toMatchPercent, SCORE_FLOOR, SCORE_CEILING } from "../src/lib/recommendations.ts";
import { rowToPublicBusiness } from "../src/lib/businessMapping.ts";
import { isPublishedBusinessRow } from "../src/lib/publicDataSafety.mjs";

const source = await readFile(new URL("../src/lib/recommendations.ts", import.meta.url), "utf8");

test("recommendation engine enforces the intended hard filters", () => {
  // r54 E5: the country filter goes through inCustomerArea (the city a
  // customer typed can override a stale country).
  assert.match(source, /if \(!inCustomerArea\(preferences, profile\)\) return \[\];/);
  assert.match(source, /preferences\.services\.includes\(service\.category\)/);
  assert.match(source, /preferences\.deliveryModes\.includes\(mode\)/);
});

test("recommendation engine scores useful matching signals", () => {
  for (const signal of ["samePostcode", "sameCity", "budgetMatch", "sharedLanguages", "accessMatches", "availability.sameDay"]) {
    assert.ok(source.includes(signal), `missing score signal: ${signal}`);
  }
  assert.match(source, /sort\(\(a, b\) => b\.score - a\.score/);
});

test("matching provider ranks above incompatible and distant providers", () => {
  const preferences = {
    schemaVersion: 1,
    services: ["Hair Styling"], country: "GB", city: "London", postcode: "N1", latitude: 51.54, longitude: -0.1, radiusKm: 10,
    deliveryModes: ["mobile"], timing: "asap", preferredTimes: ["Evenings"],
    budgetByCategory: { "Hair Styling": { max: 80, currency: "GBP" } },
    languages: ["Turkish"], accessibility: [], practitionerPreference: "no_preference", sensitivePreferencesConsent: false,
  };
  const profile = {
    schemaVersion: 1, country: "GB", city: "London", postcode: "N1", latitude: 51.545, longitude: -0.105,
    serviceRadiusKm: 15, deliveryModes: ["mobile"], currency: "GBP", timezone: "Europe/London",
    languages: ["Turkish"], accessibility: [], availability: { sameDay: true, evenings: true, weekends: false, maxAdvanceDays: 90 },
    services: [{ category: "Hair Styling", name: "Cut", durationMinutes: 60, price: 60, currency: "GBP", deliveryModes: ["mobile"], leadTimeHours: 2 }],
  };
  const businesses = [
    { id: "best", businessName: "Best", primaryCategory: "Hair Styling", secondaryCategories: [], city: "London", postcode: "N1", country: "GB", description: "", headerImage: "", logo: "", rating: 4.8, ratingCount: 10, matchingProfile: profile },
    { id: "wrong-country", businessName: "Wrong", primaryCategory: "Hair Styling", secondaryCategories: [], city: "Paris", postcode: "", country: "FR", description: "", headerImage: "", logo: "", rating: 5, ratingCount: 50, matchingProfile: { ...profile, country: "TR" } },
  ];
  const ranked = rankBusinesses(preferences, businesses);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, "best");
  assert.ok(ranked[0].matchReasons.includes("Offers mobile appointments"));
  assert.ok(ranked[0].matchReasons.some((reason) => reason.endsWith("km away")));
  assert.ok(ranked[0].score > 80);
});

// The badge used to render the raw score as "{score}% Match", so a strong match
// displayed "112% Match". `score` stays raw for ordering; matchPercent is the
// display value.
test("match percent rescales the earned range to 0-100", () => {
  assert.equal(toMatchPercent(SCORE_FLOOR), 0, "a category-only match is the floor, not a bad percentage");
  assert.equal(toMatchPercent(SCORE_CEILING), 100, "a maximal match must be able to reach 100");
  // Guards against a future signal silently capping the badge below 100.
  assert.equal(toMatchPercent(SCORE_CEILING + 20), 100);
  assert.equal(toMatchPercent(SCORE_FLOOR - 20), 0);
  const mid = toMatchPercent((SCORE_FLOOR + SCORE_CEILING) / 2);
  assert.ok(mid > 45 && mid < 55, `midpoint should be ~50, got ${mid}`);
});

test("a Supabase businesses row maps and ranks like the Firestore shape did", () => {
  // Deliberately a realistic row: snake_case columns, camelCase inside the
  // matching_profile jsonb, and prices in MAJOR units - which is how
  // /api/account/onboarding actually writes it.
  const row = {
    id: "biz-1",
    business_name: "Supabase Salon",
    company_name: "Supabase Salon Ltd",
    slug: "supabase-salon",
    logo: "",
    header_image: null,
    borough: "Islington",
    listing_status: "published",
    trust_state: "evidence_pending",
    rating_sum: 24,
    rating_count: 5,
    matching_profile: {
      schemaVersion: 1, country: "GB", city: "London", localArea: "Islington", postcode: "N1",
      latitude: 51.545, longitude: -0.105, serviceRadiusKm: 15, deliveryModes: ["mobile"],
      currency: "GBP", timezone: "Europe/London", languages: ["Turkish"], accessibility: [],
      availability: { sameDay: true, evenings: true, weekends: false, maxAdvanceDays: 90 },
      services: [{ category: "Hair Styling", name: "Cut", durationMinutes: 60, price: 60, currency: "GBP", deliveryModes: ["mobile"], leadTimeHours: 2 }],
    },
    extra: { primaryCategory: "Hair Styling", secondaryCategories: ["Nails"] },
  };

  const dto = rowToPublicBusiness(row);
  assert.equal(dto.id, "biz-1");
  assert.equal(dto.primaryCategory, "Hair Styling");
  assert.equal(dto.city, "London");
  assert.equal(dto.rating, 4.8, "rating derives from rating_sum / rating_count");
  assert.equal(dto.startingPriceMinor, 6000, "major units in the jsonb become minor units on the DTO");

  const preferences = {
    schemaVersion: 1, services: ["Hair Styling"], country: "GB", city: "London", area: "Islington",
    postcode: "N1", postcodes: ["N1"], latitude: 51.54, longitude: -0.1, radiusKm: 10,
    deliveryModes: ["mobile"], timing: "asap", preferredTimes: ["Evenings"],
    budgetByCategory: { "Hair Styling": { max: 80, currency: "GBP" } },
    languages: ["Turkish"], accessibility: [], practitionerPreference: "no_preference", sensitivePreferencesConsent: false,
  };
  const ranked = rankBusinesses(preferences, [dto]);
  assert.equal(ranked.length, 1);
  assert.ok(ranked[0].matchPercent > 0 && ranked[0].matchPercent <= 100);
});

test("isPublishedBusinessRow gates on the snake_case row shape", () => {
  const base = { business_name: "Salon", company_name: null, slug: "salon", listing_status: "published", trust_state: "verified" };
  assert.equal(isPublishedBusinessRow(base), true);
  assert.equal(isPublishedBusinessRow({ ...base, listing_status: "draft" }), false);
  assert.equal(isPublishedBusinessRow({ ...base, trust_state: "suspended" }), false);
  assert.equal(isPublishedBusinessRow({ ...base, trust_state: "rejected" }), false);
  // The Firestore-shaped keys must NOT satisfy it - that mistake would silently
  // return an empty list rather than an error.
  assert.equal(isPublishedBusinessRow({ role: "business", listingStatus: "published", trustState: "verified" }), false);
});
