import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// ---------------------------------------------------------------------------
// Pure validation: src/lib/adminPlanAssign.ts is dependency-free on purpose so
// the plan route's gatekeeping is testable without a server.
// ---------------------------------------------------------------------------
const { validatePlanAssignment } = await import("../src/lib/adminPlanAssign.ts");

const NOW = Date.parse("2026-08-07T12:00:00Z");

test("a well-formed paid assignment produces exactly the three plan columns", () => {
  const result = validatePlanAssignment(
    { businessId: "b-1", planId: "small", planInterval: "monthly", planExpiresAt: "2027-08-06" },
    NOW
  );
  assert.equal(result.ok, true);
  assert.equal(result.businessId, "b-1");
  assert.equal(result.force, false);
  assert.deepEqual(Object.keys(result.patch).sort(), ["plan_expires_at", "plan_id", "plan_interval"]);
  assert.equal(result.patch.plan_id, "small");
  assert.equal(result.patch.plan_interval, "monthly");
  assert.equal(result.patch.plan_expires_at, new Date(Date.parse("2027-08-06")).toISOString());
});

test("the patch can never contain a stripe_ column", () => {
  // Even a hostile body trying to smuggle Stripe columns through is ignored:
  // the patch is constructed, not merged.
  const result = validatePlanAssignment(
    {
      businessId: "b-1",
      planId: "big",
      planInterval: "annual",
      stripe_subscription_id: "sub_123",
      stripeSubscriptionId: "sub_123",
      status: "canceled",
    },
    NOW
  );
  assert.equal(result.ok, true);
  const allowed = new Set(["plan_id", "plan_interval", "plan_expires_at"]);
  for (const key of Object.keys(result.patch)) {
    assert.ok(allowed.has(key), `unexpected patch key ${key}`);
    assert.doesNotMatch(key, /^stripe_/);
  }
});

test("unknown plan ids are rejected, not normalised to free", () => {
  // toPlanId("gold") would quietly say "free" - the validator must refuse
  // instead of silently downgrading.
  for (const planId of ["gold", "Small", "Big", "BIG", 3, null, undefined, ""]) {
    const result = validatePlanAssignment({ businessId: "b-1", planId }, NOW);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "invalid_plan");
  }
});

test("force must be literal boolean true - the string 'true' is not force", () => {
  const stringForce = validatePlanAssignment(
    { businessId: "b-1", planId: "small", planInterval: "monthly", force: "true" },
    NOW
  );
  assert.equal(stringForce.ok, true);
  assert.equal(stringForce.force, false, "a JSON string 'true' must not bypass the 409 guard");

  const numberForce = validatePlanAssignment(
    { businessId: "b-1", planId: "small", planInterval: "monthly", force: 1 },
    NOW
  );
  assert.equal(numberForce.ok, true);
  assert.equal(numberForce.force, false);
});

test("non-string expiry shapes are refused, not coerced", () => {
  for (const planExpiresAt of [1893456000000, true, { $gt: 0 }, ["2030-01-01"]]) {
    const result = validatePlanAssignment(
      { businessId: "b-1", planId: "big", planInterval: "annual", planExpiresAt },
      NOW
    );
    assert.equal(result.ok, false, `expiry ${JSON.stringify(planExpiresAt)} must be refused`);
    assert.equal(result.reason, "invalid_expiry");
  }
});

test("a paid plan requires an interval; free does not", () => {
  const missing = validatePlanAssignment({ businessId: "b-1", planId: "small" }, NOW);
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, "interval_required");

  const wrong = validatePlanAssignment({ businessId: "b-1", planId: "small", planInterval: "weekly" }, NOW);
  assert.equal(wrong.ok, false);
  assert.equal(wrong.reason, "invalid_interval");

  const free = validatePlanAssignment({ businessId: "b-1", planId: "free" }, NOW);
  assert.equal(free.ok, true);
});

test("downgrading to free clears interval and expiry", () => {
  const result = validatePlanAssignment(
    { businessId: "b-1", planId: "free", planInterval: "monthly", planExpiresAt: "2030-01-01" },
    NOW
  );
  assert.equal(result.ok, true);
  assert.equal(result.patch.plan_id, "free");
  assert.equal(result.patch.plan_interval, null);
  assert.equal(result.patch.plan_expires_at, null);
});

test("expiry must parse and lie in the future; empty means open-ended", () => {
  const past = validatePlanAssignment(
    { businessId: "b-1", planId: "big", planInterval: "annual", planExpiresAt: "2020-01-01" },
    NOW
  );
  assert.equal(past.ok, false);
  assert.equal(past.reason, "expiry_in_past");

  const garbage = validatePlanAssignment(
    { businessId: "b-1", planId: "big", planInterval: "annual", planExpiresAt: "not-a-date" },
    NOW
  );
  assert.equal(garbage.ok, false);
  assert.equal(garbage.reason, "invalid_expiry");

  const open = validatePlanAssignment({ businessId: "b-1", planId: "big", planInterval: "annual" }, NOW);
  assert.equal(open.ok, true);
  assert.equal(open.patch.plan_expires_at, null);
});

test("missing businessId is refused and force passes through", () => {
  const missing = validatePlanAssignment({ planId: "small", planInterval: "monthly" }, NOW);
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, "missing_business");

  const forced = validatePlanAssignment(
    { businessId: "b-1", planId: "small", planInterval: "monthly", force: true },
    NOW
  );
  assert.equal(forced.ok, true);
  assert.equal(forced.force, true);

  // Anything that is not literal true is not force.
  const notForced = validatePlanAssignment(
    { businessId: "b-1", planId: "small", planInterval: "monthly", force: "yes" },
    NOW
  );
  assert.equal(notForced.ok, true);
  assert.equal(notForced.force, false);
});

// ---------------------------------------------------------------------------
// Source pins (style of tests/security.test.mjs): the invariants the new admin
// surface promises, pinned against the route source.
// ---------------------------------------------------------------------------
const planRoute = await readFile(new URL("../src/app/api/admin/plan/route.ts", import.meta.url), "utf8");
const smsRoute = await readFile(new URL("../src/app/api/admin/sms/route.ts", import.meta.url), "utf8");
const placementsRoute = await readFile(new URL("../src/app/api/admin/placements/route.ts", import.meta.url), "utf8");
const opsRoute = await readFile(new URL("../src/app/api/admin/ops/route.ts", import.meta.url), "utf8");
const usersRoute = await readFile(new URL("../src/app/api/admin/users/route.ts", import.meta.url), "utf8");
const adjustMigration = await readFile(new URL("../supabase/migrations/0021_admin_sms_adjust.sql", import.meta.url), "utf8");

test("every new admin route is behind requireAppCheck and requireAdmin", () => {
  for (const [name, src] of [
    ["plan", planRoute],
    ["sms", smsRoute],
    ["placements", placementsRoute],
    ["ops", opsRoute],
  ]) {
    assert.match(src, /requireAppCheck\(/, `${name} route must call requireAppCheck`);
    assert.match(src, /requireAdmin\(/, `${name} route must call requireAdmin`);
  }
});

test("every mutating admin route writes an audit entry", () => {
  assert.match(planRoute, /writeAdminAudit\(/);
  assert.match(planRoute, /"plan\.assign"/);
  assert.match(smsRoute, /writeAdminAudit\(/);
  assert.match(smsRoute, /"sms\.adjust"/);
  assert.match(placementsRoute, /writeAdminAudit\(/);
  assert.match(placementsRoute, /"placement\.cancel"/);
  assert.match(opsRoute, /writeAdminAudit\(/);
  assert.match(opsRoute, /"cron\.trigger"/);
});

test("the plan route is the documented stopgap and never writes stripe_ columns", () => {
  assert.match(planRoute, /STOPGAP/);
  // No object literal in this file may carry a stripe_* KEY. Reading
  // stripe_subscription_id (selects, guards) is fine; writing it is not.
  assert.doesNotMatch(planRoute, /stripe_[a-z_]+\s*:/);
});

test("a manual paid assignment revives a dead status so the grant actually entitles", () => {
  // vendor_subscriptions.status defaults to 'incomplete' (0009), and a lapsed
  // Stripe subscription leaves 'canceled' / 'past_due'. An open-ended manual
  // plan is judged by status, so the update path must set it back to 'active'
  // for non-live rows - otherwise plan_id says 'small' while
  // resolveBusinessPlan still answers 'free'.
  assert.match(planRoute, /rowIsLive/);
  assert.match(planRoute, /!rowIsLive && check\.patch\.plan_id !== "free" \? \{ status: "active" \}/);
});

test("the plan list reports the ENTITLED tier alongside the stored row", () => {
  // An expired or dead-status row still holds plan_id 'small'; the list must
  // carry what the row actually grants so the admin UI cannot show a paid
  // badge the feature gates would deny.
  assert.match(planRoute, /entitledPlan\(row\)/);
});

test("sms adjustments go through the RPCs, never inline arithmetic, and refuse delta 0", () => {
  assert.match(smsRoute, /add_sms_credits|addSmsCredits\(/);
  assert.match(smsRoute, /adjust_sms_credits/);
  assert.match(smsRoute, /delta === 0/);
  // The route must not do balance maths itself - the RPC owns the lock.
  assert.doesNotMatch(smsRoute, /balance\s*[+-]=\s*delta/);
});

test("placement cancel is honest about refunds staying in the Stripe dashboard", () => {
  assert.match(placementsRoute, /Stripe\s*(\r?\n\s*\*\s*)?dashboard/i);
  assert.match(placementsRoute, /admin_cancel/);
  assert.match(placementsRoute, /"refunded"/);
});

test("the ops trigger authenticates with CRON_SECRET, like the scheduler", () => {
  assert.match(opsRoute, /CRON_SECRET/);
  assert.match(opsRoute, /Bearer \$\{secret\}/);
});

test("the dead free/solo/business/multi plan enum is gone from the users route", () => {
  assert.doesNotMatch(usersRoute, /"solo"/);
  assert.doesNotMatch(usersRoute, /updates\.plan/);
});

test("migration 0021 is atomic, floor-checked and service-role only", () => {
  assert.match(adjustMigration, /for update/);
  assert.match(adjustMigration, /\+ p_delta < 0/);
  assert.match(adjustMigration, /'adjustment'/);
  assert.match(adjustMigration, /revoke all on function public\.adjust_sms_credits/);
  assert.match(adjustMigration, /from public, anon, authenticated/);
  assert.match(adjustMigration, /comment on function public\.adjust_sms_credits/);
});
