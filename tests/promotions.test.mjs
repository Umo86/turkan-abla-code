import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  evaluatePromotionForBasket,
  evaluatePromotionForBooking,
  promotionInputToRow,
  rowToPromotion,
} from "../src/lib/promotionsServer.ts";

const NOW = Date.parse("2026-07-29T12:00:00Z");

const base = {
  id: "22222222-2222-4222-8222-222222222222",
  businessId: "33333333-3333-4333-8333-333333333333",
  code: "WELCOME10",
  type: "percentage",
  value: 10,
  minimumSpendMinor: 0,
  expiresAt: null,
  maximumUses: null,
  perCustomerLimit: null,
  status: "active",
  eligibleProductIds: [],
  eligibleServiceIds: [],
  excludedStaffIds: [],
  usedCount: 0,
  reservedCount: 0,
};

// ---------------------------------------------------------------------------
// Booking scoping (the new capability)
// ---------------------------------------------------------------------------

test("an unscoped active code discounts any booking", () => {
  const verdict = evaluatePromotionForBooking(base, { serviceId: "svc-1", staffId: "staff-1", priceMinor: 5000 }, NOW);
  assert.deepEqual(verdict, { ok: true, discountMinor: 500 });
});

test("service scoping: empty list means every service, otherwise the list is the law", () => {
  const scoped = { ...base, eligibleServiceIds: ["svc-1"] };
  assert.equal(evaluatePromotionForBooking(scoped, { serviceId: "svc-1", priceMinor: 5000 }, NOW).ok, true);
  const wrong = evaluatePromotionForBooking(scoped, { serviceId: "svc-2", priceMinor: 5000 }, NOW);
  assert.equal(wrong.ok, false);
  assert.match(wrong.reason, /doesn't apply to that service/);
});

test("staff exclude list: everyone accepts the code except those listed", () => {
  const scoped = { ...base, excludedStaffIds: ["staff-opt-out"] };
  assert.equal(evaluatePromotionForBooking(scoped, { serviceId: "svc-1", staffId: "staff-ok", priceMinor: 5000 }, NOW).ok, true);
  const excluded = evaluatePromotionForBooking(scoped, { serviceId: "svc-1", staffId: "staff-opt-out", priceMinor: 5000 }, NOW);
  assert.equal(excluded.ok, false);
  assert.match(excluded.reason, /can't be used with that team member/);
});

test("fixed codes never discount below zero and honour minimum spend", () => {
  const fixed = { ...base, type: "fixed", value: 10_000, minimumSpendMinor: 4000 };
  const small = evaluatePromotionForBooking(fixed, { serviceId: "svc-1", priceMinor: 3000 }, NOW);
  assert.equal(small.ok, false); // under minimum spend
  const capped = evaluatePromotionForBooking(fixed, { serviceId: "svc-1", priceMinor: 5000 }, NOW);
  assert.deepEqual(capped, { ok: true, discountMinor: 5000 }); // capped at the price
});

test("expired, paused, and fully-used codes are all refused", () => {
  for (const dead of [
    { ...base, status: "paused" },
    { ...base, expiresAt: NOW - 1000 },
    { ...base, maximumUses: 5, usedCount: 3, reservedCount: 2 },
  ]) {
    assert.equal(evaluatePromotionForBooking(dead, { serviceId: "svc-1", priceMinor: 5000 }, NOW).ok, false);
  }
});

// ---------------------------------------------------------------------------
// Basket scoping (parity with the old Firestore checkout behaviour)
// ---------------------------------------------------------------------------

test("gift-card lines are never discountable", () => {
  const verdict = evaluatePromotionForBasket(base, [
    { productId: "p1", kind: "gift_card", totalMinor: 10_000 },
    { productId: "p2", kind: "physical", totalMinor: 2000 },
  ], NOW);
  assert.deepEqual(verdict, { ok: true, discountMinor: 200 });
});

test("product scoping narrows the discountable subtotal", () => {
  const scoped = { ...base, eligibleProductIds: ["p1"] };
  const verdict = evaluatePromotionForBasket(scoped, [
    { productId: "p1", kind: "physical", totalMinor: 3000 },
    { productId: "p2", kind: "physical", totalMinor: 7000 },
  ], NOW);
  assert.deepEqual(verdict, { ok: true, discountMinor: 300 });
  const miss = evaluatePromotionForBasket(scoped, [{ productId: "p2", kind: "physical", totalMinor: 7000 }], NOW);
  assert.equal(miss.ok, false);
});

// ---------------------------------------------------------------------------
// Row mapping + input sanitising
// ---------------------------------------------------------------------------

test("row mapping round-trips the scoping fields", () => {
  const row = promotionInputToRow(
    { code: "vip 10!", type: "fixed", value: 500, eligibleServiceIds: ["s1"], excludedStaffIds: ["st1"], eligibleProductIds: [] },
    base.businessId
  );
  assert.equal(row.code, "VIP10"); // sanitised: uppercase, [A-Z0-9_-] only
  assert.deepEqual(row.eligible_service_ids, ["s1"]);
  assert.deepEqual(row.excluded_staff_ids, ["st1"]);

  const dto = rowToPromotion({
    id: base.id, business_id: base.businessId, code: row.code, type: row.type, value: row.value,
    minimum_spend_minor: 0, expires_at: null, maximum_uses: null, per_customer_limit: null,
    status: "active", eligible_product_ids: [], eligible_service_ids: ["s1"], excluded_staff_ids: ["st1"],
    used_count: 0, reserved_count: 0, extra: null,
  });
  assert.equal(dto.type, "fixed");
  assert.deepEqual(dto.eligibleServiceIds, ["s1"]);
  assert.deepEqual(dto.excludedStaffIds, ["st1"]);
});

// ---------------------------------------------------------------------------
// Split-brain regression: every promotions reader/writer left Firestore.
// ---------------------------------------------------------------------------

test("no promotions code path touches Firestore any more", async () => {
  for (const file of [
    "../src/app/api/promotions/route.ts",
    "../src/app/api/admin/promotions/route.ts",
  ]) {
    const content = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(content, /firebaseAdmin|getAdminDb/, `${file} must not use Firestore`);
  }
  const commerce = await readFile(new URL("../src/lib/commerceServer.ts", import.meta.url), "utf8");
  assert.doesNotMatch(commerce, /collection\("promotions"\)|promotionRedemptions/, "commerceServer promotion slice must be Supabase");
  // The promotion hold moved INSIDE the reserve_checkout database function
  // (0013), which calls reserve_promotion in the same transaction as the
  // stock holds - commerceServer must go through that RPC, not hold-then-
  // compensate from JS.
  assert.match(commerce, /rpc\("reserve_checkout"/);
  const reserveRpc = await readFile(new URL("../supabase/migrations/0013_commerce_port.sql", import.meta.url), "utf8");
  assert.match(reserveRpc, /reserve_promotion/);
  assert.match(reserveRpc, /redeem_promotion/);
  assert.match(reserveRpc, /release_promotion/);
});

test("the ×100 display bug stays dead: context divides fixed values once", async () => {
  const context = await readFile(new URL("../src/context/BusinessContext.tsx", import.meta.url), "utf8");
  assert.match(context, /promotion\.type === "fixed" \? Number\(promotion\.value \|\| 0\) \/ 100/);
});
