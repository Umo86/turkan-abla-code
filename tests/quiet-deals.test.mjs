import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  addDaysToDateString,
  isDigestDue,
  londonDateString,
  matchQuietDeals,
  normaliseCity,
  readDigestSentOn,
  ruleMatchesPreferredTimes,
} from "../src/lib/quietDealAlerts.ts";
import { coveringRule, findQuietHours, insightRuleId, mergeQuietRules } from "../src/lib/quietHours.ts";

// ---------------------------------------------------------------------------
// Customer quiet-time deal alerts: matching
// ---------------------------------------------------------------------------

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const morningRule = { id: "m", label: "Mornings", discountPercent: 20, days: WEEKDAYS, startTime: "09:00", endTime: "12:00" };
const eveningRule = { id: "e", label: "Late", discountPercent: 30, days: ["Tuesday"], startTime: "18:00", endTime: "20:00" };
const sundayRule = { id: "s", label: "Sunday", discountPercent: 10, days: ["Sunday"], startTime: "10:00", endTime: "14:00" };

const business = (overrides = {}) => ({
  id: "b1",
  name: "Salon One",
  slug: "salon-one",
  country: "GB",
  city: "London",
  serviceCategories: ["Nails", "Hair Styling"],
  rules: [morningRule],
  rating: 4.5,
  ...overrides,
});

const prefs = (overrides = {}) => ({
  services: ["Nails"],
  country: "GB",
  city: "London",
  preferredTimes: ["Weekday mornings"],
  ...overrides,
});

test("matches on service + city + preferred time", () => {
  const matches = matchQuietDeals(prefs(), [business()]);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].businessId, "b1");
  assert.equal(matches[0].bestPercent, 20);
  assert.deepEqual(matches[0].matchedServices, ["Nails"]);
});

test("no shared service category -> no match", () => {
  assert.equal(matchQuietDeals(prefs({ services: ["Barbering"] }), [business()]).length, 0);
});

test("customer with no chosen services gets nothing (same hard filter as the ranker)", () => {
  assert.equal(matchQuietDeals(prefs({ services: [] }), [business()]).length, 0);
  assert.equal(matchQuietDeals(null, [business()]).length, 0);
});

test("different city or country -> no match; city compare ignores case, accents and dotted I", () => {
  assert.equal(matchQuietDeals(prefs({ city: "Manchester" }), [business()]).length, 0);
  // r54 E5: London is a UK city whatever country was stored for the customer.
  assert.equal(matchQuietDeals(prefs({ country: "TR" }), [business()]).length, 1);
  assert.equal(matchQuietDeals(prefs(), [business({ country: "TR" })]).length, 0);
  assert.equal(normaliseCity(" İstanbul "), normaliseCity("istanbul"));
  const tr = business({ country: "TR", city: "İstanbul" });
  assert.equal(matchQuietDeals(prefs({ country: "TR", city: "Istanbul" }), [tr]).length, 1);
});

test("a mobile business that travels to the customer's city matches", () => {
  const mobile = business({ city: "Croydon", serviceAreaCity: "London" });
  assert.equal(matchQuietDeals(prefs(), [mobile]).length, 1);
});

test("rule outside the customer's preferred times is not a match", () => {
  // Customer wants weekends only; the business only discounts weekday mornings.
  assert.equal(matchQuietDeals(prefs({ preferredTimes: ["Weekends"] }), [business()]).length, 0);
  assert.equal(matchQuietDeals(prefs({ preferredTimes: ["Weekends"] }), [business({ rules: [sundayRule] })]).length, 1);
  assert.equal(matchQuietDeals(prefs({ preferredTimes: ["Evenings"] }), [business({ rules: [eveningRule] })]).length, 1);
  assert.equal(matchQuietDeals(prefs({ preferredTimes: ["Weekday afternoons"] }), [business({ rules: [eveningRule] })]).length, 0);
});

test("preferred-time overlap is on both day and hours, end exclusive", () => {
  const touchingNoon = { ...morningRule, startTime: "12:00", endTime: "13:00" };
  assert.equal(ruleMatchesPreferredTimes(touchingNoon, ["Weekday mornings"]), false);
  assert.equal(ruleMatchesPreferredTimes(touchingNoon, ["Weekday afternoons"]), true);
  const saturdayMorning = { ...morningRule, days: ["Saturday"] };
  assert.equal(ruleMatchesPreferredTimes(saturdayMorning, ["Weekday mornings"]), false);
});

test("no preferred times answered means any time", () => {
  assert.equal(matchQuietDeals(prefs({ preferredTimes: [] }), [business({ rules: [sundayRule] })]).length, 1);
  assert.equal(matchQuietDeals(prefs({ preferredTimes: undefined }), [business({ rules: [sundayRule] })]).length, 1);
});

test("invalid rules are ignored (0%, no days, inverted hours)", () => {
  const bad = [
    { ...morningRule, discountPercent: 0 },
    { ...morningRule, days: [] },
    { ...morningRule, startTime: "12:00", endTime: "09:00" },
  ];
  assert.equal(matchQuietDeals(prefs(), [business({ rules: bad })]).length, 0);
  assert.equal(matchQuietDeals(prefs(), [business({ rules: null })]).length, 0);
});

test("only the rules in the customer's times are listed, best percentage first", () => {
  const b = business({ rules: [morningRule, { ...morningRule, id: "m2", discountPercent: 35 }, eveningRule] });
  const [match] = matchQuietDeals(prefs(), [b]);
  assert.deepEqual(match.rules.map((r) => r.id), ["m2", "m"]);
  assert.equal(match.bestPercent, 35);
});

test("results ranked by best percent then rating, and capped", () => {
  const list = [
    business({ id: "a", name: "A", rules: [{ ...morningRule, discountPercent: 10 }], rating: 5 }),
    business({ id: "b", name: "B", rules: [{ ...morningRule, discountPercent: 25 }], rating: 3 }),
    business({ id: "c", name: "C", rules: [{ ...morningRule, discountPercent: 25 }], rating: 4.8 }),
  ];
  assert.deepEqual(matchQuietDeals(prefs(), list).map((m) => m.businessId), ["c", "b", "a"]);
  assert.deepEqual(matchQuietDeals(prefs(), list, { limit: 2 }).map((m) => m.businessId), ["c", "b"]);
});

// ---------------------------------------------------------------------------
// Weekly cap
// ---------------------------------------------------------------------------

test("digest is due after 7 London calendar days, never sooner", () => {
  assert.equal(isDigestDue(null, "2026-11-15"), true);
  assert.equal(isDigestDue("garbage", "2026-11-15"), true);
  assert.equal(isDigestDue("2026-11-08", "2026-11-15"), true);
  assert.equal(isDigestDue("2026-11-09", "2026-11-15"), false);
  assert.equal(isDigestDue("2026-11-15", "2026-11-15"), false);
  // across a month/year boundary
  assert.equal(isDigestDue("2026-12-28", "2027-01-04"), true);
  assert.equal(isDigestDue("2026-12-29", "2027-01-04"), false);
});

test("date helpers", () => {
  assert.equal(addDaysToDateString("2026-03-29", 1), "2026-03-30");
  assert.equal(addDaysToDateString("2026-03-01", -1), "2026-02-28");
  // 23:30 UTC on 31 Oct 2026 is still 31 Oct in London (GMT); 23:30 UTC on 1 Jul is 2 Jul (BST).
  assert.equal(londonDateString(Date.UTC(2026, 9, 31, 23, 30)), "2026-10-31");
  assert.equal(londonDateString(Date.UTC(2026, 6, 1, 23, 30)), "2026-07-02");
  assert.equal(readDigestSentOn({ quietDealsDigest: { sentOn: "2026-11-01" } }), "2026-11-01");
  assert.equal(readDigestSentOn({}), null);
});

test("cron route keeps the consent gate, unsubscribe headers and atomic claim", () => {
  const source = readFileSync(new URL("../src/app/api/cron/quiet-deals/route.ts", import.meta.url), "utf8");
  assert.match(source, /hasEmailMarketingConsent\(extra\)/, "must use the strict consent predicate (no legacy)");
  assert.match(source, /"List-Unsubscribe": `<\$\{unsubscribe\}>`/);
  assert.match(source, /"List-Unsubscribe-Post": "List-Unsubscribe=One-Click"/);
  assert.match(source, /unsubscribeUrl: unsubscribe/);
  assert.match(source, /safeEqual\(header, `Bearer \$\{secret\}`\)/);
  assert.match(source, /jsonb_set\(/, "claim must merge one key, not overwrite profiles.extra");
  assert.doesNotMatch(source, /sendSms|infobip/i, "this feature is email only");
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.ok(vercel.crons.some((c) => c.path === "/api/cron/quiet-deals"));
});

// ---------------------------------------------------------------------------
// Business quiet-hours insight
// ---------------------------------------------------------------------------

// 2026-11-16 is a Monday.
const HOURS = [
  { day: "Monday", open: "09:00", close: "13:00" },
  { day: "Tuesday", open: "09:00", close: "11:00" },
  { day: "Wednesday", open: "09:00", close: "17:00", isClosed: true },
  { day: "Thursday", open: "09:00", close: "17:00", isClosed: true },
  { day: "Friday", open: "09:00", close: "17:00", isClosed: true },
  { day: "Saturday", open: "09:00", close: "17:00", isClosed: true },
  { day: "Sunday", open: "09:00", close: "17:00", isClosed: true },
];
const booking = (dateStr, time, durationMins, status = "confirmed") => ({ dateStr, time, durationMins, status });

test("no opening hours -> no-hours state", () => {
  const closed = HOURS.map((h) => ({ ...h, isClosed: true }));
  const result = findQuietHours({ businessHours: closed, bookings: [], todayStr: "2026-11-16", nowMinutes: 0 });
  assert.equal(result.state, "no-hours");
  assert.deepEqual(result.windows, []);
});

test("empty hours between bookings become windows; busy hours do not", () => {
  const result = findQuietHours({
    businessHours: HOURS,
    // Monday 09-11 fully booked; Tuesday 09-10 booked.
    bookings: [booking("2026-11-16", "09:00", 120), booking("2026-11-17", "09:00", 60), booking("2026-11-16", "11:00", 60, "cancelled")],
    todayStr: "2026-11-16",
    nowMinutes: 0,
  });
  assert.equal(result.state, "ok");
  assert.equal(result.bookingCount, 2, "cancelled bookings do not count");
  assert.deepEqual(
    result.windows.map((w) => [w.dateStr, w.startMinutes, w.endMinutes, w.utilisation]),
    [
      ["2026-11-16", 660, 780, 0],
      ["2026-11-17", 600, 660, 0],
    ]
  );
});

test("today's hours that already started are skipped", () => {
  const result = findQuietHours({ businessHours: HOURS, bookings: [], todayStr: "2026-11-16", nowMinutes: 11 * 60 + 5, days: 1 });
  assert.deepEqual(result.windows.map((w) => [w.startMinutes, w.endMinutes]), [[720, 780]]);
});

test("capacity: one booking with three staff still counts as quiet-ish, with one staff it does not", () => {
  const args = { businessHours: HOURS, bookings: [booking("2026-11-17", "09:00", 30)], todayStr: "2026-11-17", nowMinutes: 0, days: 1 };
  const solo = findQuietHours({ ...args, capacity: 1 });
  // 30 of 60 minutes booked = 50% -> not quiet; only 10-11 is.
  assert.deepEqual(solo.windows.map((w) => [w.startMinutes, w.endMinutes]), [[600, 660]]);
  const team = findQuietHours({ ...args, capacity: 3 });
  // 30 / 180 = 17% -> quiet, merges with 10-11.
  assert.deepEqual(team.windows.map((w) => [w.startMinutes, w.endMinutes]), [[540, 660]]);
  assert.ok(team.windows[0].utilisation > 0 && team.windows[0].utilisation < 0.25);
});

test("fully booked week -> ok state with no windows (busy empty state)", () => {
  const bookings = [];
  for (const d of ["2026-11-16", "2026-11-23"]) bookings.push(booking(d, "09:00", 240));
  for (const d of ["2026-11-17"]) bookings.push(booking(d, "09:00", 120));
  const result = findQuietHours({ businessHours: HOURS, bookings, todayStr: "2026-11-16", nowMinutes: 0 });
  assert.equal(result.state, "ok");
  assert.deepEqual(result.windows, []);
});

test("mergeQuietRules groups same hours across days, updates in place, keeps other rules", () => {
  const windows = [
    { dateStr: "2026-11-17", dayName: "Tuesday", startMinutes: 600, endMinutes: 660, utilisation: 0 },
    { dateStr: "2026-11-19", dayName: "Thursday", startMinutes: 600, endMinutes: 660, utilisation: 0 },
  ];
  const first = mergeQuietRules([morningRule], windows, 20, "Quiet hours");
  assert.equal(first.length, 2);
  assert.deepEqual(first[0], morningRule, "existing rule untouched");
  assert.deepEqual(first[1], { id: insightRuleId(600, 660), label: "Quiet hours", discountPercent: 20, days: ["Tuesday", "Thursday"], startTime: "10:00", endTime: "11:00" });

  const second = mergeQuietRules(first, [{ ...windows[0], dayName: "Friday" }], 25, "Quiet hours");
  assert.equal(second.length, 2, "same hours update the same rule");
  assert.deepEqual(second[1].days, ["Tuesday", "Thursday", "Friday"]);
  assert.equal(second[1].discountPercent, 25);
  assert.deepEqual(first[1].days, ["Tuesday", "Thursday"], "input not mutated");

  const full = Array.from({ length: 10 }, (_, i) => ({ ...morningRule, id: `r${i}` }));
  assert.equal(mergeQuietRules(full, windows, 20, "x"), null, "refuses to exceed the 10-rule cap");
});

test("coveringRule finds an existing discount that spans the window", () => {
  const window = { dateStr: "2026-11-17", dayName: "Tuesday", startMinutes: 600, endMinutes: 660, utilisation: 0 };
  assert.equal(coveringRule(window, [morningRule])?.id, "m");
  assert.equal(coveringRule({ ...window, dayName: "Saturday" }, [morningRule]), null);
  assert.equal(coveringRule({ ...window, startMinutes: 690, endMinutes: 750 }, [morningRule]), null);
});
