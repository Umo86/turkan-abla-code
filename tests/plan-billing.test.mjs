import test from "node:test";
import assert from "node:assert/strict";

const {
  planForPriceId,
  planPriceIdFor,
  priceMatchesPlan,
  planPatchFromSubscription,
  parsePaidPlan,
  parsePlanInterval,
  PLAN_SUBSCRIPTION_PURPOSE,
} = await import("../src/lib/planBilling.ts");
const { PLANS } = await import("../src/lib/plans.ts");

const env = {
  STRIPE_PRICE_SMALL_MONTHLY: "price_sm",
  STRIPE_PRICE_SMALL_ANNUAL: "price_sa",
  STRIPE_PRICE_BIG_MONTHLY: "price_bm",
  STRIPE_PRICE_BIG_ANNUAL: "price_ba",
};

const stripePrice = (amount, interval, currency = "gbp", extra = {}) => ({
  active: true,
  currency,
  unit_amount: amount,
  recurring: { interval, interval_count: 1 },
  ...extra,
});

test("price ids map both ways", () => {
  assert.equal(planPriceIdFor("small", "monthly", env), "price_sm");
  assert.equal(planPriceIdFor("big", "annual", env), "price_ba");
  assert.deepEqual(planForPriceId("price_ba", env), { planId: "big", interval: "annual" });
  assert.equal(planForPriceId("price_unknown", env), null);
  assert.equal(planForPriceId("", env), null);
  assert.equal(planPriceIdFor("small", "monthly", {}), "");
  assert.equal(PLAN_SUBSCRIPTION_PURPOSE, "plan_subscription");
});

test("a Stripe price must match plans.ts exactly: GBP, amount, interval", () => {
  assert.equal(priceMatchesPlan(stripePrice(PLANS.small.monthlyMinor, "month"), "small", "monthly"), true);
  assert.equal(priceMatchesPlan(stripePrice(PLANS.small.annualMinor, "year"), "small", "annual"), true);
  assert.equal(priceMatchesPlan(stripePrice(PLANS.big.monthlyMinor, "month"), "big", "monthly"), true);
  assert.equal(priceMatchesPlan(stripePrice(PLANS.big.annualMinor, "year"), "big", "annual"), true);
  // wrong amount, currency, interval, count, inactive
  assert.equal(priceMatchesPlan(stripePrice(PLANS.small.monthlyMinor + 1, "month"), "small", "monthly"), false);
  assert.equal(priceMatchesPlan(stripePrice(PLANS.small.monthlyMinor, "month", "eur"), "small", "monthly"), false);
  assert.equal(priceMatchesPlan(stripePrice(PLANS.small.monthlyMinor, "year"), "small", "monthly"), false);
  assert.equal(
    priceMatchesPlan({ ...stripePrice(PLANS.small.monthlyMinor, "month"), recurring: { interval: "month", interval_count: 3 } }, "small", "monthly"),
    false
  );
  assert.equal(priceMatchesPlan(stripePrice(PLANS.small.monthlyMinor, "month", "gbp", { active: false }), "small", "monthly"), false);
  // the Small price is not a valid Big price
  assert.equal(priceMatchesPlan(stripePrice(PLANS.small.monthlyMinor, "month"), "big", "monthly"), false);
  assert.equal(priceMatchesPlan(null, "small", "monthly"), false);
});

test("webhook mapping: live plan subscription writes plan and interval, clears expiry", () => {
  const patch = planPatchFromSubscription({ subscriptionId: "sub_1", status: "active", priceIds: ["price_bm"] }, env, null);
  assert.deepEqual(patch, { plan_id: "big", plan_interval: "monthly", plan_expires_at: null });
  // portal plan change maps to the new price
  assert.deepEqual(
    planPatchFromSubscription({ subscriptionId: "sub_1", status: "active", priceIds: ["price_sa"] }, env, { stripe_subscription_id: "sub_1" }),
    { plan_id: "small", plan_interval: "annual", plan_expires_at: null }
  );
  // past_due keeps the plan id; resolveBusinessPlan treats the status as Free
  assert.equal(
    planPatchFromSubscription({ subscriptionId: "sub_1", status: "past_due", priceIds: ["price_sm"] }, env, null)?.plan_id,
    "small"
  );
});

test("webhook mapping: non-plan subscriptions never touch the plan columns", () => {
  assert.equal(planPatchFromSubscription({ subscriptionId: "sub_tr", status: "active", priceIds: ["price_tr_base"] }, env, null), null);
  assert.equal(planPatchFromSubscription({ subscriptionId: "sub_tr", status: "canceled", priceIds: ["price_seat"] }, env, null), null);
});

test("webhook mapping: cancel/expiry downgrades to Free, respecting admin overrides", () => {
  const now = Date.parse("2026-11-15T00:00:00Z");
  const ended = (status, existing) =>
    planPatchFromSubscription({ subscriptionId: "sub_1", status, priceIds: ["price_sm"] }, env, existing, now);
  const free = { plan_id: "free", plan_interval: null, plan_expires_at: null };
  assert.deepEqual(ended("canceled", { stripe_subscription_id: "sub_1", plan_id: "small" }), free);
  assert.deepEqual(ended("incomplete_expired", { stripe_subscription_id: null, plan_id: "small" }), free);
  // a different subscription is tracked now: leave it alone
  assert.equal(ended("canceled", { stripe_subscription_id: "sub_2", plan_id: "big" }), null);
  // an admin fixed-term grant still running: respected
  assert.equal(ended("canceled", { stripe_subscription_id: null, plan_id: "big", plan_expires_at: "2027-01-01T00:00:00Z" }), null);
  // an expired admin grant does not block the downgrade
  assert.deepEqual(ended("canceled", { stripe_subscription_id: null, plan_id: "big", plan_expires_at: "2026-01-01T00:00:00Z" }), free);
});

test("request parsing only accepts paid plans and known intervals", () => {
  assert.equal(parsePaidPlan("small"), "small");
  assert.equal(parsePaidPlan("free"), null);
  assert.equal(parsePaidPlan("Big"), null);
  assert.equal(parsePlanInterval("annual"), "annual");
  assert.equal(parsePlanInterval("weekly"), null);
});
