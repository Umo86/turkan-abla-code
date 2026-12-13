import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  BUSINESS_PHONE_UNIQUE_INDEX,
  IDENTITY_ERROR_CODES,
  OTHER_CATEGORY,
  canonicalEmail,
  canonicalPhone,
  cleanOtherCategory,
  displayCategory,
  isBusinessPhoneConflict,
  samePhone,
} from "../src/lib/accountIdentity.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";
import { businessAuthMessages } from "../src/lib/i18n/messages/businessAuth.ts";

// One email and one phone number per business account, and the free-text
// "Other" business type.

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");

test("emails compare trimmed and lower-cased", () => {
  assert.equal(canonicalEmail("  Ayse@Example.COM "), "ayse@example.com");
  assert.equal(canonicalEmail("ayse@example.com"), canonicalEmail("AYSE@EXAMPLE.COM\n"));
  for (const bad of ["", "   ", "not-an-email", "a@b", "a b@c.com", null, undefined, 5]) {
    assert.equal(canonicalEmail(bad), "", JSON.stringify(bad));
  }
});

test("UK numbers typed differently are one number", () => {
  const expected = "+447911123456";
  for (const typed of [
    "+447911123456",
    "+44 7911 123456",
    "+44 (0)7911 123456",
    "+44-7911-123-456",
    "0044 7911 123456",
    "00447911123456",
    "07911 123456",
    "07911-123-456",
    "(07911) 123456",
    "447911123456",
    "+4407911123456",
    "  07911 123 456  ",
  ]) {
    assert.equal(canonicalPhone(typed), expected, typed);
  }
});

test("Turkish numbers typed differently are one number", () => {
  const expected = "+905321234567";
  for (const typed of ["+905321234567", "+90 532 123 45 67", "+90 (532) 123-45-67", "0090 532 123 45 67", "+9005321234567"]) {
    assert.equal(canonicalPhone(typed), expected, typed);
  }
  // National format needs the country it was typed in.
  assert.equal(canonicalPhone("0532 123 45 67", "TR"), expected);
  assert.equal(canonicalPhone("(0532) 123 45 67", "tr"), expected);
  assert.notEqual(canonicalPhone("0532 123 45 67", "GB"), expected);
});

test("things that are not phone numbers never match anything", () => {
  for (const bad of ["", " ", "abc", "123", "+", "+0123456789", "07911", "call me", null, undefined, "+44 7911 123456 ext 5"]) {
    assert.equal(canonicalPhone(bad), "", JSON.stringify(bad));
  }
  assert.equal(samePhone("", ""), false);
  assert.equal(samePhone("abc", "abc"), false);
  assert.equal(samePhone("07911 123456", "+44 7911 123456"), true);
  assert.equal(samePhone("07911 123456", "07911 123457"), false);
  assert.equal(samePhone("0532 123 45 67", "+90 532 123 45 67", "TR"), true);
});

test("a unique-index violation on the business phone is recognised as 'taken'", () => {
  const raced = { code: "23505", message: `duplicate key value violates unique constraint "${BUSINESS_PHONE_UNIQUE_INDEX}"` };
  assert.equal(isBusinessPhoneConflict(raced), true);
  assert.equal(isBusinessPhoneConflict({ message: raced.message }), true);
  assert.equal(isBusinessPhoneConflict({ code: "23505", message: 'duplicate key value violates unique constraint "businesses_slug_key"' }), false);
  assert.equal(isBusinessPhoneConflict(new Error("fetch failed")), false);
  assert.equal(isBusinessPhoneConflict(null), false);
});

test("duplicate decision: one business account per phone number", () => {
  // Mirror of isBusinessPhoneTaken(): equality on the canonical number among
  // BUSINESS profiles, excluding the caller's own row.
  const profiles = [
    { id: "owner-1", role: "business", phone_number: "+447911123456" },
    { id: "customer-1", role: "customer", phone_number: "+447700900123" },
    { id: "owner-2", role: "business", phone_number: null },
  ];
  const taken = (typed, exceptId, country = "GB") => {
    const phone = canonicalPhone(typed, country);
    return Boolean(phone) && profiles.some((row) => row.role === "business" && row.phone_number === phone && row.id !== exceptId);
  };
  assert.equal(taken("07911 123456"), true, "same number, national format");
  assert.equal(taken("0044 7911 123456"), true, "same number, 00 prefix");
  assert.equal(taken("+44 (0)7911 123-456"), true, "same number, punctuation");
  assert.equal(taken("07911 123456", "owner-1"), false, "their own number is not a conflict");
  assert.equal(taken("07700 900123"), false, "a customer's number does not block a business");
  assert.equal(taken("07911 123457"), false);
  assert.equal(taken(""), false, "no number, no conflict");
  assert.equal(taken("not a number"), false);
});

test("the routes enforce it: early check, creation, later changes, and the index", () => {
  const availability = read("src/app/api/auth/check-availability/route.ts");
  assert.match(availability, /enforceDurableRateLimit\(`check-availability:\$\{ip\}`/);
  assert.match(availability, /isBusinessPhoneTaken\(admin, canonical\)/);
  assert.match(availability, /body\.accountType === "business"/);
  assert.match(availability, /code: IDENTITY_ERROR_CODES\.phoneTaken/);
  assert.match(availability, /code: IDENTITY_ERROR_CODES\.emailTaken/);

  const bootstrap = read("src/app/api/account/bootstrap/route.ts");
  assert.match(bootstrap, /isBusinessPhoneTaken\(admin, phoneNumber, user\.uid\)/);
  assert.match(bootstrap, /isBusinessPhoneConflict\(error\)/);
  assert.ok(bootstrap.indexOf("isBusinessPhoneTaken(") < bootstrap.indexOf(".upsert("));
  // Only business accounts: a customer's number stays plain contact info.
  assert.match(bootstrap, /if \(isBusiness && phoneNumber &&/);

  const profile = read("src/app/api/account/profile/route.ts");
  assert.match(profile, /user\.role === "business" && formatted !== user\.profile\.phoneNumber && await isBusinessPhoneTaken/);
  assert.match(profile, /isBusinessPhoneConflict\(error\)/);

  const businessProfile = read("src/app/api/account/business-profile/route.ts");
  assert.match(businessProfile, /isBusinessPhoneTaken\(admin, canonical, user\.uid\)/);
  assert.match(businessProfile, /isBusinessPhoneConflict\(phoneError\)/);

  const helper = read("src/lib/businessIdentityServer.ts");
  assert.match(helper, /\.eq\("role", "business"\)\.eq\("phone_number", phone\)/);

  const sql = read("supabase/migrations/0041_business_phone_unique.sql");
  assert.match(sql, new RegExp(`create unique index ${BUSINESS_PHONE_UNIQUE_INDEX}`));
  assert.match(sql, /where role = 'business' and phone_number is not null and phone_number <> ''/);
  // Existing duplicates skip the index instead of failing or deleting.
  assert.match(sql, /if duplicate_groups > 0 then\s+raise notice/);
  assert.equal(IDENTITY_ERROR_CODES.phoneTaken, "phone_taken");
});

test("duplicate messages reveal nothing beyond 'already registered'", () => {
  assert.equal(apiMessages.en["account.phoneTaken"], "This phone number is already linked to another account.");
  assert.equal(apiMessages.tr["account.phoneTaken"], "Bu telefon numarası zaten başka bir hesaba bağlı.");
  assert.equal(businessAuthMessages.en["error.accountExists"], "This email address is already registered. Sign in instead.");
  assert.equal(businessAuthMessages.tr["error.accountExists"], "Bu e-posta adresi zaten kayıtlı. Bunun yerine giriş yapın.");
  assert.equal(businessAuthMessages.en["error.phoneTaken"], apiMessages.en["account.phoneTaken"]);
  assert.equal(businessAuthMessages.tr["error.phoneTaken"], apiMessages.tr["account.phoneTaken"]);
});

test("'Other' business type: plain text, trimmed, 2 to 60 characters", () => {
  assert.equal(cleanOtherCategory("  Henna artist  "), "Henna artist");
  assert.equal(cleanOtherCategory("Henna    and\n\tbody art"), "Henna and body art");
  assert.equal(cleanOtherCategory("Kına sanatçısı"), "Kına sanatçısı");
  assert.equal(cleanOtherCategory("ab"), "ab");
  assert.equal(cleanOtherCategory("a".repeat(60)), "a".repeat(60));
  // Too short, too long, empty, not text.
  for (const bad of ["", " ", "a", " a ", "a".repeat(61), null, undefined, 42, {}, ["Henna"]]) {
    assert.equal(cleanOtherCategory(bad), "", JSON.stringify(bad));
  }
  // No HTML: angle brackets never survive, so nothing can be a tag.
  const cleaned = cleanOtherCategory('<script>alert("x")</script>Henna');
  assert.doesNotMatch(cleaned, /[<>]/);
  assert.equal(cleanOtherCategory("<b>Henna</b>"), "bHenna/b");
  assert.equal(cleanOtherCategory("<>"), "");
  assert.equal(cleanOtherCategory("Henna\u0000artist"), "Henna artist");
});

test("'Other' is shown as the owner's own words, and only then", () => {
  assert.equal(OTHER_CATEGORY, "Other");
  assert.equal(displayCategory("Other", "Henna artist"), "Henna artist");
  assert.equal(displayCategory("Other", ""), "Other");
  assert.equal(displayCategory("Other", "x"), "Other");
  assert.equal(displayCategory("Nails", "Henna artist"), "Nails");
  assert.equal(displayCategory(undefined, "Henna artist"), "");
});

test("'Other' is required and validated on the server, and never becomes a category", () => {
  const bootstrap = read("src/app/api/account/bootstrap/route.ts");
  assert.match(bootstrap, /signupCategory === OTHER_CATEGORY && !signupOtherCategory/);
  // Business sign-up v2: the rule lives in the shared step planner (used by
  // /api/account/onboarding and the browser); "Other" needs the owner's words
  // on step 3 (category) and step 2 (business kind), and is cleared otherwise.
  const planner = read("src/lib/businessOnboarding.ts");
  assert.match(planner, /categories\.includes\(OTHER_CATEGORY\) && !other\) errors\.otherCategory/);
  assert.match(planner, /plan\.extra\.otherCategory = categories\.includes\(OTHER_CATEGORY\) \? other : null/);
  assert.match(planner, /kind === "other" && !kindOther\) errors\.businessKindOther/);
  const businessProfile = read("src/app/api/account/business-profile/route.ts");
  assert.match(businessProfile, /nextCategory === OTHER_CATEGORY/);
  assert.match(businessProfile, /merged\.otherCategory = null/);
  // Display only: the public payload carries it beside the category, and the
  // list of categories used by search stays exactly as it was.
  const publicApi = read("src/app/api/businesses/route.ts");
  // r23 (QA H4): the category is the owner's chosen one (chosenPrimaryCategory).
  assert.match(publicApi, /otherCategory: chosenPrimaryCategory\(extra\) === OTHER_CATEGORY \? cleanOtherCategory\(extra\.otherCategory\) : ""/);
  const constants = read("src/lib/constants.ts");
  assert.doesNotMatch(constants, /otherCategory/);
});
