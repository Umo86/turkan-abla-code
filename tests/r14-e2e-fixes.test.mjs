import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { manualBookingStaffOptions, isActiveTeamMember } from "../src/lib/manualBookingStaff.ts";
import { staffMayTakeService, earliestBookableMillis } from "../src/lib/bookingRules.ts";
import { resolveOwnerName } from "../src/lib/ownerName.ts";
import { getMissingPersonalFields, personalFieldsFor } from "../src/lib/profileCompletion.ts";
import { describeBusinessSetup } from "../src/lib/businessSetup.ts";
import { canonicalServiceCategory, canonicalServiceCategories, serviceCategories } from "../src/lib/constants.ts";
import { formatMoney, formatTime, formatDateTime } from "../src/lib/i18n/format.ts";
import { findQuietHours, mergeQuietRules } from "../src/lib/quietHours.ts";
import { publicPostcode } from "../src/lib/publicDataSafety.mjs";

// Regression pins for the 2026-11-25 end-to-end business sign-up reports
// (UK salon in English, Istanbul studio in Turkish).

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

// ---- Owner can book from the calendar ---------------------------------------

const BIZ = "biz-1";
const catalogue = [
  { id: "s-any", name: "Blow dry", priceMinor: 3000, durationMinutes: 30, active: true, staffIds: [] },
  { id: "s-sara", name: "Women's cut", priceMinor: 4500, durationMinutes: 45, active: true, staffIds: ["sara-invite"] },
  { id: "s-off", name: "Retired", priceMinor: 100, durationMinutes: 10, active: false, staffIds: [] },
];

test("calendar staff picker: owner first with every active service, pending invitees excluded", () => {
  const options = manualBookingStaffOptions({
    businessId: BIZ,
    ownerName: "Me",
    team: [{ id: "sara-invite", name: "Sara", status: "Pending Invite" }],
    catalogue,
  });
  assert.equal(options.length, 1, "a pending invitee cannot take bookings, so is not offered");
  assert.equal(options[0].id, BIZ);
  assert.equal(options[0].isOwner, true);
  assert.deepEqual(options[0].services.map((s) => s.name), ["Blow dry", "Women's cut"], "owner takes any active service, even one tied to an invitee");
});

test("calendar staff picker: active staff get open + assigned services; prices from the live catalogue", () => {
  const options = manualBookingStaffOptions({
    businessId: BIZ,
    ownerName: "Me",
    team: [{ id: "sara-invite", name: "Sara", status: "Active" }, { id: "jo", name: "Jo", status: "Active" }],
    catalogue,
  });
  assert.deepEqual(options.map((o) => o.id), [BIZ, "sara-invite", "jo"]);
  assert.deepEqual(options[1].services.map((s) => s.name), ["Blow dry", "Women's cut"]);
  assert.deepEqual(options[2].services.map((s) => s.name), ["Blow dry"]);
  assert.equal(options[1].services[1].price, 45, "major units straight from priceMinor - an edited price shows at once");
  assert.equal(isActiveTeamMember({ status: "Pending Invite" }), false);
  assert.equal(isActiveTeamMember({}), true, "missing status is the legacy Active default");
});

test("server staff/service rule: owner on the dashboard may take any service; customers respect assignment", () => {
  assert.equal(staffMayTakeService({ staffId: "x", businessId: BIZ, assignedStaff: [], dashboardBooking: false }), true, "open to any staff");
  assert.equal(staffMayTakeService({ staffId: "sara", businessId: BIZ, assignedStaff: ["sara"], dashboardBooking: false }), true);
  assert.equal(staffMayTakeService({ staffId: "jo", businessId: BIZ, assignedStaff: ["sara"], dashboardBooking: true }), false, "a team member still needs the assignment");
  assert.equal(staffMayTakeService({ staffId: BIZ, businessId: BIZ, assignedStaff: ["sara"], dashboardBooking: true }), true, "owner from the dashboard");
  assert.equal(staffMayTakeService({ staffId: BIZ, businessId: BIZ, assignedStaff: ["sara"], dashboardBooking: false }), false, "a customer cannot bypass assignment by picking the owner");
});

test("/api/bookings uses the shared rule and says why a pending invitee is refused", () => {
  const route = read("../src/app/api/bookings/route.ts");
  assert.match(route, /staffMayTakeService\(\{ staffId, businessId, assignedStaff: service\.staff_ids, dashboardBooking: businessCreated \}\)/);
  assert.match(route, /t\("bookings\.staffNotBookable"\)/);
  const calendar = read("../src/components/BookingCalendar.tsx");
  assert.match(calendar, /manualBookingStaffOptions\(\{/);
  assert.doesNotMatch(calendar, /if \(team\.length > 0 \|\| !businessId\) return team;/, "the owner is no longer offered only when solo");
});

// ---- Minimum notice ----------------------------------------------------------

test("minimum notice: earliest bookable instant is now + lead time, never earlier than now", () => {
  const now = Date.UTC(2026, 10, 25, 13, 20);
  assert.equal(earliestBookableMillis(now, 2), now + 2 * 3600_000);
  assert.equal(earliestBookableMillis(now, 0), now);
  assert.equal(earliestBookableMillis(now, -5), now, "negative is zero");
  assert.equal(earliestBookableMillis(now, "junk"), now);
  assert.equal(earliestBookableMillis(now, 99999), now + 2160 * 3600_000, "clamped to the editor's 90-day max");
});

test("minimum notice is applied to the slot picker and enforced for customer bookings", () => {
  const bookings = read("../src/lib/bookings.ts");
  assert.match(bookings, /earliestBookableMillis\(opts\.nowMs \?\? Date\.now\(\), opts\.leadTimeHours\)/);
  const modal = read("../src/components/BookingModal.tsx");
  // r23 (QA H1): the initial load and the post-error refresh now share ONE
  // slot computation (loadFreeSlots, which also serves the "any available"
  // pool), so the lead time is passed once and both paths use it.
  assert.equal((modal.match(/leadTimeHours: service\.leadTimeHours/g) || []).length, 1, "the shared slot computation passes the lead time");
  assert.equal((modal.match(/await loadFreeSlots\(\)/g) || []).length, 2, "both the load and the refresh use it");
  const route = read("../src/app/api/bookings/route.ts");
  assert.match(route, /!businessCreated && start < earliestBookableMillis\(Date\.now\(\), service\.lead_time_hours\)/);
  const intent = read("../src/app/api/payments/booking-intent/route.ts");
  assert.match(intent, /earliestBookableMillis\(Date\.now\(\), service\.lead_time_hours\)/);
});

test("closed days are greyed out in the customer date strip", () => {
  const modal = read("../src/components/BookingModal.tsx");
  assert.match(modal, /const closed = !away && isClosedDay\(d\)/);
  assert.match(modal, /disabled=\{unavailable\}/);
});

// ---- Names and personal details ----------------------------------------------

test("owner name keeps the split typed at signup", () => {
  assert.deepEqual(resolveOwnerName({ signupFirst: "TEST Bella", signupLast: "Tester", displayName: "TEST Bella Tester" }), { firstName: "TEST Bella", lastName: "Tester" });
  assert.deepEqual(resolveOwnerName({ savedFirst: "Ayşe", savedLast: "Yılmaz", signupFirst: "x", signupLast: "y" }), { firstName: "Ayşe", lastName: "Yılmaz" }, "profile-editor names win");
  assert.deepEqual(resolveOwnerName({ displayName: "Mary Ann Smith" }), { firstName: "Mary Ann", lastName: "Smith" }, "legacy: split at the LAST space");
  assert.deepEqual(resolveOwnerName({ displayName: "Cher" }), { firstName: "Cher", lastName: "" });
  assert.deepEqual(resolveOwnerName({}), { firstName: "", lastName: "" });
});

test("personal-details banner: a business owner's onboarding answers count, sex/DOB not asked", () => {
  assert.deepEqual(personalFieldsFor("business"), ["fullName", "location", "country", "postcode", "address"]);
  const fromOnboarding = {
    role: "business",
    displayName: "TEST Bella Tester",
    matchingProfile: { country: "TR", city: "İstanbul", postcode: "34710" },
    businessAddress: "Moda Cd. 1",
  };
  assert.deepEqual(getMissingPersonalFields(fromOnboarding), [], "nothing left to ask - the banner clears");
  assert.deepEqual(getMissingPersonalFields({ role: "business", displayName: "A B" }), ["location", "country", "postcode", "address"]);
  // Customers are unchanged.
  assert.deepEqual(getMissingPersonalFields({ role: "customer", name: "A" }), ["sex", "dob", "location", "country", "postcode", "address"]);
});

test("dashboard hands the banner the camelCase profile plus the business row", () => {
  const page = read("../src/app/dashboard/page.tsx");
  assert.match(page, /displayName: row\.display_name/);
  assert.match(page, /matchingProfile: business\.matching_profile/);
  assert.match(page, /businessAddress: businessExtra\.businessAddress/);
  const context = read("../src/context/BusinessContext.tsx");
  assert.match(context, /mobile: String\(extra\.ownerMobile \|\| profile\.phone_number \|\| ""\)/, "the saved mobile survives a reload");
});

// ---- Turkey gating -----------------------------------------------------------

test("Turkey: no gift-card setup step (gift cards are sold online)", () => {
  const ids = (onlinePayments) => describeBusinessSetup({ staffCount: 0, serviceCount: 0, onlinePayments }).map((s) => s.id);
  assert.ok(ids(true).includes("giftcards"));
  assert.ok(!ids(false).includes("giftcards"));
  assert.ok(ids(undefined).includes("giftcards"), "unknown market keeps the old behaviour");
});

test("Turkey: shop, orders, vouchers, shipping, deposits and SMS top-ups are hidden", () => {
  const page = read("../src/app/dashboard/page.tsx");
  assert.match(page, /const onlineCommerce = country === null \|\| takesOnlinePayments\(country\)/);
  assert.match(page, /\{onlineCommerce && <ShippingSettingsPanel \/>\}/);
  const catalogueUi = read("../src/components/ServiceCatalogue.tsx");
  assert.match(catalogueUi, /const onlinePayments = takesOnlinePayments\(country\)/);
  // r51: also hidden for a cash-only business (a short note links to card payments).
  assert.match(catalogueUi, /\{onlinePayments && \(cardsAccepted !== false \|\| draft\.deposit\.type !== "none"\) && \(\n\s*<div className="mt-5 rounded-2xl border/);
  const billing = read("../src/components/BillingPanel.tsx");
  // 5 Dec 2026: the same plans everywhere - SMS packs follow the plan's
  // allowance, not the country.
  assert.match(billing, /const canBuySms = summary\?\.limits\?\.sms !== false && smsIncluded > 0/);
  assert.doesNotMatch(billing, /TrMembership|kind === "membership"|billing\.membership\./);
  const overview = read("../src/components/DashboardOverview.tsx");
  // r52: shop takings appear only when the server says the plan has the shop
  // (no separate "Online shop" card any more).
  assert.match(overview, /summary\.shopIncluded && summary\.month\.shopMinor > 0/);
  assert.doesNotMatch(overview, /overview\.stat\.onlineShop/);
});

// ---- Categories --------------------------------------------------------------

test("legacy profile category spellings map onto the one category list", () => {
  assert.equal(canonicalServiceCategory("Lashes and Brows"), "Lashes & Brows");
  assert.equal(canonicalServiceCategory("Facial and Skin"), "Facials & Skin");
  assert.equal(canonicalServiceCategory("Massage"), "Spa & Massage");
  assert.equal(canonicalServiceCategory("My custom thing"), "My custom thing");
  assert.deepEqual(canonicalServiceCategories(["Spa", "Massage", "Nails"]), ["Spa & Massage", "Nails"]);
  for (const value of ["Lashes and Brows", "Facial and Skin", "Botox and Fillers", "Spa", "Massage"]) {
    assert.ok(serviceCategories.includes(canonicalServiceCategory(value)), value);
  }
  const context = read("../src/context/BusinessContext.tsx");
  assert.doesNotMatch(context, /"Lashes and Brows"/, "no second hand-typed category list");
});

// ---- Formatting --------------------------------------------------------------

test("lira prices use Turkish grouping everywhere; times are 24-hour", () => {
  assert.equal(formatMoney(150000, "TRY", { alwaysPence: true }), "₺1.500,00");
  assert.equal(formatMoney(0, "TRY", { alwaysPence: true }), "₺0,00");
  assert.equal(formatMoney(4500, "GBP", { alwaysPence: true }), "£45.00");
  assert.equal(formatTime("en", "13:30"), "13:30");
  assert.match(formatDateTime("en", new Date(Date.UTC(2026, 10, 25, 14, 5))), /\d{2}:\d{2}$/);
  for (const file of ["../src/components/ServiceCatalogue.tsx", "../src/components/BusinessOrders.tsx", "../src/components/ClientsManager.tsx", "../src/components/DiscountsManager.tsx"]) {
    assert.doesNotMatch(read(file), /\.toFixed\(2\)/, `${file} formats money by hand`);
  }
});

// ---- Quiet hours ---------------------------------------------------------------

test("quiet hours: today is not dropped for being shorter, and rule days read in week order", () => {
  // 2026-11-25 is a Wednesday; open Tue-Sat 09-17; it is 13:20.
  const hours = ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => ({ day, open: "09:00", close: "17:00" }));
  const result = findQuietHours({ businessHours: hours, bookings: [], todayStr: "2026-11-25", nowMinutes: 13 * 60 + 20 });
  assert.equal(result.windows[0].dayName, "Wednesday", "today's remaining hours are listed first");
  const merged = mergeQuietRules([], result.windows.slice(1), 15, "Quiet hours");
  assert.deepEqual(merged[0].days, ["Thursday", "Friday", "Saturday"]);
  const unordered = mergeQuietRules([], [
    { dateStr: "2026-12-01", dayName: "Tuesday", startMinutes: 600, endMinutes: 660, utilisation: 0 },
    { dateStr: "2026-11-26", dayName: "Thursday", startMinutes: 600, endMinutes: 660, utilisation: 0 },
  ].reverse(), 15, "Quiet hours");
  assert.deepEqual(unordered[0].days, ["Tuesday", "Thursday"]);
});

test("quiet hours: no one-click discount while the diary is empty", () => {
  const card = read("../src/components/QuietHoursInsight.tsx");
  assert.match(card, /result\.bookingCount === 0 \? null : uncovered\.length > 0/);
});

// ---- Public listing privacy and owner preview ----------------------------------

test("postcode on a listing: full only when the address is published", () => {
  assert.equal(publicPostcode("E1 6AN", false), "E1");
  assert.equal(publicPostcode("e16an", false), "E1");
  assert.equal(publicPostcode("SW1A 1AA", false), "SW1A");
  assert.equal(publicPostcode("E1 6AN", true), "E1 6AN");
  assert.equal(publicPostcode("34710", false), "", "a Turkish code is a neighbourhood - withheld");
  assert.equal(publicPostcode("34710", true), "34710");
  assert.equal(publicPostcode("", false), "");
});

test("owner preview: only the signed-in owner gets an unpublished page", () => {
  const route = read("../src/app/api/businesses/route.ts");
  assert.match(route, /preview = Boolean\(viewer && viewer\.uid === row\.id && viewer\.role === "business"\)/);
  assert.match(route, /if \(!row \|\| \(!isPublishedBusinessRow\(row\) && !preview\)\)/);
});

// ---- Payment setup errors -------------------------------------------------------

test("Stripe setup failures return a translated, specific message (not a raw 500)", () => {
  for (const file of ["../src/app/api/billing/plan/route.ts", "../src/app/api/stripe/create-connect-account/route.ts"]) {
    const source = read(file);
    assert.match(source, /paymentSetupError\(error, \{ fallback: t\(/, file);
  }
  const api = read("../src/lib/i18n/messages/api.ts");
  assert.equal((api.match(/"billing\.paymentsUnavailable":/g) || []).length, 2, "EN and TR");
  assert.equal((api.match(/"stripe\.connectUnavailable":/g) || []).length, 2, "EN and TR");
});

test("staff invite: the list only says 'sent' when the email went out", () => {
  const route = read("../src/app/api/invite-staff/route.ts");
  assert.equal((route.match(/recordInviteEmail\(admin, [a-zA-Z]+, "failed"\)/g) || []).length, 4);
  const ui = read("../src/components/StaffManager.tsx");
  assert.match(ui, /s\.inviteEmailStatus === "failed"\n\s*\? t\("staff\.inviteEmailFailedOn"/);
});
