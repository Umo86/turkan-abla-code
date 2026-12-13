// N1: the cancellation notice chosen in set-up is enforced, and the public
// page shows the rule that is enforced.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cancellationNoticeDays } from "../src/lib/bookingRules.ts";
import { bookingMessages } from "../src/lib/i18n/messages/booking.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("set-up presets map to days; the stricter of preset and profile setting applies", () => {
  assert.equal(cancellationNoticeDays({ policies: { cancellationPreset: "24h" } }), 1);
  assert.equal(cancellationNoticeDays({ policies: { cancellationPreset: "48h" } }), 2);
  assert.equal(cancellationNoticeDays({ policies: { cancellationPreset: "free" } }), 0);
  assert.equal(cancellationNoticeDays({ policies: { cancellationPreset: "custom", cancellation: "Call us" } }), 0);
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: 3, policies: { cancellationPreset: "24h" } }), 3);
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: 0, policies: { cancellationPreset: "48h" } }), 2);
  assert.equal(cancellationNoticeDays({ rescheduleDaysAllowed: 99 }), 30);
  assert.equal(cancellationNoticeDays(null), 0);
});

test("cancel, reschedule, refunds and the public page all use the same rule", () => {
  const bookings = read("src/app/api/bookings/route.ts");
  assert.match(bookings, /return cancellationNoticeDays\(businessExtra\) \* 24 \* 60 \* 60 \* 1000;/);
  assert.ok((bookings.match(/policyCutoffMillis\(/g) || []).length >= 4, "cancel, reschedule and refund paths");
  assert.match(read("src/app/api/businesses/route.ts"), /noticeDays: cancellationNoticeDays\(extra\)/);
  // r58 round 7 (J1): a customer's account deletion refunds by the same rule.
  assert.match(read("src/lib/accountDeletionServer.ts"), /cancellationNoticeDays\(data\?\.extra as Record<string, unknown> \| null\) \* 24 \* 60 \* 60 \* 1000/);
  assert.match(read("src/app/business/[id]/BusinessProfileClient.tsx"), /cancellationPolicyText\([^\n]*data\.noticeDays/);
  assert.ok(bookingMessages.tr["profile.cancellationNoticeDays"]);
});
