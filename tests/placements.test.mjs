import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// platformPricing.ts is import-free at the top level on purpose (the Supabase
// client loads lazily inside getPlatformPricing), so node --test can strip the
// types and load the pricing table directly - same rule as plans.ts.
const {
  DEFAULT_PLATFORM_PRICING,
  PRICE_FIELDS,
  PLACEMENT_DURATIONS,
  HOMEPAGE_SLOT_CAP,
  CATEGORY_SLOT_CAP,
  placementSlotCap,
  placementPriceMinor,
  isPlacementDuration,
} = await import("../src/lib/platformPricing.ts");

const read = (file) => readFile(new URL(file, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// The pricing table (pure)
// ---------------------------------------------------------------------------

test("the four weekly/monthly placement prices exist at the agreed figures", () => {
  assert.equal(DEFAULT_PLATFORM_PRICING.homepagePlacementWeeklyMinor, 6500);
  assert.equal(DEFAULT_PLATFORM_PRICING.homepagePlacementMonthlyMinor, 20000);
  assert.equal(DEFAULT_PLATFORM_PRICING.categoryPlacementWeeklyMinor, 8000);
  assert.equal(DEFAULT_PLATFORM_PRICING.categoryPlacementMonthlyMinor, 25000);
});

test("the retired 7d placement fields are gone from the defaults", () => {
  assert.ok(!("homepagePlacement7dMinor" in DEFAULT_PLATFORM_PRICING));
  assert.ok(!("categoryPlacement7dMinor" in DEFAULT_PLATFORM_PRICING));
  assert.ok(!PRICE_FIELDS.includes("homepagePlacement7dMinor"));
  assert.ok(!PRICE_FIELDS.includes("categoryPlacement7dMinor"));
});

test("all four new fields are admin-overridable via PRICE_FIELDS", () => {
  for (const field of [
    "homepagePlacementWeeklyMinor",
    "homepagePlacementMonthlyMinor",
    "categoryPlacementWeeklyMinor",
    "categoryPlacementMonthlyMinor",
  ]) {
    assert.ok(PRICE_FIELDS.includes(field), `${field} must be in PRICE_FIELDS`);
  }
});

test("placementPriceMinor maps every kind x duration pair", () => {
  const pricing = DEFAULT_PLATFORM_PRICING;
  assert.equal(placementPriceMinor(pricing, "homepage", "week"), 6500);
  assert.equal(placementPriceMinor(pricing, "homepage", "month"), 20000);
  assert.equal(placementPriceMinor(pricing, "category", "week"), 8000);
  assert.equal(placementPriceMinor(pricing, "category", "month"), 25000);
});

test("durations are 7 and 30 fixed days, and the guard only accepts them", () => {
  assert.deepEqual(PLACEMENT_DURATIONS, { week: 7, month: 30 });
  assert.equal(isPlacementDuration("week"), true);
  assert.equal(isPlacementDuration("month"), true);
  assert.equal(isPlacementDuration("fortnight"), false);
  assert.equal(isPlacementDuration(7), false);
});

test("the slot caps: 6 homepage, 4 per category", () => {
  assert.equal(HOMEPAGE_SLOT_CAP, 6);
  assert.equal(CATEGORY_SLOT_CAP, 4);
  assert.equal(placementSlotCap("homepage"), 6);
  assert.equal(placementSlotCap("category"), 4);
});

// ---------------------------------------------------------------------------
// Slot-cap atomicity source-pins. The migration is written but never applied
// by tests, so the guarantees are pinned in the source text.
// ---------------------------------------------------------------------------

test("0020: the grant is serialised, distinct-counted, marker-rowed and locked down", async () => {
  const sql = await read("../supabase/migrations/0020_placement_slots.sql");

  // The surface is serialised - two grants cannot both count "5 of 6".
  assert.match(sql, /pg_advisory_xact_lock/);
  // Distinct HOLDERS, not rows: an extension must not eat a slot.
  assert.match(sql, /count\(distinct business_id\)/);
  // The lost race writes a marker row so a retried webhook is 'duplicate',
  // never a second refund.
  assert.match(sql, /'sold_out'/);
  assert.match(sql, /jsonb_build_object\('reason', 'sold_out'\)/);
  // One grant per Checkout session.
  assert.match(sql, /create unique index if not exists placement_slots_session_idx\s+on public\.placement_slots \(stripe_session_id\)/);
  // Neither function is reachable from a browser session.
  assert.match(sql, /revoke all on function public\.placement_slots_taken\(text, text\)\s+from public, anon, authenticated/);
  assert.match(sql, /revoke all on function public\.claim_placement_slot\(uuid, text, text, integer, integer, text, integer, text\) from public, anon, authenticated/);
});

test("0020: the caps live in platformPricing.ts only - SQL compares against p_cap", async () => {
  const sql = await read("../supabase/migrations/0020_placement_slots.sql");
  // No default smuggles a second source of truth into the schema.
  assert.doesNotMatch(sql, /p_cap integer default/);
  assert.doesNotMatch(sql, /p_cap\s+integer\s+default/i);
  // The count-vs-cap comparison uses the parameter, not a literal 6 or 4.
  assert.match(sql, /v_taken >= p_cap/);
});

test("placementSlotsServer passes the TypeScript cap into the RPC", async () => {
  const src = await read("../src/lib/placementSlotsServer.ts");
  assert.match(src, /rpc\("claim_placement_slot"/);
  assert.match(src, /p_cap: placementSlotCap\(/);
  assert.match(src, /rpc\("placement_slots_taken"/);
});

// ---------------------------------------------------------------------------
// Money flow wiring: both grant paths use the slot function and refund a lost
// race; the checkout-time check knows it is only advisory.
// ---------------------------------------------------------------------------

test("webhook and confirm both grant via grantPlacementSlot and refund on sold_out", async () => {
  for (const file of [
    "../src/app/api/stripe/webhook/route.ts",
    "../src/app/api/boost/confirm/route.ts",
  ]) {
    const src = await read(file);
    assert.match(src, /grantPlacementSlot\(/, `${file} must grant via grantPlacementSlot`);
    assert.match(src, /outcome === "sold_out"\) await refundSoldOutSlot\(session\)/, `${file} must refund a lost race`);
  }
});

test("checkout creation soft-checks the slots and admits it is advisory", async () => {
  const src = await read("../src/app/api/boost/placement/route.ts");
  assert.match(src, /placementSlotsTaken\(/);
  assert.match(src, /ADVISORY ONLY/);
  assert.match(src, /claim_placement_slot/); // the comment names where the hard check lives
});

// ---------------------------------------------------------------------------
// Split-brain regression: the extra.placements blob is dead. If grantPlacement
// ever comes back, the caps have a bypass.
// ---------------------------------------------------------------------------

test("boostServer no longer grants or reads placements", async () => {
  const src = await read("../src/lib/boostServer.ts");
  assert.doesNotMatch(src, /export async function grantPlacement\b/);
  assert.doesNotMatch(src, /hasActivePlacement/);
  assert.doesNotMatch(src, /paidPlacementCategory/);
});

test("/api/businesses reads placements from the table, not extra.placements", async () => {
  const src = await read("../src/app/api/businesses/route.ts");
  assert.match(src, /activePlacementsForListing\(\)/);
  assert.doesNotMatch(src, /hasActivePlacement|paidPlacementCategory/);
});
