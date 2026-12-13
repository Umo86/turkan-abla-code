import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  AGE_ERROR_CODES,
  CUSTOMER_MIN_AGE,
  OWNER_MIN_AGE,
  ageOn,
  checkDobParts,
  checkMinimumAge,
  dobPartsToIso,
  dobYearOptions,
  isoToDobParts,
  londonToday,
  minimumAgeFor,
  parseDateOfBirth,
} from "../src/lib/ageCheck.ts";
import { dobIncompleteMessage, dobInvalidMessage, isAtLeast16, isAtLeast18, underAgeMessage } from "../src/lib/validation.ts";

// Registration age gate: business owners 18 or over, customers 16 or over.
// One function decides it in the browser and on the server; these pin the
// boundaries, and the source pins below keep the server routes calling it
// BEFORE anything is written.

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");

// Midday in London on 29 November 2026 (GMT, so the same calendar day in UTC).
const NOW = new Date("2026-11-29T12:00:00Z");

test("minimum ages: 18 for business owners, 16 for customers", () => {
  assert.equal(OWNER_MIN_AGE, 18);
  assert.equal(CUSTOMER_MIN_AGE, 16);
  assert.equal(minimumAgeFor("business"), 18);
  assert.equal(minimumAgeFor("customer"), 16);
});

test("business owner: an 18th birthday today is allowed, tomorrow is not", () => {
  assert.equal(checkMinimumAge("2008-11-29", OWNER_MIN_AGE, NOW), "ok");
  assert.equal(checkMinimumAge("2008-11-30", OWNER_MIN_AGE, NOW), "under_age");
  assert.equal(checkMinimumAge("2008-11-28", OWNER_MIN_AGE, NOW), "ok");
  assert.equal(checkMinimumAge("2008-12-01", OWNER_MIN_AGE, NOW), "under_age");
  assert.equal(checkMinimumAge("1980-01-01", OWNER_MIN_AGE, NOW), "ok");
  // 17 is under age for a business owner even though it passes for a customer.
  assert.equal(checkMinimumAge("2009-06-15", OWNER_MIN_AGE, NOW), "under_age");
  assert.equal(checkMinimumAge("2009-06-15", CUSTOMER_MIN_AGE, NOW), "ok");
});

test("customer: a 16th birthday today is allowed, tomorrow is not", () => {
  assert.equal(checkMinimumAge("2010-11-29", CUSTOMER_MIN_AGE, NOW), "ok");
  assert.equal(checkMinimumAge("2010-11-30", CUSTOMER_MIN_AGE, NOW), "under_age");
  assert.equal(checkMinimumAge("2010-11-28", CUSTOMER_MIN_AGE, NOW), "ok");
  assert.equal(checkMinimumAge("2015-01-01", CUSTOMER_MIN_AGE, NOW), "under_age");
});

test("leap-day birthdays: the birthday falls on 1 March in a year without 29 February", () => {
  // Born 29 Feb 2008, turning 18 in 2026 (not a leap year).
  assert.equal(checkMinimumAge("2008-02-29", OWNER_MIN_AGE, new Date("2026-02-28T12:00:00Z")), "under_age");
  assert.equal(checkMinimumAge("2008-02-29", OWNER_MIN_AGE, new Date("2026-03-01T12:00:00Z")), "ok");
  // Born 29 Feb 2012, turning 16 in 2028 (a leap year): the day itself counts.
  assert.equal(checkMinimumAge("2012-02-29", CUSTOMER_MIN_AGE, new Date("2028-02-28T12:00:00Z")), "under_age");
  assert.equal(checkMinimumAge("2012-02-29", CUSTOMER_MIN_AGE, new Date("2028-02-29T12:00:00Z")), "ok");
  // Born 1 March: still 17 on 29 Feb of a leap year.
  assert.equal(checkMinimumAge("2010-03-01", OWNER_MIN_AGE, new Date("2028-02-29T12:00:00Z")), "under_age");
  assert.equal(checkMinimumAge("2010-03-01", OWNER_MIN_AGE, new Date("2028-03-01T12:00:00Z")), "ok");
  // 29 February only exists in a leap year.
  assert.equal(checkMinimumAge("2007-02-29", OWNER_MIN_AGE, NOW), "invalid");
  assert.equal(checkMinimumAge("2000-02-29", OWNER_MIN_AGE, NOW), "ok");
  assert.equal(checkMinimumAge("1900-02-29", OWNER_MIN_AGE, NOW), "invalid");
});

test("today is the Europe/London calendar date, whatever the server clock says", () => {
  // 23:30 UTC on 30 June is 00:30 on 1 July in London (BST).
  assert.deepEqual(londonToday(new Date("2026-06-30T23:30:00Z")), { year: 2026, month: 7, day: 1 });
  assert.equal(checkMinimumAge("2008-07-01", OWNER_MIN_AGE, new Date("2026-06-30T23:30:00Z")), "ok");
  assert.equal(checkMinimumAge("2008-07-01", OWNER_MIN_AGE, new Date("2026-06-30T22:30:00Z")), "under_age");
  // Winter: London is UTC, so 23:30 UTC is still the day before.
  assert.deepEqual(londonToday(new Date("2026-12-31T23:30:00Z")), { year: 2026, month: 12, day: 31 });
  assert.equal(checkMinimumAge("2009-01-01", OWNER_MIN_AGE, new Date("2026-12-31T23:30:00Z")), "under_age");
  assert.equal(checkMinimumAge("2009-01-01", OWNER_MIN_AGE, new Date("2027-01-01T00:00:00Z")), "ok");
});

test("future, impossible, malformed and implausible dates are invalid, never 'under age'", () => {
  const invalid = [
    "2026-11-30", // tomorrow
    "2031-01-01", // future
    "2008-02-30", // no such day
    "2008-04-31",
    "2008-13-01", // no such month
    "2008-00-10",
    "2008-01-00",
    "2008-1-5", // not zero-padded
    "29/11/2008",
    "2008-11-29T00:00:00Z",
    "abc",
    "",
    " ",
    "1905-11-29", // 121
    "1800-01-01",
    "0000-01-01",
  ];
  for (const value of invalid) {
    assert.equal(checkMinimumAge(value, OWNER_MIN_AGE, NOW), "invalid", `${JSON.stringify(value)} (18)`);
    assert.equal(checkMinimumAge(value, CUSTOMER_MIN_AGE, NOW), "invalid", `${JSON.stringify(value)} (16)`);
  }
  for (const value of [null, undefined, 20081129, {}, [], true]) {
    assert.equal(checkMinimumAge(value, OWNER_MIN_AGE, NOW), "invalid");
  }
  // Born today is a real date: under age, not invalid. 120 is still plausible.
  assert.equal(checkMinimumAge("2026-11-29", CUSTOMER_MIN_AGE, NOW), "under_age");
  assert.equal(checkMinimumAge("1906-11-29", OWNER_MIN_AGE, NOW), "ok");
  assert.equal(checkMinimumAge("1905-11-30", OWNER_MIN_AGE, NOW), "ok");
});

test("parseDateOfBirth and ageOn", () => {
  assert.deepEqual(parseDateOfBirth("2008-11-29"), { year: 2008, month: 11, day: 29 });
  assert.equal(parseDateOfBirth("2008-11-31"), null);
  assert.equal(ageOn({ year: 2008, month: 11, day: 29 }, { year: 2026, month: 11, day: 29 }), 18);
  assert.equal(ageOn({ year: 2008, month: 11, day: 30 }, { year: 2026, month: 11, day: 29 }), 17);
});

test("the three selects: incomplete, impossible and under-age are told apart", () => {
  assert.equal(checkDobParts({ day: "", month: "", year: "" }, 18, NOW), "incomplete");
  assert.equal(checkDobParts({ day: "29", month: "11", year: "" }, 18, NOW), "incomplete");
  assert.equal(checkDobParts({ day: "31", month: "2", year: "2000" }, 18, NOW), "invalid");
  assert.equal(checkDobParts({ day: "29", month: "11", year: "2008" }, 18, NOW), "ok");
  assert.equal(checkDobParts({ day: "30", month: "11", year: "2008" }, 18, NOW), "under_age");
  assert.equal(checkDobParts({ day: "30", month: "11", year: "2010" }, 16, NOW), "under_age");
  assert.equal(dobPartsToIso({ day: "5", month: "3", year: "1990" }), "1990-03-05");
  assert.equal(dobPartsToIso({ day: "5", month: "", year: "1990" }), "");
  assert.deepEqual(isoToDobParts("1990-03-05"), { day: "5", month: "3", year: "1990" });
  assert.deepEqual(isoToDobParts("nonsense"), { day: "", month: "", year: "" });
  // Every year is offered, including under-age ones, so a minor is told why.
  const years = dobYearOptions(NOW);
  assert.equal(years[0], 2026);
  assert.equal(years.at(-1), 1906);
});

test("the older helpers are the same calculation", () => {
  assert.equal(isAtLeast18("1990-01-01"), true);
  assert.equal(isAtLeast16("1990-01-01"), true);
  assert.equal(isAtLeast18("2999-01-01"), false);
  assert.equal(isAtLeast18("1990-02-31"), false);
  assert.equal(isAtLeast16(""), false);
  assert.match(read("src/lib/validation.ts"), /checkMinimumAge\(dobIso, years\) === "ok"/);
});

test("refusal wording, English and Turkish", () => {
  assert.match(underAgeMessage(18, "en"), /^You are under 18 and cannot register\./);
  assert.match(underAgeMessage(16, "en"), /^You are under 16 and cannot register\./);
  assert.match(underAgeMessage(18, "tr"), /^18 yaşından küçüksünüz ve kayıt olamazsınız\./);
  assert.match(underAgeMessage(16, "tr"), /^16 yaşından küçüksünüz ve kayıt olamazsınız\./);
  for (const locale of ["en", "tr"]) {
    assert.ok(dobIncompleteMessage(locale).length > 10);
    assert.ok(dobInvalidMessage(locale).length > 10);
    assert.notEqual(dobIncompleteMessage(locale), dobInvalidMessage(locale));
  }
  assert.notEqual(underAgeMessage(18, "en"), underAgeMessage(18, "tr"));
});

// ---------------------------------------------------------------------------
// Server rejection. node:test cannot run the Next route handlers (they import
// "server-only" modules), so - like london-time.test.mjs - the routes are
// pinned at the source, and decide() below mirrors the gate they implement
// with the real age function.
// ---------------------------------------------------------------------------

/** Mirror of the age gate in /api/account/bootstrap. */
function decide({ accountType, dateOfBirth, existingProfile = null }, now = NOW) {
  const minimumAge = minimumAgeFor(accountType);
  const confirmed = existingProfile
    ? accountType === "business"
      ? Boolean(existingProfile.ownerAgeVerifiedAt)
      : Boolean(existingProfile.ageVerifiedAt) || Boolean(existingProfile.dateOfBirth)
    : false;
  const dob = typeof dateOfBirth === "string" ? dateOfBirth.trim() : "";
  if (!confirmed && (dob || !existingProfile)) {
    if (!dob) return { status: 400, code: AGE_ERROR_CODES.required };
    const result = checkMinimumAge(dob, minimumAge, now);
    if (result === "invalid") return { status: 400, code: AGE_ERROR_CODES.invalid };
    if (result === "under_age") return { status: 403, code: AGE_ERROR_CODES.underAge };
    return { status: 200, stores: accountType === "business" ? ["ownerAgeVerifiedAt"] : ["dateOfBirth", "birthdayDay", "birthdayMonth", "birthdayConfirmed", "ageVerifiedAt"] };
  }
  return { status: 200, stores: [] };
}

test("server gate: a new business account needs a valid date of birth of 18 or over", () => {
  assert.deepEqual(decide({ accountType: "business" }), { status: 400, code: "age_required" });
  assert.deepEqual(decide({ accountType: "business", dateOfBirth: "" }), { status: 400, code: "age_required" });
  assert.deepEqual(decide({ accountType: "business", dateOfBirth: "2008-02-30" }), { status: 400, code: "dob_invalid" });
  assert.deepEqual(decide({ accountType: "business", dateOfBirth: "2030-01-01" }), { status: 400, code: "dob_invalid" });
  assert.deepEqual(decide({ accountType: "business", dateOfBirth: "2008-11-30" }), { status: 403, code: "under_age" });
  assert.deepEqual(decide({ accountType: "business", dateOfBirth: "2009-11-29" }), { status: 403, code: "under_age" });
  // Passing stores the confirmation only - never the date of birth.
  assert.deepEqual(decide({ accountType: "business", dateOfBirth: "2008-11-29" }), { status: 200, stores: ["ownerAgeVerifiedAt"] });
});

test("server gate: a new customer account needs a valid date of birth of 16 or over", () => {
  assert.deepEqual(decide({ accountType: "customer" }), { status: 400, code: "age_required" });
  assert.deepEqual(decide({ accountType: "customer", dateOfBirth: "2010-11-30" }), { status: 403, code: "under_age" });
  assert.deepEqual(decide({ accountType: "customer", dateOfBirth: "2010-13-30" }), { status: 400, code: "dob_invalid" });
  assert.equal(decide({ accountType: "customer", dateOfBirth: "2010-11-29" }).status, 200);
  // 17: a customer, but not a business owner.
  assert.equal(decide({ accountType: "customer", dateOfBirth: "2009-03-01" }).status, 200);
  assert.equal(decide({ accountType: "business", dateOfBirth: "2009-03-01" }).status, 403);
});

test("server gate: existing accounts are not locked out", () => {
  // Already confirmed: not asked again, nothing rewritten.
  assert.deepEqual(decide({ accountType: "business", existingProfile: { ownerAgeVerifiedAt: 1 } }), { status: 200, stores: [] });
  assert.deepEqual(decide({ accountType: "customer", existingProfile: { dateOfBirth: "1990-01-01" } }), { status: 200, stores: [] });
  // An older profile with nothing on record: this route lets it through (the
  // onboarding wizard asks instead) - but a date it does send is still judged.
  assert.deepEqual(decide({ accountType: "business", existingProfile: {} }), { status: 200, stores: [] });
  assert.deepEqual(decide({ accountType: "business", existingProfile: {}, dateOfBirth: "2012-01-01" }), { status: 403, code: "under_age" });
});

test("bootstrap route: the age gate runs before any write and leaves no trace of a refusal", () => {
  const source = read("src/app/api/account/bootstrap/route.ts");
  const gate = source.indexOf("checkMinimumAge(dateOfBirth, minimumAge)");
  const write = source.indexOf('.upsert(');
  assert.ok(gate > 0, "bootstrap must call checkMinimumAge");
  assert.ok(write > gate, "the age gate must come before the profile upsert");
  assert.match(source, /minimumAgeFor\(isBusiness \? "business" : "customer"\)/);
  assert.match(source, /code: AGE_ERROR_CODES\.underAge, minimumAge \}, \{ status: 403 \}/);
  assert.match(source, /code: AGE_ERROR_CODES\.invalid \}, \{ status: 400 \}/);
  assert.match(source, /code: AGE_ERROR_CODES\.required \}, \{ status: 400 \}/);
  // A new account cannot skip the date of birth.
  assert.match(source, /if \(!ageAlreadyConfirmed && \(dateOfBirth \|\| !existingRow\)\)/);
  // Nothing about a refused applicant is logged, and a business owner's date
  // of birth is never written: only the confirmation timestamp.
  assert.doesNotMatch(source, /console\.(log|info|warn|error)/);
  assert.match(source, /ageConfirmedNow && isBusiness \? \{ ownerAgeVerifiedAt: now \} : \{\}/);
  assert.doesNotMatch(source, /ownerDateOfBirth|ownerBirthday/);
});

test("onboarding route: same rule, before the business row, and no owner birthday is kept", () => {
  const source = read("src/app/api/account/onboarding/route.ts");
  assert.match(source, /checkMinimumAge\(dateOfBirth, CUSTOMER_MIN_AGE\)/);
  // The business half moved to src/lib/businessOnboardingServer.ts (sign-up
  // v2). Same rule: the owner gate runs before ANY businesses write (insert
  // or update), for every account not yet confirmed and not yet onboarded.
  const business = read("src/lib/businessOnboardingServer.ts");
  const ownerGate = business.indexOf("checkMinimumAge(dob, OWNER_MIN_AGE)");
  const insert = business.indexOf('.from("businesses").insert(');
  const update = business.indexOf('.from("businesses").update(');
  assert.ok(ownerGate > 0 && insert > ownerGate && update > ownerGate, "owner age gate must precede every businesses write");
  assert.match(business, /!user\.profile\.ownerAgeVerifiedAt && user\.profile\.onboardingCompleted !== true/);
  // Until it is answered nothing else can be saved.
  assert.match(business, /if \(step !== "account"\) \{\s*return NextResponse\.json\(\{ error: t\("onboarding\.ageRequired"\)/);
  for (const file of [source, business]) {
    assert.doesNotMatch(file, /ownerBirthdayDay|ownerBirthdayMonth/);
    assert.doesNotMatch(file, /isAtLeast1[68]/);
  }
  // Only the fact is kept: the date itself is never written to the profile.
  assert.doesNotMatch(business, /profilePatch\.(ownerDateOfBirth|dateOfBirth) =/);
});

test("profile route: a customer cannot edit their date of birth below the limit", () => {
  const source = read("src/app/api/account/profile/route.ts");
  assert.match(source, /checkMinimumAge\(body\.dateOfBirth, CUSTOMER_MIN_AGE\)/);
});

test("staff invites carry no age gate (unchanged, reported to the owner)", () => {
  assert.doesNotMatch(read("src/app/api/account/accept-staff-invite/route.ts"), /checkMinimumAge|dateOfBirth/);
});

test("sign-up forms ask before any account is created, and send the date to the server", () => {
  // Business sign-up moved to /business/start (BusinessStartWizard + StepAccount).
  const business = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  const accountStep = read("src/components/business-onboarding/StepAccount.tsx");
  const customer = read("src/app/customer/page.tsx");
  // Business: the age check comes before the availability call and sign-up.
  const handler = business.slice(business.indexOf("const submitAccount"));
  const ageCheck = handler.indexOf("checkDobParts(account.dob, OWNER_MIN_AGE)");
  assert.ok(ageCheck > 0);
  assert.ok(ageCheck < handler.indexOf("/api/auth/check-availability"));
  assert.ok(ageCheck < handler.indexOf("registerBusinessWithSupabase("));
  assert.match(accountStep, /minimumAge=\{OWNER_MIN_AGE\}/);
  // Customer: same order (verify later: checkForm runs the 16+ check with the
  // other three fields of the one-screen form).
  const register = customer.slice(customer.indexOf("const handleRegister"));
  assert.ok(register.indexOf("checkForm(true)") > 0);
  assert.ok(register.indexOf("checkForm(true)") < register.indexOf("/api/auth/check-availability"));
  assert.ok(register.indexOf("checkForm(true)") < register.indexOf("registerCustomerWithSupabase("));
  assert.match(customer, /minimumAge=\{CUSTOMER_MIN_AGE\}/);
  for (const source of [business, customer]) assert.match(source, /dateOfBirth/);
  // The staff invite form (still /business/login) asks no date of birth.
  assert.doesNotMatch(read("src/app/business/login/page.tsx"), /DateOfBirthSelect|dateOfBirth/);
  // Never kept beyond the tab: the business date of birth is in sessionStorage
  // only, never in the localStorage draft (shared-device exposure).
  assert.match(business, /window\.sessionStorage\.setItem\(DOB_KEY, iso\)/);
  const draftType = business.slice(business.indexOf("interface StoredDraft"), business.indexOf("function readDraft"));
  assert.doesNotMatch(draftType, /dob|dateOfBirth/i);
});

test("migration 0040 adds nothing the app depends on and stores no date of birth", () => {
  const sql = read("supabase/migrations/0040_owner_age_minimisation.sql");
  assert.doesNotMatch(sql, /add column/i);
  assert.doesNotMatch(sql, /^\s*(delete|drop|truncate)\b/im);
  assert.match(sql, /extra - 'ownerBirthdayDay' - 'ownerBirthdayMonth'/);
});
