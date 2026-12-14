import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Regression pin for the booking-confirmation crash (found 2026-08-02).
//
// POST /api/bookings returns the RAW snake_case row straight out of the
// create_booking RPC. createBooking() cast that to Booking without mapping -
// a lie TypeScript cannot catch, because a cast asserts rather than checks.
// So `booking.start` was undefined, the confirmation screen called
// format(new Date(undefined)), date-fns threw "Invalid time value", React
// unmounted, and the customer saw a crash page. The booking itself had
// already been saved, which made it look like a flaky UI rather than a bug.
//
// These tests are source pins rather than behavioural ones because
// src/lib/bookings.ts imports @/ aliases at the top level and cannot be
// imported under `node --test` (see src/lib/availability.ts for why).

const source = readFileSync(
  fileURLToPath(new URL("../src/lib/bookings.ts", import.meta.url)),
  "utf8"
);

test("createBooking maps the response instead of casting it", () => {
  const fn = /export async function createBooking[\s\S]*?\n}/.exec(source);
  assert.ok(fn, "createBooking not found");
  const body = fn[0];

  assert.ok(
    /mapBooking\(/.test(body),
    "createBooking must pass the API response through mapBooking - a bare cast ships snake_case to the UI"
  );
  assert.ok(
    !/return\s+result\.booking\s+as\s+Booking/.test(body),
    "the unmapped cast must not come back"
  );
});

test("mapBooking translates every field the confirmation screen reads", () => {
  const mapper = /function mapBooking[\s\S]*?\n}/.exec(source);
  assert.ok(mapper, "mapBooking not found");
  const body = mapper[0];

  // BookingModal's success state renders start, time, serviceName, staffName
  // and price. Each must be derived from its snake_case column.
  for (const [field, column] of [
    ["start", "start_ms"],
    ["end", "end_ms"],
    ["time", "time_str"],
    ["serviceName", "service_name"],
    ["staffName", "staff_name"],
    ["businessName", "business_name"],
  ]) {
    assert.ok(
      new RegExp(`${field}:[^,]*row\\.${column}`).test(body),
      `mapBooking must map ${column} -> ${field}`
    );
  }
});

test("the confirmation screen still depends on the mapped fields", () => {
  // If someone changes the modal to read snake_case directly, the mapping
  // above stops being load-bearing and this pin should be revisited.
  const modal = readFileSync(
    fileURLToPath(new URL("../src/components/BookingModal.tsx", import.meta.url)),
    "utf8"
  );
  assert.ok(
    /bookingDate\(confirmed\.dateStr, confirmed\.start\)/.test(modal),
    "confirmation should use the salon day with a timestamp fallback"
  );
  assert.ok(
    !/confirmed\.start_ms|confirmed\.service_name/.test(modal),
    "the confirmation screen must not read raw column names"
  );
});
