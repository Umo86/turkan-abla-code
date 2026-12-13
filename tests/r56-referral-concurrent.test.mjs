// r56 R8: two of the referred customer's bookings completed at the same
// moment pay the referral bonus exactly once (before: never), and S5's
// "never twice" still holds.
import test from "node:test";
import assert from "node:assert/strict";
import { awardReferralBonusOnCompletion, REFERRAL_BONUS_POINTS } from "../src/lib/referralBonus.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A tiny in-memory stand-in for the Supabase admin client. Every await
 * yields, so concurrent calls interleave like real requests; the conditional
 * update is atomic, as in Postgres. */
function fakeAdmin({ completed = 2, referrerVerified = true, failAwards = 0 } = {}) {
  const profiles = new Map([
    ["cust", { id: "cust", referred_by_code: "REF1", extra: { referralRewardClaimed: false } }],
    ["ref", { id: "ref", email_verified: referrerVerified, extra: { referralCode: "REF1" } }],
  ]);
  const awards = [];
  let awardFailures = failAwards;
  const getPath = (row, path) => {
    if (path.startsWith("extra->>")) {
      const v = row.extra?.[path.slice(8)];
      return v === undefined ? undefined : String(v);
    }
    return row[path];
  };
  const from = (table) => {
    const filters = [];
    let update = null;
    let countMode = false;
    const run = async () => {
      await tick();
      if (table === "bookings") return { count: countMode ? completed : null, data: null, error: null };
      const rows = [...profiles.values()].filter((row) => filters.every(([path, value]) => getPath(row, path) === (typeof value === "boolean" ? value : String(value))));
      if (update) {
        // Atomic: filter and write in one step.
        for (const row of rows) Object.assign(row, structuredClone(update));
        return { data: rows.map((row) => ({ id: row.id })), error: null };
      }
      return { data: structuredClone(rows), error: null };
    };
    const builder = {
      select(_cols, opts) { if (opts?.count) countMode = true; return builder; },
      update(values) { update = values; return builder; },
      eq(path, value) { filters.push([path, value]); return builder; },
      limit() { return builder; },
      async maybeSingle() { const r = await run(); return { data: r.data?.[0] ?? null, error: null }; },
      then(resolve, reject) { return run().then(resolve, reject); },
    };
    return builder;
  };
  const rpc = async (fn, args) => {
    await tick();
    if (awardFailures > 0) { awardFailures -= 1; return { error: { message: "rpc down" } }; }
    awards.push(args);
    return { error: null };
  };
  return { admin: { from, rpc }, awards, profiles };
}

const booking = { business_id: "biz", customer_id: "cust" };

test("R8: two different bookings completed at once pay the bonus exactly once", async () => {
  const { admin, awards, profiles } = fakeAdmin({ completed: 2 });
  const outcomes = await Promise.all([
    awardReferralBonusOnCompletion(admin, booking),
    awardReferralBonusOnCompletion(admin, booking),
  ]);
  assert.deepEqual(outcomes.sort(), ["lost_claim", "paid"]);
  assert.equal(awards.length, 2, "referrer and customer, once each");
  assert.deepEqual(awards.map((a) => a.p_customer).sort(), ["cust", "ref"]);
  assert.ok(awards.every((a) => a.p_points === REFERRAL_BONUS_POINTS));
  assert.equal(profiles.get("cust").extra.referralRewardClaimed, true);
});

test("S5 kept: three completions of the same first booking pay once", async () => {
  const { admin, awards } = fakeAdmin({ completed: 1 });
  await Promise.all([1, 2, 3].map(() => awardReferralBonusOnCompletion(admin, booking)));
  assert.equal(awards.length, 2);
});

test("a later completion after a paid bonus pays nothing", async () => {
  const { admin, awards } = fakeAdmin({ completed: 1 });
  assert.equal(await awardReferralBonusOnCompletion(admin, booking), "paid");
  assert.equal(await awardReferralBonusOnCompletion(admin, booking), "already_claimed");
  assert.equal(awards.length, 2);
});

test("both awards failing releases the claim, so a later completion pays", async () => {
  const { admin, awards, profiles } = fakeAdmin({ completed: 1, failAwards: 2 });
  await assert.rejects(awardReferralBonusOnCompletion(admin, booking));
  assert.equal(profiles.get("cust").extra.referralRewardClaimed, false);
  assert.equal(await awardReferralBonusOnCompletion(admin, booking), "paid");
  assert.equal(awards.length, 2);
});

test("an unverified referrer earns nothing and the claim stays open", async () => {
  const { admin, awards, profiles } = fakeAdmin({ referrerVerified: false });
  assert.equal(await awardReferralBonusOnCompletion(admin, booking), "no_referrer");
  assert.equal(awards.length, 0);
  assert.equal(profiles.get("cust").extra.referralRewardClaimed, false);
});

test("checker: a customer referred by their own code earns nothing", async () => {
  const { admin, awards, profiles } = fakeAdmin({ completed: 1 });
  profiles.delete("ref");
  const cust = profiles.get("cust");
  cust.email_verified = true;
  cust.extra.referralCode = "REF1";
  assert.equal(await awardReferralBonusOnCompletion(admin, booking), "no_referrer");
  assert.equal(awards.length, 0);
});
