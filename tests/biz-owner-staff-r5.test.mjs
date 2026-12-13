import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { calendarGridRange, toCalendarHours } from "../src/lib/availability.ts";
import { PLANS } from "../src/lib/plans.ts";

// Regression pins for the business-owner and staff review (round 5).

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

// ---- Owner calendar opening hours --------------------------------------

const week = (overrides = {}) =>
  ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({
    day, open: "09:00", close: "17:00", isClosed: false, ...(overrides[day] || {}),
  }));

test("saved hours keep closed days closed and open days open", () => {
  const hours = toCalendarHours(week({ Sunday: { isClosed: true }, Saturday: { open: "10:00", close: "14:30" } }));
  assert.equal(hours.find((d) => d.day === "Sunday").closed, true);
  const saturday = hours.find((d) => d.day === "Saturday");
  assert.deepEqual([saturday.closed, saturday.open, saturday.close], [false, "10:00", "14:30"]);
});

test("the legacy `closed` flag and isWorking:false are honoured", () => {
  const hours = toCalendarHours([
    { day: "Monday", open: "09:00", close: "17:00", closed: true },
    { day: "Tuesday", open: "09:00", close: "17:00", isWorking: false },
    { day: "Wednesday", open: "09:00", close: "17:00" },
  ]);
  assert.deepEqual(hours.map((d) => d.closed), [true, true, false]);
});

test("missing times default; malformed or inverted windows are closed, not NaN", () => {
  const hours = toCalendarHours([
    { day: "Monday" },
    { day: "Tuesday", open: "9am", close: "5pm" },
    { day: "Wednesday", open: "18:00", close: "09:00" },
  ]);
  assert.deepEqual(hours.map((d) => d.closed), [false, true, true]);
  assert.equal(hours[0].open, "09:00");
});

test("unusable hours fall back to undefined (the calendar's default week)", () => {
  assert.equal(toCalendarHours(undefined), undefined);
  assert.equal(toCalendarHours(null), undefined);
  assert.equal(toCalendarHours({ Monday: "9-5" }), undefined);
  assert.equal(toCalendarHours([]), undefined);
  assert.equal(toCalendarHours([null, 3, "x", { open: "09:00" }]), undefined);
  // The context placeholder (every day closed until hours are saved).
  assert.equal(toCalendarHours(week(Object.fromEntries(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d) => [d, { isClosed: true }])))), undefined);
});

test("the grid range is never empty, whatever the hours", () => {
  assert.deepEqual(calendarGridRange(toCalendarHours(week({ Saturday: { open: "10:00", close: "14:30" } }))), { minHour: 9, maxHour: 17 });
  assert.deepEqual(calendarGridRange([{ day: "Monday", open: "08:00", close: "20:15", closed: false }]), { minHour: 8, maxHour: 21 });
  for (const bad of [
    [],
    [{ day: "Monday", open: "x", close: "y", closed: false }],
    [{ day: "Monday", open: "18:00", close: "09:00", closed: false }],
    [{ day: "Monday", open: "09:00", close: "17:00", closed: true }],
  ]) {
    const { minHour, maxHour } = calendarGridRange(bad);
    assert.ok(maxHour > minHour, JSON.stringify(bad));
  }
});

// ---- Solo owner booking ---------------------------------------------------

test("a solo owner's bookable services mirror the server's staff-assignment rule", () => {
  // r14: the owner is ALWAYS bookable (not only when solo) and pending
  // invitees are never offered - the rules live in manualBookingStaff.ts and
  // are pinned behaviourally in tests/r14-e2e-fixes.test.mjs.
  const calendar = read("../src/components/BookingCalendar.tsx");
  assert.match(calendar, /manualBookingStaffOptions\(/);
  const bookings = read("../src/app/api/bookings/route.ts");
  assert.match(bookings, /if \(staffId === businessId\)|resolveBookableStaff/);
  const server = read("../src/lib/bookingServer.ts");
  assert.match(server, /if \(staffId === businessId\)/);
});

// ---- No commission anywhere ------------------------------------------------------

test("billing shows no commission rate - there is none - and no hard-coded percentage", () => {
  const source = read("../src/components/BillingPanel.tsx");
  assert.doesNotMatch(source, /planCommissionRate|commission\.new|commission\.repeat/);
  assert.match(source, /billing\.commission\.title/);
  assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /\b\d{1,2}\s?%/, "BillingPanel hard-codes a percentage");
  for (const plan of Object.values(PLANS)) assert.equal("commission" in plan, false);
  const people = read("../src/lib/i18n/messages/people.ts");
  assert.doesNotMatch(people, /"payouts\.commission\.(flat|split|none)"/);
  assert.match(people, /"billing\.commission\.title": "No commission\. Ever\."/);
  assert.match(people, /"billing\.commission\.title": "Komisyon yok\. Hiçbir zaman\."/);
});

// ---- Onboarding wizard -------------------------------------------------------

// The old step 5 (policies, insurance, qualifications) and its resume logic
// left the wizard in sign-up v2: those answers are asked in the dashboard
// checklist. The rule that matters is kept - nothing goes public without the
// insurance confirmation and a cancellation policy.
test("a listing cannot be published without insurance and a cancellation policy", async () => {
  // Publishing is "Go live" only (POST /api/account/go-live), which re-checks
  // the checklist on the server; insurance + policy is "needed to go live".
  const { describeChecklist, decideGoLive } = await import("../src/lib/setupChecklist.ts");
  const items = describeChecklist({ matching: { country: "GB" }, extra: {}, hours: [], services: [], staffCount: 0 });
  assert.equal(items.find((item) => item.id === "insurance").requiredFor, "live");
  const decision = decideGoLive({ listing_status: "draft", trust_state: "contact_pending" }, items);
  assert.equal(decision.kind, "not_ready");
  assert.ok(decision.missing.includes("insurance"));
  assert.match(read("../src/app/api/account/go-live/route.ts"), /decideGoLive\(snapshot\.row, serverChecklist\(snapshot\)\)/);
});

// ---- Retired Turkey membership ------------------------------------------------------

test("the Turkey membership is no longer sold anywhere", () => {
  const server = read("../src/lib/subscriptionsServer.ts");
  assert.doesNotMatch(server, /startTrBaseSubscription|syncTrListingVisibility|hasActiveTrBaseSubscription/);
  // Live old memberships are still RECOGNISED (by price id) so their status mirrors.
  assert.match(server, /export function trBasePriceIds/);
  assert.doesNotMatch(read("../src/app/business/login/page.tsx"), /tr-base/, "sign-in never starts a membership");
});

// ---- Staff invite acceptance -----------------------------------------------------

test("accepting an invite assigns existing services and never mirrors foreign or deleted ids", () => {
  const route = read("../src/app/api/account/accept-staff-invite/route.ts");
  assert.match(route, /\.eq\("business_id", businessId\)\s*\.in\("id", pickedIds\)/);
  assert.match(route, /\.filter\(\(service\) => !String\(service\.id \?\? ""\)\)/);
  // Single-use, unexpired, addressed to the caller's verified email.
  assert.match(route, /inviteRow\.status !== "pending"/);
  assert.match(route, /expires_at <= Date\.now\(\)/);
  assert.match(route, /email_confirmed_at/);
  assert.match(route, /!== email/);
  // A move between businesses frees the old seat.
  assert.match(route, /previousBusinessId !== businessId/);
});

// ---- Account deletion ---------------------------------------------------------------

test("business deletion: customers settled before the login goes; team released before anything that can 500", () => {
  const route = read("../src/app/api/account/delete/route.ts");
  // r58 round 6 (H2/N3): customers are refunded, cancelled and told BEFORE
  // the login is deleted (which cascades their bookings away).
  const settle = route.indexOf("await businessSettled(user.uid)");
  const deleteUser = route.indexOf("admin.auth.admin.deleteUser(user.uid)");
  assert.ok(settle > -1 && deleteUser > settle);
  const business = route.slice(route.indexOf("await deleteOfferImages(user.uid)"));
  const team = business.indexOf("await releaseBusinessTeam(");
  const anonymise = business.indexOf('business_name: "Deleted business"');
  const firstFailure = business.indexOf('t("account.deleteFailed")');
  assert.ok(team > -1 && anonymise > team && firstFailure > team);
  // Full refund when the business cancels; the customer is emailed.
  const server = read("../src/lib/ownKeysDeletionServer.ts");
  assert.match(server, /cancelledBy: "business"/);
  assert.match(server, /await sendBookingCancellationEmail\(/);
});

test("staff deletion frees the seat; customer deletion still cancels upcoming bookings", () => {
  const route = read("../src/app/api/account/delete/route.ts");
  assert.match(route, /\(profileRow\?\.role \|\| user\.role\) === "staff"/);
  // r58 round 7 (J1): settled before the login goes (src/lib/accountDeletionServer.ts).
  assert.match(route, /await settleCustomerForDeletion\(uid\)/);
  assert.match(read("../src/lib/accountDeletionServer.ts"), /cancellation_reason: CUSTOMER_DELETED_ACCOUNT_REASON/);
  assert.match(read("../src/lib/bookingEmails.ts"), /CUSTOMER_DELETED_ACCOUNT_REASON = "Customer deleted their account"/);
});

// ---- Clients and staff UI -------------------------------------------------------------

test("clients: real id swap, translated error, restore on a refused delete", () => {
  const clients = read("../src/components/ClientsManager.tsx");
  const data = read("../src/lib/businessData.ts");
  assert.match(data, /\.insert\(row\)\.select\("id"\)\.single\(\)/);
  assert.match(clients, /setSelectedClient\(\(current\) => \(current && current\.id === created\.id/);
  assert.match(clients, /clients\.error\.saveFailed/);
  assert.match(clients, /\[removed, \.\.\.current\]/);
});

test("staff: pending invites open no editor and invite errors show inside the modal", () => {
  const staff = read("../src/components/StaffManager.tsx");
  assert.match(staff, /if \(s\.status !== "Pending Invite"\) setSelectedStaff\(s\)/);
  assert.match(staff, /banner\?\.tone === "error" && \(/);
  assert.match(staff, /banner && !\(isAddStaffOpen && banner\.tone === "error"\)/);
});

// ---- Staff access control (regression) ---------------------------------------------------

test("owner-only APIs refuse staff; staff reads and edits are scoped to their own bookings", () => {
  const owner = [
    "billing/plan", "billing/portal", "billing/sms-credits", "billing/instant-payout", "staff", "business/offers",
    "products", "campaigns", "promotions", "invite-staff", "stripe/connect-status", "shipping-settings",
  ];
  for (const api of owner) {
    const source = read(`../src/app/api/${api}/route.ts`);
    assert.doesNotMatch(source, /requireServerRole\([^)]*["']staff["']/, `${api} must not admit staff`);
    assert.match(source, /requireServerRole\([^)]*["']business["']/, api);
  }
  const bookings = read("../src/app/api/bookings/route.ts");
  assert.match(bookings, /query\.eq\("staff_id", user\.uid\)\.eq\("business_id", staffBusinessId\)/);
  const rules = read("../src/lib/bookingRules.ts");
  assert.match(rules, /String\(booking\.staff_id \|\| ""\) === uid/);
  const auth = read("../src/lib/serverAuth.ts");
  assert.match(auth, /resolved\.isBanned === true/);
});
