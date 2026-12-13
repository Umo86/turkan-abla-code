// r52: business Overview restructure (today and money first) and the set-up
// checklist that only shows what is still to do.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  overviewBounds,
  bookingContribution,
  sumPeriod,
  toPeriod,
  monthSeries,
  hasEnoughMonthData,
  percentChange,
  compareMonths,
  buildOverviewSummary,
  periodWindows,
  londonDateOf,
  shiftMonthKey,
  monthStartMs,
  EMPTY_PERIOD,
} from "../src/lib/overviewMoney.ts";
import { OVERVIEW_SQL, overviewSqlParams, parseOverviewRow } from "../src/lib/overviewSql.ts";
import { setupView } from "../src/lib/setupView.ts";
import { londonSlotMillis } from "../src/lib/londonTime.ts";
import { businessOverviewMessages } from "../src/lib/i18n/messages/businessOverview.ts";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(root, p), "utf8");
const at = (date, time = "12:00") => londonSlotMillis(date, time);

// ---------------------------------------------------------------------------
// Period boundaries (London, Monday-Sunday)

test("bounds: today, Monday-Sunday week and calendar month in London time", () => {
  // Sunday 6 Dec 2026, 23:30 London (= 23:30 UTC in winter).
  const b = overviewBounds(Date.UTC(2026, 11, 6, 23, 30));
  assert.equal(b.today, "2026-12-06");
  assert.equal(b.todayStart, Date.UTC(2026, 11, 6));
  assert.equal(b.tomorrowStart, Date.UTC(2026, 11, 7));
  // Sunday belongs to the week that began on Monday 30 Nov.
  assert.equal(b.weekStart, Date.UTC(2026, 10, 30));
  assert.equal(b.weekEnd, Date.UTC(2026, 11, 7));
  assert.equal(b.monthStart, Date.UTC(2026, 11, 1));
  assert.equal(b.monthEnd, Date.UTC(2027, 0, 1));
  assert.equal(b.lastMonthKey, "2026-11");
  assert.equal(b.lastMonthPaceEnd, Date.UTC(2026, 10, 7));
  assert.deepEqual(b.monthKeys, ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  // The week starts in November: the query window must include it.
  assert.ok(b.rangeStart <= b.weekStart && b.rangeStart <= b.historyStart);
  assert.ok(b.rangeEnd >= b.monthEnd && b.rangeEnd >= b.weekEnd);
});

test("bounds: a Monday starts its own week; summer time is London, not UTC", () => {
  // 00:30 London on Monday 3 Aug 2026 is 23:30 UTC on Sunday 2 Aug.
  const now = Date.UTC(2026, 7, 2, 23, 30);
  assert.equal(londonDateOf(now), "2026-08-03");
  const b = overviewBounds(now);
  assert.equal(b.weekStart, Date.UTC(2026, 7, 2, 23, 0));
  assert.equal(b.todayStart, b.weekStart);
  assert.equal(b.monthStart, Date.UTC(2026, 6, 31, 23, 0));
});

test("bounds: last month's 'so far' window is capped at its length (31 Mar vs Feb)", () => {
  const b = overviewBounds(Date.UTC(2027, 2, 31, 10));
  assert.equal(b.dayOfMonth, 31);
  assert.equal(b.lastMonthKey, "2027-02");
  assert.equal(b.lastMonthPaceEnd, Date.UTC(2027, 2, 1));
  assert.equal(shiftMonthKey("2027-01", -1), "2026-12");
  assert.equal(shiftMonthKey("2026-12", 1), "2027-01");
  assert.equal(monthStartMs("2026-07"), Date.UTC(2026, 5, 30, 23));
});

// ---------------------------------------------------------------------------
// Money rules

test("money: completed is earned, booked/confirmed is still booked, cancelled and no-show are never expected", () => {
  assert.deepEqual(bookingContribution({ status: "completed", priceMinor: 4500 }), { earned: 4500, booked: 0, counted: true, completed: true });
  assert.deepEqual(bookingContribution({ status: "confirmed", priceMinor: 3000 }), { earned: 0, booked: 3000, counted: true, completed: false });
  assert.deepEqual(bookingContribution({ status: "booked", priceMinor: 3000 }), { earned: 0, booked: 3000, counted: true, completed: false });
  assert.deepEqual(bookingContribution({ status: "cancelled", priceMinor: 3000 }), { earned: 0, booked: 0, counted: false, completed: false });
  // A no-show fee counts only when it was actually charged (keptMinor).
  assert.deepEqual(bookingContribution({ status: "no_show", priceMinor: 3000, keptMinor: 0 }).earned, 0);
  assert.deepEqual(bookingContribution({ status: "no_show", priceMinor: 3000, keptMinor: 1000 }).earned, 1000);
  assert.deepEqual(bookingContribution({ status: "cancelled", priceMinor: 3000, keptMinor: 500 }).earned, 500);
});

test("money: today/week/month sums respect the boundaries; expected = earned + still booked", () => {
  const b = overviewBounds(at("2026-12-09", "13:00")); // Wednesday
  const rows = [
    { startMs: at("2026-12-09", "09:00"), status: "completed", priceMinor: 4000 },
    { startMs: at("2026-12-09", "15:00"), status: "confirmed", priceMinor: 2500 },
    { startMs: at("2026-12-09", "16:00"), status: "cancelled", priceMinor: 9900 },
    { startMs: at("2026-12-09", "17:00"), status: "no_show", priceMinor: 3000, keptMinor: 1500 },
    { startMs: at("2026-12-07", "00:00"), status: "completed", priceMinor: 1000 }, // Monday 00:00: in the week
    { startMs: at("2026-12-06", "23:59"), status: "completed", priceMinor: 7000 }, // Sunday before: not in the week
    { startMs: at("2026-12-13", "18:00"), status: "booked", priceMinor: 2000 }, // Sunday: in the week
    { startMs: at("2026-12-14", "09:00"), status: "booked", priceMinor: 5000 }, // next Monday: month only
    { startMs: at("2027-01-01", "00:00"), status: "booked", priceMinor: 8000 }, // next month: nowhere
  ];
  const today = sumPeriod(rows, b.todayStart, b.tomorrowStart);
  assert.deepEqual(today, { earnedMinor: 5500, bookedMinor: 2500, expectedMinor: 8000, bookings: 2, completed: 1, shopMinor: 0 });
  const week = sumPeriod(rows, b.weekStart, b.weekEnd);
  assert.equal(week.earnedMinor, 6500);
  assert.equal(week.bookedMinor, 4500);
  const month = sumPeriod(rows, b.monthStart, b.monthEnd);
  assert.equal(month.earnedMinor, 13500);
  assert.equal(month.bookedMinor, 9500);
  assert.equal(month.expectedMinor, 23000);
});

test("money: shop orders count only when the plan has the shop", () => {
  const shop = [{ atMs: at("2026-12-09", "10:00"), totalMinor: 1200 }];
  const b = overviewBounds(at("2026-12-09", "13:00"));
  assert.equal(sumPeriod([], b.todayStart, b.tomorrowStart, shop, false).earnedMinor, 0);
  const withShop = sumPeriod([], b.todayStart, b.tomorrowStart, shop, true);
  assert.equal(withShop.earnedMinor, 1200);
  assert.equal(withShop.shopMinor, 1200);
  assert.equal(toPeriod({ earned: "100", booked: "50", shop: "25" }, false).expectedMinor, 150);
  assert.equal(toPeriod({ earned: "100", booked: "50", shop: "25" }, true).expectedMinor, 175);
  assert.deepEqual(toPeriod(null, true), EMPTY_PERIOD);
});

// ---------------------------------------------------------------------------
// Month comparison

test("comparison: percentages handle zero safely", () => {
  assert.equal(percentChange(1500, 1000), 50);
  assert.equal(percentChange(500, 1000), -50);
  assert.equal(percentChange(1000, 0), null);
  assert.equal(percentChange(0, 0), null);
  const c = compareMonths({ month: { ...EMPTY_PERIOD, expectedMinor: 30000 }, lastMonthEarnedMinor: 0, monthToDateEarnedMinor: 0, lastMonthPace: EMPTY_PERIOD, days: 6 });
  assert.equal(c.percent, null);
  assert.equal(c.diffMinor, 30000);
  assert.equal(c.pacePercent, null);
});

test("enough data: needs one FULL previous month with a completed booking", () => {
  const keys = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  const empty = monthSeries(keys, [], false);
  assert.equal(hasEnoughMonthData(empty, "2026-12", at("2026-01-01")), false);
  const nov = monthSeries(keys, [{ month: "2026-11", earned: 5000, completed: 2 }], false);
  // Joined on 10 Nov: November was not a full month yet.
  assert.equal(hasEnoughMonthData(nov, "2026-12", at("2026-11-10")), false);
  // Here since October: November was full.
  assert.equal(hasEnoughMonthData(nov, "2026-12", at("2026-10-20")), true);
  // Joined at the very start of November counts.
  assert.equal(hasEnoughMonthData(nov, "2026-12", monthStartMs("2026-11")), true);
  // Only the current month has completed bookings: not enough.
  const dec = monthSeries(keys, [{ month: "2026-12", earned: 5000, completed: 2 }], false);
  assert.equal(hasEnoughMonthData(dec, "2026-12", at("2026-01-01")), false);
  assert.equal(hasEnoughMonthData(nov, "2026-12", null), false);
});

test("summary: built from the SQL shape; no comparison without enough data", () => {
  const b = overviewBounds(at("2026-12-09", "13:00"));
  const raw = {
    periods: { today: { earned: 4000, booked: 2500, bookings: 2, completed: 1 }, week: {}, month: { earned: 20000, booked: 10000 }, monthToDate: { earned: 20000 }, lastMonthPace: { earned: 8000 } },
    months: [{ month: "2026-11", earned: 40000, completed: 9 }, { month: "2026-12", earned: 20000, booked: 10000, completed: 4 }],
    firstBookingMs: String(at("2026-09-15")),
    createdAtMs: at("2026-09-12"),
  };
  const s = buildOverviewSummary(raw, b, false, 1);
  assert.equal(s.todayPeriod.expectedMinor, 6500);
  assert.equal(s.months.length, 6);
  assert.equal(s.months[4].earnedMinor, 40000);
  assert.equal(s.enoughData, true);
  assert.equal(s.comparison.thisMonthMinor, 30000);
  assert.equal(s.comparison.lastMonthMinor, 40000);
  assert.equal(s.comparison.percent, -25);
  assert.equal(s.comparison.paceThisMinor, 20000);
  assert.equal(s.comparison.paceLastMinor, 8000);
  assert.equal(s.comparison.pacePercent, 150);
  const fresh = buildOverviewSummary({ ...raw, firstBookingMs: at("2026-11-20"), createdAtMs: at("2026-11-18") }, b, false, 1);
  assert.equal(fresh.enoughData, false);
  assert.equal(fresh.comparison, null);
  assert.deepEqual(parseOverviewRow([{ data: JSON.stringify({ a: 1 }) }]), { a: 1 });
  assert.deepEqual(parseOverviewRow([]), {});
});

// ---------------------------------------------------------------------------
// The SQL against a real Postgres (set OVERVIEW_TEST_PG to a throwaway
// database URL to run it; it creates the minimal tables it needs).

const PG = process.env.OVERVIEW_TEST_PG;
test("SQL agrees with the JavaScript rules (real Postgres)", { skip: !PG && "set OVERVIEW_TEST_PG to run" }, async () => {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: PG });
  await client.connect();
  try {
    await client.query(`drop schema if exists public cascade; create schema public;
      create table public.businesses (id uuid primary key, created_at timestamptz not null default now());
      create table public.bookings (id uuid primary key default gen_random_uuid(), business_id uuid not null, price integer not null default 0, price_minor bigint, start_ms bigint not null, status text not null);
      create table public.booking_payments (id uuid primary key default gen_random_uuid(), booking_id uuid, business_id uuid not null, gross_minor bigint not null, refunded_minor bigint not null default 0, status text not null, kind text not null default 'full');
      create table public.orders (id uuid primary key default gen_random_uuid(), business_id uuid not null, quote jsonb not null default '{}', payment_status text not null, order_status text not null, created_at timestamptz not null default now());`);
    const biz = "11111111-2222-4333-8444-555555555555";
    const other = "99999999-2222-4333-8444-555555555555";
    await client.query(`insert into public.businesses values ($1, '2026-09-01T10:00:00Z'), ($2, '2026-01-01T00:00:00Z')`, [biz, other]);
    const now = at("2026-12-09", "13:00");
    const rows = [
      ["2026-12-09", "09:00", "completed", 4000, 0],
      ["2026-12-09", "15:00", "confirmed", 2500, 0],
      ["2026-12-09", "16:00", "cancelled", 9900, 0],
      ["2026-12-09", "17:00", "no_show", 3000, 1500], // fee charged
      ["2026-12-09", "18:00", "no_show", 3000, 0], // fee failed: nothing
      ["2026-12-07", "00:00", "completed", 1000, 0],
      ["2026-12-06", "23:59", "completed", 7000, 0],
      ["2026-12-14", "09:00", "booked", 5000, 0],
      ["2026-11-03", "10:00", "completed", 6000, 0],
      ["2026-11-20", "10:00", "completed", 9000, 0],
      ["2026-10-05", "10:00", "completed", 3000, 0],
      ["2026-05-01", "10:00", "completed", 9999, 0], // outside the six months
    ];
    const jsRows = [];
    for (const [date, time, status, price, kept] of rows) {
      const start = at(date, time);
      const { rows: [inserted] } = await client.query(`insert into public.bookings (business_id, price_minor, start_ms, status) values ($1, $2, $3, $4) returning id`, [biz, price, start, status]);
      if (status === "no_show") {
        await client.query(`insert into public.booking_payments (booking_id, business_id, gross_minor, status, kind) values ($1, $2, 1500, $3, 'no_show_fee')`, [inserted.id, biz, kept > 0 ? "succeeded" : "failed"]);
      }
      jsRows.push({ startMs: start, status, priceMinor: price, keptMinor: kept });
    }
    // A refunded deposit on the cancelled booking adds nothing; another business is never read.
    await client.query(`insert into public.bookings (business_id, price_minor, start_ms, status) values ($1, 50000, $2, 'completed')`, [other, at("2026-12-09", "10:00")]);
    await client.query(`insert into public.orders (business_id, quote, payment_status, order_status, created_at) values
      ($1, '{"totalMinor": 1200}', 'paid', 'completed', to_timestamp($2 / 1000.0)),
      ($1, '{"totalMinor": 800}', 'paid', 'cancelled', to_timestamp($2 / 1000.0)),
      ($1, '{"totalMinor": 700}', 'pending', 'pending', to_timestamp($2 / 1000.0))`, [biz, at("2026-12-09", "11:00")]);

    const bounds = overviewBounds(now);
    const { rows: result } = await client.query(OVERVIEW_SQL, overviewSqlParams(biz, bounds, periodWindows(bounds)));
    const raw = parseOverviewRow(result);
    const summary = buildOverviewSummary(raw, bounds, true, now);
    const shop = [{ atMs: at("2026-12-09", "11:00"), totalMinor: 1200 }];
    assert.deepEqual(summary.todayPeriod, sumPeriod(jsRows, bounds.todayStart, bounds.tomorrowStart, shop, true));
    assert.deepEqual(summary.week, sumPeriod(jsRows, bounds.weekStart, bounds.weekEnd, shop, true));
    assert.deepEqual(summary.month, sumPeriod(jsRows, bounds.monthStart, bounds.monthEnd, shop, true));
    assert.equal(summary.todayPeriod.earnedMinor, 4000 + 1500 + 1200);
    assert.equal(summary.months.find((m) => m.key === "2026-11").earnedMinor, 15000);
    assert.equal(summary.months.find((m) => m.key === "2026-10").completed, 1);
    assert.equal(summary.enoughData, true);
    assert.equal(summary.comparison.lastMonthMinor, 15000);
    // So far: 1-9 Dec vs 1-9 Nov.
    assert.equal(summary.comparison.paceLastMinor, 6000);
  } finally {
    await client.end();
  }
});

// ---------------------------------------------------------------------------
// Set-up checklist: only what is still to do

const item = (id, requiredFor, done, extra = {}) => ({ id, requiredFor, done, dismissible: requiredFor === null, dismissed: false, ...extra });

test("checklist: completed tasks are never listed; next task first; progress counts done", () => {
  const items = [
    item("services", "live", true),
    item("hours", "live", true),
    item("where", "live", false),
    item("photo", "live", false),
    item("details", "live", true),
    item("insurance", "live", false),
    item("payouts", "payments", false),
    item("extras", null, true),
    item("heard", null, false),
    item("plan", null, false, { dismissed: true }),
  ];
  const v = setupView(items, { isLive: false, blocked: false });
  assert.equal(v.show, true);
  assert.equal(v.next.id, "where");
  assert.deepEqual(v.rest.map((i) => i.id), ["photo", "insurance", "payouts"]);
  assert.deepEqual(v.optional.map((i) => i.id), ["heard"]);
  assert.equal(v.done, 3);
  assert.equal(v.total, 6);
  assert.equal(v.goLiveStep, false);
  for (const list of [v.rest, v.optional]) assert.ok(list.every((i) => !i.done));
});

test("checklist: all required done -> one Go live step; once live the block disappears", () => {
  const ready = [item("services", "live", true), item("hours", "live", true), item("payouts", "payments", false), item("heard", null, false)];
  const v = setupView(ready, { isLive: false, blocked: false });
  assert.equal(v.next, null);
  assert.equal(v.goLiveStep, true);
  assert.equal(v.done, 2);
  assert.equal(v.total, 2);
  const live = setupView(ready, { isLive: true, blocked: false });
  assert.equal(live.show, false);
  assert.equal(live.goLiveStep, false);
  // Optional ideas stay behind the small "More ways to improve" link.
  assert.deepEqual(live.optional.map((i) => i.id), ["heard"]);
  const blocked = setupView(ready, { isLive: false, blocked: true });
  assert.equal(blocked.goLiveStep, false);
});

// ---------------------------------------------------------------------------
// i18n parity and wiring

test("i18n: the Overview dictionary has the same keys in EN and TR, and TR never says 'online'", () => {
  const { en, tr } = businessOverviewMessages;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  for (const [key, value] of Object.entries(tr)) {
    const text = typeof value === "string" ? value : Object.values(value).join(" ");
    assert.doesNotMatch(text, /online/i, key);
    assert.ok(text.trim().length > 0, key);
  }
  for (const [key, value] of Object.entries(en)) {
    const text = typeof value === "string" ? value : Object.values(value).join(" ");
    assert.doesNotMatch(text, /appointment/i, `${key}: use "bookings"`);
  }
});

test("wiring: the Overview reads one owner-only API; the month chart loads lazily", () => {
  const route = read("src/app/api/business/overview/route.ts");
  assert.match(route, /requireServerRole\(request, \["business"\]\)/);
  assert.match(route, /overviewSqlParams\(user\.uid,/);
  assert.match(OVERVIEW_SQL, /bk\.business_id = \$1::uuid/);
  assert.match(OVERVIEW_SQL, /ord\.business_id = \$1::uuid/);
  const ov = read("src/components/DashboardOverview.tsx");
  assert.match(ov, /\/api\/business\/overview/);
  assert.match(ov, /dynamic\(\(\) => import\("@\/components\/OverviewSalesChart"\)/);
  const checklist = read("src/components/business-onboarding/SetupChecklist.tsx");
  assert.match(checklist, /setupView\(/);
});
