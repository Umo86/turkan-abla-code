import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { publicCoordinate, publicMatchingProfile } from "../src/lib/publicDataSafety.mjs";
import { staffMayTakeService } from "../src/lib/bookingRules.ts";

// Checker pass on the 2026-11-25 e2e fixes (r14).

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const profile = {
  schemaVersion: 1,
  services: [{ category: "Hair", name: "Cut", durationMinutes: 45, price: 40, currency: "GBP", deliveryModes: ["physical"], leadTimeHours: 2, secret: "x" }],
  country: "GB",
  city: "London",
  localArea: "Tower Hamlets",
  postcode: "E1 6AN",
  latitude: 51.517312,
  longitude: -0.071234,
  serviceRadiusKm: 5,
  deliveryModes: ["physical"],
  currency: "GBP",
  timezone: "Europe/London",
  languages: ["English"],
  accessibility: [],
  availability: { sameDay: true, evenings: false, weekends: false, maxAdvanceDays: 90 },
  ownerDateOfBirth: "1990-01-01",
};

test("public matching profile: private address -> outward postcode, ~1 km coordinates, whitelist only", () => {
  const out = publicMatchingProfile(profile, false);
  assert.equal(out.postcode, "E1");
  assert.equal(out.latitude, 51.52);
  assert.equal(out.longitude, -0.07);
  assert.equal(out.ownerDateOfBirth, undefined, "unknown keys never leave the server");
  assert.equal(out.services[0].secret, undefined);
  assert.equal(out.services[0].category, "Hair", "ranking fields survive");
  assert.equal(out.city, "London");
  assert.equal(publicMatchingProfile(null, false), null);
});

test("public matching profile: published address keeps the exact values", () => {
  const out = publicMatchingProfile(profile, true);
  assert.equal(out.postcode, "E1 6AN");
  assert.equal(out.latitude, 51.517312);
  assert.equal(publicCoordinate("51.5", false), null);
});

test("public listing + recommendations never ship the raw matching profile", () => {
  const listing = read("../src/app/api/businesses/route.ts");
  assert.match(listing, /matchingProfile: publicMatchingProfile\(matchingProfile, publishAddress\)/);
  assert.match(listing, /latitude: publicCoordinate\(/);
  assert.doesNotMatch(listing, /^\s*matchingProfile,\s*$/m);
  const recs = read("../src/app/api/recommendations/route.ts");
  assert.match(recs, /matchingProfile: publicMatchingProfile\(business\.matchingProfile, publishAddress\)/);
});

test("owner override on 'update' is the owner's alone, not a staff member's", () => {
  const route = read("../src/app/api/bookings/route.ts");
  assert.match(route, /dashboardBooking: actor === "owner"/);
  assert.equal(staffMayTakeService({ staffId: "biz", businessId: "biz", assignedStaff: ["sara"], dashboardBooking: false }), false);
});

test("minimum notice also binds a customer's reschedule", () => {
  const route = read("../src/app/api/bookings/route.ts");
  assert.match(route, /bookedService && start < earliestBookableMillis\(Date\.now\(\), bookedService\.lead_time_hours\)/);
  const picker = read("../src/components/MyBookings.tsx");
  assert.match(picker, /leadTimeHours: hoursData\.leadTimeHours/);
});
