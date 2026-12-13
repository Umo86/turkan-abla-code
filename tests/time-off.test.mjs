import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  isOnTimeOff,
  isWithinWorkingHours,
  rangesOverlap,
} from "../src/lib/availability.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

// Staff annual leave (migration 0016). Before this, the only way to stop
// bookings on a day someone was away was to switch off that WEEKDAY in their
// recurring hours - which blocked it every week for ever and had to be undone
// by hand afterwards.

const OPEN_ALL_WEEK = [
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
].map((day) => ({ day, open: "09:00", close: "18:00" }));

const LEAVE = [{ startDate: "2026-08-10", endDate: "2026-08-14" }];

test("a date inside the range is time off, inclusive at both ends", () => {
  assert.equal(isOnTimeOff("2026-08-10", LEAVE), true, "first day counts");
  assert.equal(isOnTimeOff("2026-08-12", LEAVE), true, "middle counts");
  assert.equal(isOnTimeOff("2026-08-14", LEAVE), true, "last day counts");
  assert.equal(isOnTimeOff("2026-08-09", LEAVE), false, "day before is free");
  assert.equal(isOnTimeOff("2026-08-15", LEAVE), false, "day after is free");
});

test("a single-day absence is start === end", () => {
  const oneDay = [{ startDate: "2026-09-01", endDate: "2026-09-01" }];
  assert.equal(isOnTimeOff("2026-09-01", oneDay), true);
  assert.equal(isOnTimeOff("2026-08-31", oneDay), false);
  assert.equal(isOnTimeOff("2026-09-02", oneDay), false);
});

test("no leave, or malformed entries, never blocks a day", () => {
  assert.equal(isOnTimeOff("2026-08-12", undefined), false);
  assert.equal(isOnTimeOff("2026-08-12", []), false);
  assert.equal(isOnTimeOff("2026-08-12", [{ startDate: null, endDate: "2026-08-20" }]), false);
});

test("string comparison holds across month and year boundaries", () => {
  // The whole design rests on zero-padded ISO dates sorting correctly, so a
  // range that spans a year end must still work without any date parsing.
  const newYear = [{ startDate: "2026-12-28", endDate: "2027-01-03" }];
  assert.equal(isOnTimeOff("2026-12-31", newYear), true);
  assert.equal(isOnTimeOff("2027-01-01", newYear), true);
  assert.equal(isOnTimeOff("2027-01-04", newYear), false);
  assert.equal(isOnTimeOff("2026-12-27", newYear), false);
});

test("overlap detection rejects a clashing request", () => {
  const booked = { startDate: "2026-08-10", endDate: "2026-08-14" };
  // Touching at one end still overlaps - both ranges are inclusive.
  assert.equal(rangesOverlap(booked, { startDate: "2026-08-14", endDate: "2026-08-20" }), true);
  assert.equal(rangesOverlap(booked, { startDate: "2026-08-01", endDate: "2026-08-10" }), true);
  assert.equal(rangesOverlap(booked, { startDate: "2026-08-11", endDate: "2026-08-12" }), true, "fully inside");
  assert.equal(rangesOverlap(booked, { startDate: "2026-08-01", endDate: "2026-08-31" }), true, "fully around");
  // Adjacent but not touching is fine - back-to-back holidays are allowed.
  assert.equal(rangesOverlap(booked, { startDate: "2026-08-15", endDate: "2026-08-20" }), false);
  assert.equal(rangesOverlap(booked, { startDate: "2026-08-01", endDate: "2026-08-09" }), false);
});

test("leave beats working hours - an open day inside leave is unbookable", () => {
  const base = {
    businessHours: OPEN_ALL_WEEK,
    dateStr: "2026-08-12",
    time: "11:00",
    durationMins: 60,
  };
  // Same day, same time: bookable normally, refused while away.
  assert.equal(isWithinWorkingHours(base), true);
  assert.equal(isWithinWorkingHours({ ...base, timeOff: LEAVE }), false);
  // And the day after the leave ends is bookable again.
  assert.equal(isWithinWorkingHours({ ...base, dateStr: "2026-08-15", timeOff: LEAVE }), true);
});

test("the booking API blocks leave for everyone, not just customers", () => {
  // Working hours are a pattern an owner may override to squeeze someone in.
  // Being on holiday is not - the person is not there, so the check must sit
  // OUTSIDE the customer-only branch on both create and reschedule.
  const route = readFileSync(
    fileURLToPath(new URL("../src/app/api/bookings/route.ts", import.meta.url)),
    "utf8"
  );
  const calls = route.match(/fetchStaffTimeOff\(/g) || [];
  assert.ok(calls.length >= 2, "expected a leave lookup on create and on reschedule");

  // The helper lives in a shared module so the deposit path enforces the same
  // rule, and it must scope by business as well as staff (migration 0028).
  const helper = readFileSync(
    fileURLToPath(new URL("../src/lib/staffScheduleServer.ts", import.meta.url)),
    "utf8"
  );
  assert.match(helper, /\.eq\("business_id", businessId\)/, "leave lookup must be scoped to the business");
  const depositRoute = readFileSync(
    fileURLToPath(new URL("../src/app/api/payments/booking-intent/route.ts", import.meta.url)),
    "utf8"
  );
  assert.match(depositRoute, /fetchStaffTimeOff\(/, "the deposit path must check leave too");
  assert.match(depositRoute, /isWithinWorkingHours\(/, "the deposit path must check working hours too");
  // The refusal moved into the api dictionary, so check the route reaches for
  // the key and that the key still refuses in plain English.
  assert.match(route, /t\("bookings\.staffAway"\)/, "expected the leave refusal");
  assert.match(apiMessages.en["bookings.staffAway"], /is away on this date/);

  // The create-path check must not be nested inside the customer-only branch:
  // it has to run before it, so an owner booking for a walk-in is blocked too.
  const leaveCheck = route.indexOf("const timeOff = await fetchStaffTimeOff");
  // The customer-only branch is the one that fetches the staff member's own
  // weekly hours; matched on that rather than on surrounding whitespace, which
  // shifts whenever anything is inserted above it.
  const hoursBranch = route.indexOf("const staffHours = await fetchStaffHours(admin, staffId)");
  assert.ok(leaveCheck > 0, "expected the leave lookup on the create path");
  assert.ok(hoursBranch > 0, "expected the customer-only working-hours branch");
  assert.ok(
    leaveCheck < hoursBranch,
    "leave must be checked BEFORE (and outside) the customer-only hours branch"
  );
});

test("the public API ships leave dates but never the reason", () => {
  const route = readFileSync(
    fileURLToPath(new URL("../src/app/api/businesses/route.ts", import.meta.url)),
    "utf8"
  );
  assert.match(route, /staff_time_off/, "public profile must include leave");
  assert.match(route, /startDate: String\(entry\.start_date\), endDate: String\(entry\.end_date\)/);
  // "sick" against a named person is health data - it must not be public.
  assert.ok(
    !/timeOffFor[\s\S]{0,300}entry\.kind/.test(route),
    "the kind of absence must never reach the public payload"
  );
  assert.ok(
    !/timeOffFor[\s\S]{0,300}entry\.note/.test(route),
    "the note must never reach the public payload"
  );
});
