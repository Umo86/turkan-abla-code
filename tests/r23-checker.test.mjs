// Checker's regression tests for r23 (QA fixes), for gaps found after the
// builder's fixes and the merge with review/site-fixes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

test("C2: a save that moves the city or country drops coordinates of the old place", async () => {
  const { mergeRecommendationPreferences: merge } = await import("../src/lib/recommendationPreferences.ts");
  const stored = { services: ["Nails"], country: "GB", city: "London", latitude: 51.5, longitude: -0.1, radiusKm: 7, sensitivePreferencesConsent: false };
  // Same city (any case): coordinates, radius and the withdrawn consent stay.
  const same = merge(stored, { city: "london", services: ["Nails"] });
  assert.equal(same.latitude, 51.5);
  assert.equal(same.radiusKm, 7);
  assert.equal(same.sensitivePreferencesConsent, false, "a withdrawal is never re-granted by omission");
  // New city without coordinates: the London ones must go.
  const moved = merge(stored, { city: "Istanbul", country: "TR" });
  assert.equal(moved.latitude, null);
  assert.equal(moved.longitude, null);
  // New city WITH coordinates: those are used.
  const withCoords = merge(stored, { city: "Manchester", latitude: 53.48, longitude: -2.24 });
  assert.equal(withCoords.latitude, 53.48);
  // Arbitrary keys never pass through; huge arrays are capped.
  const injected = merge(stored, { __proto__x: 1, isAdmin: true, services: Array.from({ length: 500 }, (_, i) => `s${i}`.repeat(50)) });
  assert.equal("isAdmin" in injected, false);
  assert.ok(injected.services.length <= 20 && injected.services.every((s) => s.length <= 80));
});

test("C2: the ranker survives odd stored shapes, including a null service entry", async () => {
  const { rankBusinesses } = await import("../src/lib/recommendations.ts");
  const business = { id: "b", rating: 4, matchingProfile: { country: "GB", services: [{ category: "Nails", price: 30, currency: "GBP" }, null, { category: 5 }], deliveryModes: "x", languages: null } };
  for (const prefs of [null, "x", [], { services: "Nails" }, { country: "GB", services: ["Nails"], budgetByCategory: { Nails: null } }, { country: "GB", services: [null, "Nails"], preferredTimes: { a: 1 } }]) {
    assert.doesNotThrow(() => rankBusinesses(prefs, [business, { id: "c" }]), JSON.stringify(prefs));
  }
});

test("C4: legacy client rows start from the exact figure the bookings prove (0061 rule), and 0061 casts safely", () => {
  const server = read("src/lib/clientsServer.ts");
  assert.match(server, /async function legacySpendStartMinor\(/);
  assert.match(server, /return rounded === storedMajor \? Math\.max\(0, exact\) : fallback;/);
  assert.match(server, /await legacySpendStartMinor\(admin, String\(booking\.business_id \|\| ""\), outcomes, current\("total_spent"\)\)/);
  const backfill = read("supabase/migrations/0061_backfill_client_spend_minor.sql");
  assert.match(backfill, /b\.id = case when o\.key ~\* '\^\[0-9a-f\]\{8\}/, "the uuid cast is guarded inside CASE");
  assert.doesNotMatch(backfill, /and b\.id = o\.key::uuid/);
  assert.match(backfill, /c\.total_spent_minor is null/);
});

test("H1: the owner is booked under their first name, and 'I take appointments myself' off is enforced for customers", () => {
  const server = read("src/lib/bookingServer.ts");
  assert.match(server, /options: \{ customerBooking\?: boolean \} = \{\}/);
  assert.match(server, /if \(options\.customerBooking && !ownerTakesAppointments\(settings\)\)/);
  assert.match(server, /resolveOwnerName\(\{/);
  assert.match(server, /return \{ ok: true, name: \(first \|\| businessName\)\.slice\(0, 120\) \};/);
  assert.match(read("src/app/api/bookings/route.ts"), /resolveBookableStaff\(admin, businessId, staffId, String\(businessForStaff\?\.business_name \|\| ""\), \{ customerBooking: !businessCreated \}\)/);
  assert.match(read("src/app/api/payments/booking-intent/route.ts"), /\{ customerBooking: true \}\)/);
});

test("H3: only an upcoming booking can be edited, so a completed one cannot be moved into the future", () => {
  const route = read("src/app/api/bookings/route.ts");
  const update = route.indexOf('if (action === "update")');
  const guard = route.indexOf('if (!["booked", "confirmed"].includes(String(booking.status))) {', update);
  const move = route.indexOf('admin.rpc("reschedule_booking"', update);
  assert.ok(update > 0 && guard > update && move > guard);
});

test("H6: install prompt storage cannot throw, and it waits for a celebration pill", () => {
  const src = read("src/components/InstallPrompt.tsx");
  assert.doesNotMatch(src.replace(/window\.localStorage\.(get|set)Item/g, ""), /localStorage\./);
  assert.match(src, /function readStored[\s\S]*?try \{[\s\S]*?catch/);
  assert.match(src, /\[data-delight\]/);
});

test("H9: apostrophes (straight or curly) and ligatures do not break search", async () => {
  const { searchIncludes, foldForSearch } = await import("../src/lib/textSearch.ts");
  assert.ok(searchIncludes("Ayşe'nin Yeri", "aysenin"));
  assert.ok(searchIncludes("Ayşe’nin Yeri", "ayse'nin yeri"));
  assert.ok(searchIncludes("IŞIK Güzellik", "ışık"));
  assert.ok(searchIncludes("İpek", "ipek") && searchIncludes("ipek", "İPEK"));
  assert.equal(foldForSearch("ﬁne"), "fine");
  assert.ok(!searchIncludes("Güzellik", "guzellik x"));
});

test("Merge: one created-jobs daily cap whose limit depends on verification", async () => {
  const limits = read("src/lib/jobPostLimits.ts");
  assert.match(limits, /export function jobDailyLimitFor\(unverified: boolean\): number/);
  assert.match(limits, /"Retry-After": String\(24 \* 60 \* 60\)/);
  const { jobsMessages } = await import("../src/lib/i18n/messages/jobs.ts");
  assert.ok(jobsMessages.en["jobs.api.unverifiedIpLimit"] && jobsMessages.tr["jobs.api.unverifiedIpLimit"]);
});

test("C6: the client panel takes focus, traps Tab, locks page scroll and gives focus back", () => {
  const src = read("src/components/ClientsManager.tsx");
  assert.match(src, /ref=\{panelRef\}\s*tabIndex=\{-1\}\s*role="dialog"/);
  assert.match(src, /document\.body\.style\.overflow = "hidden";/);
  assert.match(src, /document\.body\.style\.overflow = previousOverflow;/);
  assert.match(src, /if \(opener && opener\.isConnected\) opener\.focus\(\);/);
  assert.match(src, /if \(event\.key !== "Tab" \|\| deleteModalOpenRef\.current \|\| !panelRef\.current\) return;/);
});

test("H4: page metadata uses the same chosen category as the page", () => {
  assert.match(read("src/app/business/[id]/layout.tsx"), /displayCategory\(chosenPrimaryCategory\(extra\), extra\.otherCategory\)/);
});
