import test from "node:test";
import assert from "node:assert/strict";

const {
  PLANS,
  annualMonthsFree,
  bookingLimit,
  canCreateOffers,
  canFeatureOffers,
  canUseSms,
  canUseStore,
  clampOfferDays,
  isOverBookingLimit,
  isOverOfferQuota,
  isOverStaffLimit,
  nextPlanUp,
  PAID_PLAN_TRIAL_MONTHS,
  priceMinorFor,
  staffLimit,
  toPlanId,
  trialEndUnix,
} = await import("../src/lib/plans.ts");

// Every cell of the agreed pricing table, pinned. If a limit changes here the
// marketing copy, the dashboard gate and the server check all move together -
// they all read this module.
//
//            Free            Small (£20/£200)      Big (£35/£300)
// bookings   50/month        unlimited             unlimited
// commission none            none                  none   (5 Dec 2026)
// trial      -               2 months (first paid plan only)
// staff      5               5                     unlimited
// store      no              yes                   yes
// offers     none            5/mo, 7 days          unlimited, 30 days
// featured   no              no                    yes

test("prices match the published plans", () => {
  assert.equal(priceMinorFor("free", "monthly"), 0);
  assert.equal(priceMinorFor("small", "monthly"), 2000);
  assert.equal(priceMinorFor("small", "annual"), 20000);
  assert.equal(priceMinorFor("big", "monthly"), 3500);
  assert.equal(priceMinorFor("big", "annual"), 30000);
});

test("the annual saving is what the copy claims", () => {
  // £20 x 12 = £240 vs £200 -> 2 months free. £35 x 12 = £420 vs £300 -> ~3.
  assert.equal(annualMonthsFree("small"), 2);
  assert.equal(annualMonthsFree("big"), 3);
  assert.equal(annualMonthsFree("free"), 0);
});

test("booking limits", () => {
  assert.equal(bookingLimit("free"), 50);
  assert.equal(bookingLimit("small"), null, "paid plans are unlimited");
  assert.equal(bookingLimit("big"), null);

  assert.equal(isOverBookingLimit("free", 49), false, "49 used - the 50th is allowed");
  assert.equal(isOverBookingLimit("free", 50), true, "50 used - the 51st is refused");
  assert.equal(isOverBookingLimit("small", 5000), false, "unlimited never blocks");
});

test("staff limits", () => {
  assert.equal(staffLimit("free"), 5);
  assert.equal(staffLimit("small"), 5);
  assert.equal(staffLimit("big"), null);

  assert.equal(isOverStaffLimit("free", 4), false);
  assert.equal(isOverStaffLimit("free", 5), true, "the 6th is refused");
  assert.equal(isOverStaffLimit("small", 5), true);
  assert.equal(isOverStaffLimit("big", 500), false);
});

test("no plan carries a commission rate (owner decision, 5 Dec 2026)", () => {
  for (const plan of Object.values(PLANS)) {
    assert.equal("commission" in plan, false, `${plan.id} has no commission`);
  }
});

test("two months free on Silver and Gold: the trial ends on the same day two calendar months later", () => {
  assert.equal(PAID_PLAN_TRIAL_MONTHS, 2);
  const at = (iso) => Math.floor(Date.parse(iso) / 1000);
  assert.equal(trialEndUnix(Date.parse("2026-12-05T10:30:00Z")), at("2027-02-05T10:30:00Z"));
  // Clamped to the last day of a shorter month.
  assert.equal(trialEndUnix(Date.parse("2026-12-31T08:00:00Z")), at("2027-02-28T08:00:00Z"));
  assert.equal(trialEndUnix(Date.parse("2027-12-31T08:00:00Z")), at("2028-02-29T08:00:00Z"), "leap year");
  assert.equal(trialEndUnix(Date.parse("2026-11-30T00:00:00Z")), at("2027-01-30T00:00:00Z"), "across the year end");
  // Stripe requires a trial end at least 48 hours away; two months always is.
  const now = Date.now();
  assert.ok(trialEndUnix(now) - Math.floor(now / 1000) > 48 * 3600);
});

test("the store is a paid feature", () => {
  assert.equal(canUseStore("free"), false);
  assert.equal(canUseStore("small"), true);
  assert.equal(canUseStore("big"), true);
});

test("SMS reminders are gated to paid plans", () => {
  assert.equal(canUseSms("free"), false);
  assert.equal(canUseSms("small"), true);
  assert.equal(canUseSms("big"), true);
});

test("offer quotas and durations", () => {
  assert.equal(canCreateOffers("free"), false, "free gets no offers at all");
  assert.equal(canCreateOffers("small"), true);
  assert.equal(canCreateOffers("big"), true);

  assert.equal(isOverOfferQuota("small", 4), false);
  assert.equal(isOverOfferQuota("small", 5), true, "6th offer in a month is refused");
  assert.equal(isOverOfferQuota("big", 999), false, "big is unlimited");

  // Duration is clamped, never rejected - asking for a month on Small gives
  // a week rather than an error.
  assert.equal(clampOfferDays("small", 30), 7);
  assert.equal(clampOfferDays("small", 3), 3, "shorter than the max is honoured");
  assert.equal(clampOfferDays("big", 30), 30);
  assert.equal(clampOfferDays("big", 90), 30);
  assert.equal(clampOfferDays("free", 7), 0, "free cannot run an offer at all");
  assert.equal(clampOfferDays("small", 0), 7, "a nonsense length falls back to the max");
});

test("featured placement is Big-only, and no plan advertises Klarna instalments", () => {
  assert.equal(canFeatureOffers("free"), false);
  assert.equal(canFeatureOffers("small"), false);
  assert.equal(canFeatureOffers("big"), true);
  // Owner decision 2026-11: the "pay yearly in 3 Klarna instalments" perk is
  // gone. The field itself is removed so nothing can render it again.
  for (const plan of Object.values(PLANS)) assert.equal("klarnaInstalments" in plan, false);
});

test("an unknown or missing plan is treated as Free, never as paid", () => {
  // A typo, a null column or a tampered value must not unlock paid features.
  for (const bad of [null, undefined, "", "enterprise", "BIG", 42, {}]) {
    assert.equal(toPlanId(bad), "free", `${JSON.stringify(bad)} should fall back to free`);
    assert.equal(canUseStore(bad), false);
    assert.equal(bookingLimit(bad), 50);
  }
});

test("upgrade path is free -> small -> big", () => {
  assert.equal(nextPlanUp("free"), "small");
  assert.equal(nextPlanUp("small"), "big");
  assert.equal(nextPlanUp("big"), null, "nothing above big");
});

test("every plan is fully specified", () => {
  for (const id of ["free", "small", "big"]) {
    const plan = PLANS[id];
    assert.ok(plan, `${id} missing`);
    assert.equal(plan.id, id);
    assert.ok(plan.name.length > 0);
    assert.ok(Number.isInteger(plan.monthlyMinor) && plan.monthlyMinor >= 0);
    assert.ok(Number.isInteger(plan.annualMinor) && plan.annualMinor >= 0);
  }
});
