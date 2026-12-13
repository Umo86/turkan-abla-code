import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  bucketRows,
  entitledPlan,
  londonDayKey,
  londonMonthKey,
  msOf,
  planMonthlyProxyMinor,
  rangeWindow,
  smsSeriesFromRows,
  toRangeKey,
} from "../src/lib/adminStats.ts";

// ---------------------------------------------------------------------------
// London bucketing. THE invariant of the stats route: bucket keys are
// Europe/London wall-clock, agreeing with londonTime.ts and the
// sms_allowance_month_start() month-boundary convention from migration 0019.
// ---------------------------------------------------------------------------

test("a BST evening buckets to the NEXT London day and month", () => {
  // 23:30 UTC on 30 June is 00:30 on 1 July in London (BST, UTC+1).
  const ms = Date.UTC(2026, 5, 30, 23, 30);
  assert.equal(londonDayKey(ms), "2026-07-01");
  assert.equal(londonMonthKey(ms), "2026-07");
});

test("a winter evening stays on the same day - London is UTC then", () => {
  const ms = Date.UTC(2026, 0, 15, 23, 30);
  assert.equal(londonDayKey(ms), "2026-01-15");
  assert.equal(londonMonthKey(ms), "2026-01");
});

test("range keys validate, and anything else falls back to 30d", () => {
  assert.equal(toRangeKey("7d"), "7d");
  assert.equal(toRangeKey("30d"), "30d");
  assert.equal(toRangeKey("90d"), "90d");
  assert.equal(toRangeKey("12m"), "12m");
  assert.equal(toRangeKey("365d"), "30d");
  assert.equal(toRangeKey(null), "30d");
  assert.equal(toRangeKey(undefined), "30d");
  assert.equal(toRangeKey(""), "30d");
});

test("7d window: seven day keys ending today, starting at London midnight", () => {
  const now = Date.UTC(2026, 7, 7, 10, 0); // 7 Aug 2026, BST
  const window = rangeWindow("7d", now);
  assert.equal(window.buckets, "day");
  assert.equal(window.bucketKeys.length, 7);
  assert.equal(window.bucketKeys[0], "2026-08-01");
  assert.equal(window.bucketKeys[6], "2026-08-07");
  // startMs is exactly London midnight of the first bucket: one millisecond
  // earlier belongs to the previous day. This is the DST-sensitive boundary -
  // a UTC-midnight start would be an hour late all summer.
  assert.equal(londonDayKey(window.startMs), "2026-08-01");
  assert.equal(londonDayKey(window.startMs - 1), "2026-07-31");
  // endMs is exclusive: midnight after the last bucket.
  assert.equal(londonDayKey(window.endMs), "2026-08-08");
  assert.equal(londonDayKey(window.endMs - 1), "2026-08-07");
});

test("30d and 90d windows have the right number of day keys", () => {
  const now = Date.UTC(2026, 7, 7, 10, 0);
  assert.equal(rangeWindow("30d", now).bucketKeys.length, 30);
  assert.equal(rangeWindow("90d", now).bucketKeys.length, 90);
});

test("12m window: twelve zero-filled month keys ending in the current London month", () => {
  const now = Date.UTC(2026, 7, 7, 10, 0);
  const window = rangeWindow("12m", now);
  assert.equal(window.buckets, "month");
  assert.equal(window.bucketKeys.length, 12);
  assert.equal(window.bucketKeys[0], "2025-09");
  assert.equal(window.bucketKeys[11], "2026-08");
  // Month boundary agrees with the sms_allowance_month_start() convention:
  // the window starts at LONDON midnight on the 1st, so the last instant
  // before startMs is still the previous month in London.
  assert.equal(londonMonthKey(window.startMs), "2025-09");
  assert.equal(londonMonthKey(window.startMs - 1), "2025-08");
  assert.equal(londonMonthKey(window.endMs), "2026-09");
  assert.equal(londonMonthKey(window.endMs - 1), "2026-08");
});

test("12m window crosses a year boundary correctly", () => {
  const window = rangeWindow("12m", Date.UTC(2026, 1, 10, 12, 0)); // Feb 2026
  assert.equal(window.bucketKeys[0], "2025-03");
  assert.equal(window.bucketKeys[11], "2026-02");
});

// ---------------------------------------------------------------------------
// Timestamp funnel: bigint epoch-ms vs timestamptz strings.
// ---------------------------------------------------------------------------

test("msOf handles epoch-ms numbers, digit strings and ISO timestamps", () => {
  assert.equal(msOf(1754521200000), 1754521200000);
  assert.equal(msOf("1754521200000"), 1754521200000);
  assert.equal(msOf("2026-08-07T10:00:00+00:00"), Date.UTC(2026, 7, 7, 10, 0));
  assert.ok(Number.isNaN(msOf(null)));
  assert.ok(Number.isNaN(msOf("not a date")));
});

// ---------------------------------------------------------------------------
// Generic bucketing.
// ---------------------------------------------------------------------------

test("bucketRows zero-fills empty buckets and drops rows outside the skeleton", () => {
  const keys = ["2026-08-01", "2026-08-02", "2026-08-03"];
  const rows = [
    { day: "2026-08-02", n: 2 },
    { day: "2026-08-02", n: 3 },
    { day: "2026-07-31", n: 100 }, // outside the window skeleton - dropped
  ];
  const series = bucketRows(
    rows,
    keys,
    (row) => row.day,
    () => ({ total: 0 }),
    (acc, row) => {
      acc.total += row.n;
    }
  );
  assert.deepEqual(series, [
    { key: "2026-08-01", total: 0 },
    { key: "2026-08-02", total: 5 },
    { key: "2026-08-03", total: 0 },
  ]);
});

// ---------------------------------------------------------------------------
// SMS sends series: allowance_refund rows SUBTRACT, matching the
// sms_allowance_used() semantics; balance movements are not sends.
// ---------------------------------------------------------------------------

test("SMS series counts sends and refunds subtract; grants and purchases are ignored", () => {
  const day = (h) => Date.UTC(2026, 0, 15, h); // winter: London == UTC
  const rows = [
    { created_at: new Date(day(9)).toISOString(), reason: "allowance", delta: 0 },
    { created_at: new Date(day(10)).toISOString(), reason: "allowance", delta: 0 },
    { created_at: new Date(day(11)).toISOString(), reason: "allowance_refund", delta: 0 },
    { created_at: new Date(day(12)).toISOString(), reason: "reminder", delta: -1 },
    { created_at: new Date(day(13)).toISOString(), reason: "manual_reminder", delta: -1 },
    { created_at: new Date(day(14)).toISOString(), reason: "grant", delta: 25 },
    { created_at: new Date(day(15)).toISOString(), reason: "purchase", delta: 100 },
    { created_at: new Date(day(16)).toISOString(), reason: "adjustment", delta: -10 },
  ];
  const series = smsSeriesFromRows(rows, ["2026-01-15"], londonDayKey);
  assert.deepEqual(series, [{ key: "2026-01-15", allowance: 1, credit: 2 }]);
});

// ---------------------------------------------------------------------------
// Entitlement classifier - MUST agree with resolveBusinessPlan(): an expiry
// date wins when present, otherwise the Stripe status decides; fails closed.
// ---------------------------------------------------------------------------

test("expired plan_expires_at means free, whatever the status says", () => {
  const now = Date.UTC(2026, 7, 7);
  const row = { plan_id: "small", status: "active", plan_expires_at: "2026-01-01T00:00:00Z" };
  assert.equal(entitledPlan(row, now), "free");
});

test("a future expiry wins regardless of status (annual plans have no Stripe status)", () => {
  const now = Date.UTC(2026, 7, 7);
  const row = { plan_id: "big", status: "canceled", plan_expires_at: "2027-08-07T00:00:00Z" };
  assert.equal(entitledPlan(row, now), "big");
});

test("no expiry: entitled statuses keep the plan, anything else is free", () => {
  const now = Date.UTC(2026, 7, 7);
  assert.equal(entitledPlan({ plan_id: "small", status: "active", plan_expires_at: null }, now), "small");
  assert.equal(entitledPlan({ plan_id: "small", status: "trialing", plan_expires_at: null }, now), "small");
  assert.equal(entitledPlan({ plan_id: "small", status: "canceled", plan_expires_at: null }, now), "free");
  assert.equal(entitledPlan({ plan_id: "small", status: "past_due", plan_expires_at: null }, now), "free");
  assert.equal(entitledPlan({ plan_id: "small", status: null, plan_expires_at: null }, now), "free");
});

test("unknown plan ids fail closed to free", () => {
  const now = Date.UTC(2026, 7, 7);
  assert.equal(entitledPlan({ plan_id: "enterprise", status: "active", plan_expires_at: null }, now), "free");
  assert.equal(entitledPlan({ plan_id: null, status: "active", plan_expires_at: null }, now), "free");
});

// ---------------------------------------------------------------------------
// MRR proxy: monthly at face value, annual at a twelfth.
// ---------------------------------------------------------------------------

test("MRR proxy counts annual plans at a twelfth of the annual price", () => {
  assert.equal(planMonthlyProxyMinor("small", "monthly"), 2000);
  assert.equal(planMonthlyProxyMinor("small", "annual"), Math.round(20000 / 12)); // 1667
  assert.equal(planMonthlyProxyMinor("big", "monthly"), 3500);
  assert.equal(planMonthlyProxyMinor("big", "annual"), Math.round(30000 / 12)); // 2500
  assert.equal(planMonthlyProxyMinor("free", "monthly"), 0);
  assert.equal(planMonthlyProxyMinor("small", null), 2000, "missing interval counts as monthly");
});

// ---------------------------------------------------------------------------
// Source pins on the route, in the style of tests/security.test.mjs: the
// auth chain, range validation, and London bucketing are invariants.
// ---------------------------------------------------------------------------

const routeSource = await readFile(
  new URL("../src/app/api/admin/stats/route.ts", import.meta.url),
  "utf8"
);

test("stats route requires App Check AND admin before any work", () => {
  assert.match(routeSource, /requireAppCheck\(/);
  assert.match(routeSource, /requireAdmin\(/);
});

test("stats route validates the range param through toRangeKey", () => {
  assert.match(routeSource, /toRangeKey\(/);
  assert.match(routeSource, /rangeWindow\(/);
});

test("stats route buckets in Europe/London, never raw UTC", () => {
  // The London helpers must be what produces bucket keys...
  assert.match(routeSource, /londonDayKey/);
  assert.match(routeSource, /londonMonthKey/);
  assert.match(routeSource, /from "@\/lib\/adminStats"/);
  // ...and no hand-rolled UTC bucketing may sneak back in. toISOString is
  // only allowed for FILTER bounds (timestamptz comparisons), never sliced
  // into a bucket key, and getUTC* date parts must not appear at all.
  assert.doesNotMatch(routeSource, /toISOString\(\)\.slice\(/);
  assert.doesNotMatch(routeSource, /getUTCFullYear|getUTCMonth|getUTCDate/);
});

test("stats route caps every windowed fetch", () => {
  assert.match(routeSource, /const ROW_CAP = 20000/);
  const caps = routeSource.match(/\.limit\(ROW_CAP\)/g) || [];
  assert.ok(caps.length >= 5, "each of the five windowed queries must carry the row cap");
});

test("stats route labels the MRR figure as a proxy/estimate", () => {
  assert.match(routeSource, /mrrProxyMinor/);
  assert.match(routeSource, /PROXY|estimate/i);
});
