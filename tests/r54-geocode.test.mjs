// r54 E17: new businesses get a map pin. Browser Mapbox result, checked by
// the server; UK postcode fallback; never blocks a save; privacy unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cleanCoordinates, coordinatesInCountry, addressQuery, mapboxGeocodeUrl, parseMapboxGeocode,
  ukFullPostcode, postcodesIoUrl, parsePostcodesIo,
} from "../src/lib/geocode.ts";
import { planBusinessStep } from "../src/lib/businessOnboarding.ts";
import { publicCoordinate } from "../src/lib/publicDataSafety.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("server check: numbers, in range, not 0,0, inside the chosen country", () => {
  assert.deepEqual(cleanCoordinates(51.5612, -0.0753, "GB"), { latitude: 51.5612, longitude: -0.0753 });
  assert.deepEqual(cleanCoordinates("41.0082", "28.9784", "TR"), { latitude: 41.0082, longitude: 28.9784 });
  assert.equal(cleanCoordinates(41.0082, 28.9784, "GB"), null, "Istanbul is not in the UK");
  assert.equal(cleanCoordinates(51.5, -0.1, "TR"), null);
  assert.equal(cleanCoordinates(0, 0, "US"), null);
  assert.equal(cleanCoordinates(91, 0, "US"), null);
  assert.equal(cleanCoordinates(10, 181, "US"), null);
  assert.equal(cleanCoordinates("abc", 1, "GB"), null);
  assert.equal(cleanCoordinates(null, null, "GB"), null);
  assert.equal(cleanCoordinates(undefined, -0.1, "GB"), null);
  assert.ok(coordinatesInCountry(40.7, -74, "US"), "unlisted country: range only");
});

test("Mapbox: one query, the country limit, and the answer only if in that country", () => {
  assert.equal(addressQuery({ addressLine: "12 Stoke Newington High Street", city: "London", postcode: "N16 7HU" }), "12 Stoke Newington High Street, N16 7HU, London");
  const url = mapboxGeocodeUrl("12 Stoke Newington High Street, N16 7HU, London", "GB", "pk.test");
  assert.match(url, /^https:\/\/api\.mapbox\.com\/search\/geocode\/v6\/forward\?/);
  assert.match(url, /country=gb/);
  assert.equal(mapboxGeocodeUrl("x", "GB", ""), null, "no token: nothing is asked");
  const v6 = { features: [{ geometry: { coordinates: [-0.0753, 51.5612] }, properties: { coordinates: { latitude: 51.5612, longitude: -0.0753 }, context: { country: { country_code: "GB" } } } }] };
  assert.deepEqual(parseMapboxGeocode(v6, "GB"), { latitude: 51.5612, longitude: -0.0753 });
  const elsewhere = { features: [{ geometry: { coordinates: [28.97, 41.0] }, properties: { context: { country: { country_code: "TR" } } } }] };
  assert.equal(parseMapboxGeocode(elsewhere, "GB"), null);
  assert.equal(parseMapboxGeocode({ features: [] }, "GB"), null);
  assert.equal(parseMapboxGeocode(null, "GB"), null);
});

test("postcodes.io fallback for a UK postcode", () => {
  assert.equal(ukFullPostcode("12 Stoke Newington High St, n16 7hu, London"), "N16 7HU");
  assert.equal(ukFullPostcode("Kadıköy, Istanbul 34710"), "");
  assert.equal(postcodesIoUrl("N16 7HU"), "https://api.postcodes.io/postcodes/N167HU");
  assert.equal(postcodesIoUrl("nonsense"), null);
  assert.deepEqual(parsePostcodesIo({ status: 200, result: { latitude: 51.56, longitude: -0.07 } }), { latitude: 51.56, longitude: -0.07 });
  assert.equal(parsePostcodesIo({ status: 404, error: "Invalid postcode" }), null);
});

const ctx = { business: { matching_profile: { country: "GB", services: [] }, extra: { businessKind: "salon" } }, profile: { country: "GB" }, now: 1 };
const where = { addressLine: "12 Stoke Newington High Street", city: "London", postcode: "N16 7HU", localArea: "" };

test("the where step keeps a checked pin from the browser and drops a bad one", () => {
  const good = planBusinessStep("where", { ...where, latitude: 51.5612, longitude: -0.0753 }, false, "u", ctx);
  assert.equal(good.ok, true);
  assert.equal(good.plan.matching.latitude, 51.5612);
  assert.equal(good.plan.matching.longitude, -0.0753);
  const bad = planBusinessStep("where", { ...where, latitude: 41.0, longitude: 28.9 }, false, "u", ctx);
  assert.equal(bad.ok, true, "a bad pin never blocks the save");
  assert.equal(bad.plan.matching.latitude, null);
  const none = planBusinessStep("where", { ...where }, false, "u", ctx);
  assert.equal(none.ok, true);
  assert.equal(none.plan.matching.latitude, null);
});

test("privacy is unchanged: exact only when the address is published", () => {
  assert.equal(publicCoordinate(51.561234, true), 51.561234);
  assert.equal(publicCoordinate(51.561234, false), 51.56);
});

test("every address save sends or resolves the pin, without blocking", () => {
  const wizard = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  assert.match(wizard, /if \(name === "where" && !skip\) Object\.assign\(data, await wherePin\(data, businessCountry\)\)/);
  assert.match(read("src/components/business-onboarding/SetupForms.tsx"), /wherePin\(\{ \.\.\.where \}, props\.country\)/);
  assert.match(read("src/components/BusinessProfileEditor.tsx"), /geocodeAddressInBrowser\(\{ addressLine: address, country \}\)/);
  assert.match(read("src/lib/businessOnboardingServer.ts"), /fillPinFromPostcode\(plan\.matching/);
  assert.match(read("src/app/api/account/business-setup/route.ts"), /fillPinFromPostcode\(result\.plan\.matching/);
  const profile = read("src/app/api/account/business-profile/route.ts");
  assert.match(profile, /cleanCoordinates\(body\.latitude, body\.longitude, country\)/);
  const server = read("src/lib/geocodeServer.ts");
  assert.match(server, /AbortSignal\.timeout\(timeoutMs\)/);
  assert.match(server, /catch \{\s*return null;/);
  const client = read("src/lib/geocodeClient.ts");
  assert.match(client, /mapboxToken\(\)/);
  assert.match(client, /if \(!url\) return null;/, "no token: no request, no error");
  // CSP lets the browser reach the Mapbox geocoder.
  assert.match(read("next.config.ts"), /connect-src[^`]*https:\/\/api\.mapbox\.com/);
});

test("addressMoved: the editor's written-out form is not a move; another street is (checker r56)", async () => {
  const { addressMoved } = await import("../src/lib/geocode.ts");
  assert.equal(addressMoved("12 Stoke Newington High Street", "12 Stoke Newington High Street, London, N16 7HU", "London", "N16 7HU"), false);
  assert.equal(addressMoved("12 High St", "12 high st", "London", "N16 7HU"), false);
  assert.equal(addressMoved("1 Main Road", "21 Main Road, Leeds", "Leeds", "LS1 1AA"), true);
  assert.equal(addressMoved("1 Main Road", "1 Main Road, Leeds, LS2 2BB", "Leeds", "LS1 1AA"), true);
  assert.equal(addressMoved("", "1 Main Road", "Leeds", ""), true);
});
