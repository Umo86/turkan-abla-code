// Audit 2026-12-06: M1 (per-customer code limit), L1 (monthly allowance),
// L3 (self-booking), and the off-peak rules reader/writer mismatch.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { storedOffPeakRules } from "../src/lib/offPeakDiscounts.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const rule = (id) => ({ id, label: id, discountPercent: 10, days: ["Monday"], startTime: "09:00", endTime: "12:00" });

test("off-peak rules: one reader, in the writer's order (extra, then legacy settings)", () => {
  assert.deepEqual(storedOffPeakRules({ offPeakDiscounts: [rule("old")] }, { offPeakDiscounts: [rule("new")] }).map((r) => r.id), ["new"]);
  assert.deepEqual(storedOffPeakRules({ offPeakDiscounts: [rule("old")] }, {}).map((r) => r.id), ["old"]);
  assert.deepEqual(storedOffPeakRules(null, { offPeakDiscounts: [] }), [], "an emptied list in extra wins over a stale settings copy");
  assert.deepEqual(storedOffPeakRules(null, null), []);
  const writer = read("src/app/api/account/business-profile/route.ts");
  assert.match(writer, /extraPatch\.offPeakDiscounts = rules/, "the editor writes extra");
  for (const file of ["src/app/api/bookings/route.ts", "src/app/api/payments/booking-intent/route.ts", "src/app/api/cron/quiet-deals/route.ts"]) {
    const src = read(file);
    assert.match(src, /storedOffPeakRules\(/, file);
    assert.ok(!/settings\.offPeakDiscounts \?\?/.test(src), `${file}: no settings-first read`);
  }
});

test("M1: bookings hold the code with the customer's own limit under the lock", () => {
  for (const file of ["src/app/api/bookings/route.ts", "src/app/api/payments/booking-intent/route.ts"]) {
    const src = read(file);
    assert.match(src, /reservePromotionForCustomer\(promotion, user\.uid, bookingId\)/, file);
    assert.match(src, /held === "customer_limit"/, file);
    assert.ok(!/assertPerCustomerLimit\(/.test(src), `${file}: no count-outside-the-lock`);
    assert.ok(!/\breleasePromotion\(/.test(src), `${file}: holds are given back by ref`);
  }
  const lib = read("src/lib/promotionsServer.ts");
  assert.match(lib, /rpc\("reserve_promotion_for_customer"/);
  assert.match(lib, /error\.code !== "PGRST202"/, "old behaviour until 0066 is applied");
});

test("L1: both booking paths create through the capped function", () => {
  for (const file of ["src/app/api/bookings/route.ts", "src/app/api/payments/booking-intent/route.ts"]) {
    const src = read(file);
    assert.match(src, /createBookingWithinPlan\(admin, /, file);
    assert.ok(!/admin\.rpc\("create_booking"/.test(src), `${file}: no uncapped create`);
    assert.match(src, /planLimitReached\) \{\s*return NextResponse\.json\(\{ error: t\("bookings\.planLimitReached"/, file);
  }
  const server = read("src/lib/bookingServer.ts");
  assert.match(server, /rpc\("create_booking_capped"/);
  assert.match(server, /p_pending_ttl_ms: PENDING_PAYMENT_TTL_MS/);
});

test("L3: a business or its staff cannot book themselves as a customer at their own business", () => {
  const src = read("src/app/api/bookings/route.ts");
  assert.match(src, /requestedCustomerId === user\.uid && \(businessId === user\.uid \|\| \(user\.role === "staff" && String\(user\.profile\.businessId \|\| ""\) === businessId\)\)/);
  for (const key of ["bookings.ownBusiness", "bookings.promotionCustomerLimit"]) assert.ok(apiMessages.en[key] && apiMessages.tr[key], key);
});
