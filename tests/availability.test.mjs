import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  dayNameFor,
  formatHhMm,
  isWithinWorkingHours,
  parseHhMm,
  resolveWorkingWindow,
  slotStartMinutes,
} from "../src/lib/availability.ts";

// Regression pins for the working-hours defects found in the 2026-08-02 audit.
// Each of these let a customer hold an appointment nobody was there to keep.

const BUSINESS = [
  { day: "Monday", open: "09:00", close: "17:00" },
  { day: "Tuesday", open: "09:00", close: "17:00" },
  { day: "Sunday", open: "00:00", close: "00:00", closed: true },
];

test("dayNameFor is pure calendar arithmetic, not local time", () => {
  assert.equal(dayNameFor("2026-08-03"), "Monday");
  assert.equal(dayNameFor("2026-08-02"), "Sunday");
  assert.equal(dayNameFor("not-a-date"), null);
});

test("parseHhMm / formatHhMm round-trip and reject nonsense", () => {
  assert.equal(parseHhMm("09:30"), 570);
  assert.equal(formatHhMm(570), "09:30");
  assert.equal(parseHhMm("24:00"), null);
  assert.equal(parseHhMm("9.30"), null);
  assert.equal(parseHhMm(undefined), null);
});

test("a staff day off is honoured instead of falling back to salon hours", () => {
  // THE BUG: a closed staff day used to yield null from the day lookup, which
  // the caller read as "this person has no schedule" and replaced with the
  // BUSINESS hours - so someone on a day off was still fully bookable.
  const staff = [{ day: "Monday", open: "09:00", close: "17:00", isWorking: false }];
  assert.equal(resolveWorkingWindow(BUSINESS, staff, "Monday"), null);
});

test("staff hours narrow the salon's hours, never widen them", () => {
  // THE BUG: staff hours REPLACED business hours, so a stylist who set
  // 08:00-22:00 was bookable five hours after the salon shut.
  const staff = [{ day: "Monday", open: "08:00", close: "22:00", isWorking: true }];
  assert.deepEqual(resolveWorkingWindow(BUSINESS, staff, "Monday"), {
    openMinutes: 9 * 60,
    closeMinutes: 17 * 60,
  });
});

test("a closed salon closes everyone, and no overlap means no window", () => {
  const staff = [{ day: "Sunday", open: "10:00", close: "14:00", isWorking: true }];
  assert.equal(resolveWorkingWindow(BUSINESS, staff, "Sunday"), null);

  const evening = [{ day: "Monday", open: "18:00", close: "22:00", isWorking: true }];
  assert.equal(resolveWorkingWindow(BUSINESS, evening, "Monday"), null);
});

test("an absent schedule still falls back - absence means unconstrained", () => {
  assert.deepEqual(resolveWorkingWindow(BUSINESS, undefined, "Monday"), {
    openMinutes: 540,
    closeMinutes: 1020,
  });
  const staffOnly = [{ day: "Monday", open: "10:00", close: "16:00", isWorking: true }];
  assert.deepEqual(resolveWorkingWindow(undefined, staffOnly, "Monday"), {
    openMinutes: 600,
    closeMinutes: 960,
  });
  assert.equal(resolveWorkingWindow(undefined, undefined, "Monday"), null);
});

test("an inverted or malformed window is refused, not inverted back", () => {
  const broken = [{ day: "Monday", open: "18:00", close: "09:00" }];
  assert.equal(resolveWorkingWindow(broken, undefined, "Monday"), null);
  const garbage = [{ day: "Monday", open: "abc", close: "17:00" }];
  assert.equal(resolveWorkingWindow(garbage, undefined, "Monday"), null);
});

test("slots fit wholly inside the window", () => {
  const starts = slotStartMinutes({ openMinutes: 540, closeMinutes: 660 }, 60, 30);
  assert.deepEqual(starts.map(formatHhMm), ["09:00", "09:30", "10:00"]);
  // A service longer than the window yields nothing rather than overrunning.
  assert.deepEqual(slotStartMinutes({ openMinutes: 540, closeMinutes: 600 }, 120, 30), []);
});

test("isWithinWorkingHours is what the API uses to reject crafted bookings", () => {
  const ok = { businessHours: BUSINESS, dateStr: "2026-08-03", time: "09:00", durationMins: 60 };
  assert.equal(isWithinWorkingHours(ok), true);

  // 03:00 on a Monday - the exact shape of request the server used to accept,
  // because it only ever checked that the time was in the future.
  assert.equal(isWithinWorkingHours({ ...ok, time: "03:00" }), false);
  // Starts inside the window but runs past closing.
  assert.equal(isWithinWorkingHours({ ...ok, time: "16:30", durationMins: 60 }), false);
  // Sunday, salon closed.
  assert.equal(isWithinWorkingHours({ ...ok, dateStr: "2026-08-02" }), false);
});

test("the booking API enforces working hours on create AND reschedule", () => {
  const route = readFileSync(
    fileURLToPath(new URL("../src/app/api/bookings/route.ts", import.meta.url)),
    "utf8"
  );
  const calls = route.match(/isWithinWorkingHours\(/g) || [];
  assert.ok(
    calls.length >= 2,
    "expected isWithinWorkingHours in both the create and reschedule paths"
  );
});

test("the client slot picker converts through the venue time zone, not browser-local time", () => {
  const bookings = readFileSync(
    fileURLToPath(new URL("../src/lib/bookings.ts", import.meta.url)),
    "utf8"
  );
  assert.ok(
    /export function slotStartMillis[\s\S]{0,200}venueSlotMillis\(/.test(bookings),
    "slotStartMillis must delegate to venueSlotMillis"
  );
  // Comment lines are excluded: the fix itself documents the old broken call.
  const code = bookings
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join("\n");
  assert.ok(
    !/new Date\(\s*y\s*,\s*m\s*-\s*1/.test(code),
    "browser-local date construction must not come back"
  );
});
