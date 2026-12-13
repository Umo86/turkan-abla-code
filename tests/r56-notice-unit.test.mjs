// r56 R4: a late cancel is explained in the dialog before the customer
// confirms, and refusals use the same unit as the policy line ("24 hours").
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { insideNoticePeriod, noticeLineKey, noticePeriodAmount } from "../src/lib/bookingRules.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";
import { customerMessages } from "../src/lib/i18n/messages/customer.ts";
import { bookingMessages } from "../src/lib/i18n/messages/booking.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const H = 60 * 60 * 1000;

test("R4: the refusal unit follows the policy line", () => {
  assert.deepEqual(noticePeriodAmount(1), { unit: "hours", count: 24 });
  assert.deepEqual(noticePeriodAmount(2), { unit: "hours", count: 48 });
  assert.deepEqual(noticePeriodAmount(3), { unit: "days", count: 3 });
  // The policy line for 1 and 2 days speaks in hours, and the numbers agree.
  for (const [days, key] of [[1, "profile.cancellationPreset.24h"], [2, "profile.cancellationPreset.48h"]]) {
    assert.equal(noticeLineKey(days, "").key, key);
    const { count } = noticePeriodAmount(days);
    for (const locale of ["en", "tr"]) assert.ok(bookingMessages[locale][key].includes(String(count)), `${locale} ${key}`);
  }
});

test("R4: inside the notice period", () => {
  const now = 1_000_000_000_000;
  assert.equal(insideNoticePeriod(1, now + 9 * H, now), true);
  assert.equal(insideNoticePeriod(1, now + 25 * H, now), false);
  assert.equal(insideNoticePeriod(0, now + 1 * H, now), false);
});

test("R4: hour-based messages exist in EN and TR and say hours", () => {
  for (const key of ["bookings.noticeCancelHours", "bookings.noticeRescheduleHours"]) {
    assert.match(apiMessages.en[key].other, /\{count\} hours/);
    assert.match(apiMessages.tr[key].other, /\{count\} saat/);
  }
  for (const key of ["bookings.cancelDialog.tooLateHours", "reschedule.tooLateHours"]) {
    assert.match(customerMessages.en[key].other, /\{count\} hours/);
    assert.match(customerMessages.tr[key].other, /\{count\} saat/);
  }
  assert.ok(customerMessages.tr["bookings.cancelDialog.tooLateTitle"]);
});

test("R4: the route and the dialog both use noticePeriodAmount", () => {
  const route = read("src/app/api/bookings/route.ts");
  assert.match(route, /t\("bookings\.noticeCancelHours"/);
  assert.match(route, /t\("bookings\.noticeRescheduleHours"/);
  const ui = read("src/components/MyBookings.tsx");
  assert.match(ui, /insideNoticePeriod\(cancelNoticeDays, cancelTarget\.start\)/);
  assert.match(ui, /hideConfirm=\{cancelTooLate\}/);
});

test("checker: an unpaid deposit hold can always be backed out of (the server releases it with no notice period)", () => {
  const ui = read("src/components/MyBookings.tsx");
  assert.match(ui, /cancelTarget\.paymentStatus !== "pending"/);
  const lib = read("src/lib/bookings.ts");
  assert.match(lib, /paymentStatus: row\.payment_status/);
  const route = read("src/app/api/bookings/route.ts");
  // The release runs before the notice-period check.
  assert.ok(route.indexOf('String(booking.payment_status) === "pending"') < route.indexOf('t("bookings.noticeCancelHours"'));
});
