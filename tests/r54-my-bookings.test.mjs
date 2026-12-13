// r54 My Bookings: E9 (reschedule pop-up is a real dialog), E15 (Turkish labels).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bookingMessages } from "../src/lib/i18n/messages/booking.ts";
import { customerMessages } from "../src/lib/i18n/messages/customer.ts";
import { commonMessages } from "../src/lib/i18n/messages/common.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("E9: reschedule and cancel pop-ups are labelled modal dialogs with focus kept inside", () => {
  const src = read("src/components/MyBookings.tsx");
  const modal = src.slice(src.indexOf("function RescheduleModal("));
  assert.match(modal, /useModalDialog\(dialogRef, onClose\)/);
  assert.match(modal, /role="dialog"/);
  assert.match(modal, /aria-modal="true"/);
  assert.match(modal, /aria-labelledby=\{titleId\}/);
  assert.match(modal, /<h3 id=\{titleId\}/);
  assert.match(src, /<ConfirmDialog/, "cancel uses the shared dialog (role=dialog, Esc, focus trap)");
  const hook = read("src/hooks/useModalDialog.ts");
  assert.match(hook, /event\.key === "Escape"/);
  assert.match(hook, /event\.key !== "Tab"/);
  assert.match(hook, /opener\.focus\(\)/);
  const confirm = read("src/components/ConfirmDialog.tsx");
  assert.match(confirm, /role="dialog"/);
  assert.match(confirm, /aria-modal="true"/);
});

test("E15: cancelling a booking is 'İptal et', a booked status means booked", () => {
  assert.equal(customerMessages.tr["bookings.cancelBooking"], "İptal et");
  assert.equal(customerMessages.en["bookings.cancelBooking"], "Cancel");
  assert.notEqual(customerMessages.tr["bookings.cancelBooking"], commonMessages.tr["action.cancel"]);
  assert.equal(bookingMessages.tr["status.booked"], "Randevu alındı");
  assert.notEqual(bookingMessages.tr["status.booked"], bookingMessages.tr["status.confirmed"]);
  const src = read("src/components/MyBookings.tsx");
  assert.match(src, /t\("bookings\.cancelBooking"\)/);
});
