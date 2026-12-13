import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { londonSlotMillis, venueSlotMillis, venueDays } from "../src/lib/londonTime.ts";

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");

const ROUTES = [
  "src/app/api/bookings/route.ts",
  "src/app/api/payments/booking-intent/route.ts",
  "src/app/api/admin/bookings/route.ts",
];

test("booking routes derive start_ms via venueSlotMillis, never server-local Date", () => {
  for (const route of ROUTES) {
    const source = read(route);
    assert.match(source, /venueSlotMillis/, `${route} must use venueSlotMillis`);
    assert.doesNotMatch(
      source,
      /new Date\((year|y), (month|m) - 1/,
      `${route} must not interpret booking times in the server's local timezone`
    );
  }
});

test("londonSlotMillis converts London wall-clock to the correct instant across DST", () => {
  assert.equal(londonSlotMillis("2026-08-04", "10:00"), Date.UTC(2026, 7, 4, 9, 0), "summer is UTC+1");
  assert.equal(londonSlotMillis("2026-01-15", "10:00"), Date.UTC(2026, 0, 15, 10, 0), "winter is UTC+0");
  assert.equal(londonSlotMillis("2026-10-25", "00:30"), Date.UTC(2026, 9, 24, 23, 30), "still BST before the autumn fall-back");
  assert.equal(londonSlotMillis("2026-10-25", "10:00"), Date.UTC(2026, 9, 25, 10, 0), "GMT after the autumn fall-back");
  assert.equal(londonSlotMillis("2026-03-29", "00:30"), Date.UTC(2026, 2, 29, 0, 30), "GMT before the spring-forward");
});

test("Istanbul appointments use the same local hour in winter and summer", () => {
  for (const month of ["07", "12"]) {
    const day = "2026-" + month + "-14";
    assert.equal(venueSlotMillis(day, "10:00", "Europe/Istanbul"), Date.parse(day + "T07:00:00Z"));
  }
  assert.deepEqual(venueDays("Europe/Istanbul", 2, new Date("2026-12-31T22:00:00Z")), ["2027-01-01", "2027-01-02"]);
  assert.ok(Number.isNaN(venueSlotMillis("2026-03-29", "01:30", "Europe/London")));
});
