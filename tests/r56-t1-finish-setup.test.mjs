// Round-3 T1: a customer with no profile row (email confirmed on another
// device, set-up not finished) must be sent to finish setting up, not get a
// generic 500 from the bookings -> profiles foreign key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("bookingServer exposes customerProfileExists that reads profiles by id", () => {
  const src = read("src/lib/bookingServer.ts");
  assert.match(src, /export async function customerProfileExists\(admin: AdminClient, uid: string\)/);
  assert.match(src, /from\("profiles"\)\.select\("id"\)\.eq\("id", uid\)\.maybeSingle\(\)/);
});

test("customer booking create checks the profile before booking (owner path exempt)", () => {
  const src = read("src/app/api/bookings/route.ts");
  const check = src.indexOf("!ownerPath && !(await customerProfileExists(admin, user.uid))");
  const insert = src.indexOf("createBookingWithinPlan(", src.indexOf('if (action === "create")'));
  assert.ok(check > 0, "profile check present");
  assert.ok(insert > check, "profile check runs before the booking insert");
  assert.match(src, /bookings\.finishSetupFirst"\), finishSetup: true \}, \{ status: 409 \}/);
});

test("card booking-intent checks the profile before reserving anything", () => {
  const src = read("src/app/api/payments/booking-intent/route.ts");
  const check = src.indexOf("!(await customerProfileExists(admin, user.uid))");
  const promo = src.indexOf("reservePromotionForCustomer(");
  assert.ok(check > 0 && promo > check, "profile check runs before any promotion hold");
});

test("finishSetupFirst message exists in EN and TR", () => {
  const src = read("src/lib/i18n/messages/api.ts");
  assert.equal((src.match(/"bookings\.finishSetupFirst":/g) || []).length, 2);
});

test("booking dialog sends finishSetup errors to finish set-up and back", () => {
  const src = read("src/components/BookingModal.tsx");
  assert.match(src, /err instanceof ApiError && err\.finishSetup/);
  assert.match(src, /window\.location\.assign\(finishSetupUrl\(bookingReturnHref\)\)/);
  assert.match(read("src/lib/bookings.ts"), /if \(result\.finishSetup === true\) apiError\.finishSetup = true;/);
});

test("waitlist join also sends a customer with no profile to finish setting up", () => {
  const src = read("src/app/api/waitlist/route.ts");
  const check = src.indexOf("!(await customerProfileExists(admin, user.uid))");
  const insert = src.indexOf('.from("waitlist").insert');
  assert.ok(check > 0, "profile check present");
  assert.ok(insert < 0 || insert > check, "check runs before the waitlist insert");
  assert.match(read("src/components/BookingModal.tsx"), /refusal\?\.finishSetup === true/);
});
