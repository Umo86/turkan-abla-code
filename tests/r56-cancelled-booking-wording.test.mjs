// r56 R7: moving or confirming a booking that was cancelled meanwhile gets a
// plain reason, not "not valid".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

const route = readFileSync(new URL("../src/app/api/bookings/route.ts", import.meta.url), "utf8");

test("R7: the messages exist in EN and TR", () => {
  assert.equal(apiMessages.en["bookings.cancelledNoMove"], "This booking is cancelled, so it can't be moved.");
  assert.equal(apiMessages.en["bookings.cancelledNoConfirm"], "This booking is cancelled, so it can't be confirmed.");
  for (const key of ["bookings.cancelledNoMove", "bookings.cancelledNoConfirm", "bookings.cancelledNoChange", "bookings.alreadyCancelled"]) {
    assert.ok(apiMessages.tr[key] && apiMessages.tr[key] !== apiMessages.en[key], key);
  }
});

test("R7: reschedule, status and edit use them for a cancelled booking", () => {
  const reschedule = route.slice(route.indexOf('if (action === "reschedule")'), route.indexOf('if (action === "status")'));
  assert.match(reschedule, /String\(booking\.status\) === "cancelled" \? t\("bookings\.cancelledNoMove"\)/);
  const status = route.slice(route.indexOf('if (action === "status")'));
  assert.match(status, /status === "confirmed"\s*\? t\("bookings\.cancelledNoConfirm"\)/);
  assert.match(status, /t\("bookings\.alreadyCancelled"\)/);
  assert.match(route, /=== "cancelled" \? t\("bookings\.cancelledNoChange"\) : t\("bookings\.invalidReschedule"\)/);
});
