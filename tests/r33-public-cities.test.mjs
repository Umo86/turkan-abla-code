import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// r33: customer search boxes suggest only cities with a PUBLISHED listing.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const { publicCitiesFromRows, listingCity, PUBLIC_CITY_COLUMNS } = await import("../src/lib/publicCities.ts");
const { isPublishedBusinessRow } = await import("../src/lib/publicDataSafety.mjs");
const textSearch = await import("../src/lib/textSearch.ts");

const row = (name, city, over = {}) => ({ business_name: name, listing_status: "published", trust_state: "verified", matching_profile: { city }, extra: {}, ...over });

const ROWS = [
  row("Ayşe Hair", "London"),
  row("Lale Nails", " london "),
  row("Defne Güzellik", "İstanbul"),
  row("Zeynep Spa", "istanbul"),
  row("Hidden Salon", "Paris", { listing_status: "draft" }),
  row("Paused Salon", "Berlin", { listing_status: "hidden" }),
  row("Banned Salon", "Leeds", { trust_state: "suspended" }),
  row("Rejected Salon", "Bristol", { trust_state: "rejected" }),
  row("TEST Salon", "Manchester"),
  row("Seed Data", "Liverpool", { extra: { isTestAccount: true } }),
  row("Bodrum Beauty", "bodrum"),
  row("Old Row", "", { matching_profile: {}, borough: "Hackney" }),
  row("No City", "", { matching_profile: {} }),
];

test("only published, non-test listings count; Turkish spellings are one city", () => {
  const cities = publicCitiesFromRows(ROWS, true);
  assert.deepEqual(cities, [
    { name: "Bodrum", count: 1 },
    { name: "Hackney", count: 1 },
    { name: "Istanbul", count: 2 },
    { name: "London", count: 2 },
  ]);
  for (const hidden of ["Paris", "Berlin", "Leeds", "Bristol", "Manchester", "Liverpool"]) {
    assert.ok(!cities.some((c) => c.name === hidden), `${hidden} has no published listing`);
  }
  // Exactly the public API's rule, row by row.
  const kept = ROWS.filter((r) => isPublishedBusinessRow(r, true) && listingCity(r)).length;
  assert.equal(cities.reduce((sum, c) => sum + c.count, 0), kept);
  // Nothing but a name and a count leaves the server.
  for (const c of cities) assert.deepEqual(Object.keys(c).sort(), ["count", "name"]);
});

test("no listings, no suggestions", () => {
  assert.deepEqual(publicCitiesFromRows([], true), []);
  assert.deepEqual(publicCitiesFromRows([row("Draft", "London", { listing_status: "draft" })], true), []);
});

test("the server selects what the publish rule needs", () => {
  for (const column of ["listing_status", "trust_state", "business_name", "extra", "matching_profile", "borough"]) {
    assert.ok(PUBLIC_CITY_COLUMNS.includes(column), column);
  }
  const server = read("src/lib/publicCitiesServer.ts");
  assert.match(server, /unstable_cache\(loadPublicCities, \["public-cities-v1"\], \{ revalidate: 300 \}\)/);
  assert.match(server, /\.eq\("listing_status", "published"\)/);
});

test("/api/locations: rate-limited, cached, no baseline cities", () => {
  const route = read("src/app/api/locations/route.ts");
  assert.match(route, /enforceDurableRateLimit\(`public-locations:\$\{clientIp\(request\)\}`/);
  assert.match(route, /getPublicCities\(\)/);
  assert.match(route, /s-maxage=300/);
  assert.doesNotMatch(route, /London|Istanbul|londonBoroughs/);
});

test("the home search and /discover suggest only those cities", () => {
  const home = read("src/components/SearchForm.tsx");
  assert.doesNotMatch(home, /FALLBACK_CITIES|"London"/);
  assert.match(home, /useState<CityOption\[\]>\(\[\]\)/);
  assert.match(home, /fetch\("\/api\/locations"\)/);
  const discover = read("src/app/discover/page.tsx");
  assert.match(discover, /fetch\("\/api\/locations"\)/);
  assert.match(discover, /const names = \[\.\.\.publicCities\];/);
  assert.doesNotMatch(discover, /new Set<string>\(\["London", "Istanbul"/);
  // /services "Popular searches" no longer falls back to London links.
  assert.doesNotMatch(read("src/app/services/page.tsx"), /cityFromSlug\("london"\)/);
});

test("the customer's own address fields and the business's city are unchanged", () => {
  assert.match(read("src/components/LocationPicker.tsx"), /listCities\(country\)\.map/);
  assert.match(read("src/components/business-onboarding/WhereFields.tsx"), /listCities/);
});

test("/discover: area and postcode cascades match the city spelling-blind", () => {
  // The suggested name can be the curated "Istanbul" while listings store
  // "İstanbul"; strict === left the Area/Postcode lists empty.
  const discover = read("src/app/discover/page.tsx");
  assert.doesNotMatch(discover, /business\.city !== city/);
  assert.match(discover, /if \(!searchEquals\(business\.city, city\)\) return;/);
  assert.match(discover, /value=\{citySelectValue\}/);
  const { searchEquals } = textSearch;
  assert.ok(searchEquals("İstanbul", "Istanbul") && searchEquals("IZMIR", "İzmir"));
});
