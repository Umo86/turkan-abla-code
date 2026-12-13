import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isUkPostcode, isUkPostcodeDistrict, isPostcodeFor, formatUkPostcode, postcodeExample } from "../src/lib/postcode.ts";
import {
  cleanEmail,
  cleanPhone,
  cleanWebsite,
  cleanInstagram,
  cleanPostcode,
  cleanPostcodeDistrict,
  cleanUkCompanyNumber,
  cleanRegistrationNumber,
  cleanTrTaxNumber,
  cleanMersis,
  cleanUkVat,
  isValidTckn,
  maskIdentifier,
  cleanOpeningHours,
  defaultOpeningHours,
  hasOpenDay,
} from "../src/lib/businessFields.ts";
import { decideCountry, storedBusinessCountry } from "../src/lib/countryLock.ts";
import { isBookable, keptSignupCategories } from "../src/lib/businessSetup.ts";
import { slugify } from "../src/lib/slug.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------- postcodes

test("UK postcodes: real formats pass, the spec's junk does not", () => {
  for (const ok of ["N1 9GU", "n19gu", "SW1A 1AA", "EC1A 1BB", "W1A 0AX", "M1 1AE", "B33 8TH", "CR2 6XH", "DN55 1PT", "GIR 0AA"]) {
    assert.equal(isUkPostcode(ok), true, ok);
  }
  for (const bad of ["ZZZ 999", "!!JUNK!!", "12345", "", "N1", "Q1 1AA", "N1 9G"]) {
    assert.equal(isUkPostcode(bad), false, bad);
  }
  assert.equal(formatUkPostcode("sw1a1aa"), "SW1A 1AA");
  assert.equal(postcodeExample("GB"), "N1 9GU");
});

test("UK postcode districts for travel areas", () => {
  for (const ok of ["N1", "SW1A", "E14", "M1", "b33"]) assert.equal(isUkPostcodeDistrict(ok), true, ok);
  for (const bad of ["!!JUNK!!", "N1 9GU", "ZZZ", ""]) assert.equal(isUkPostcodeDistrict(bad), false, bad);
  assert.deepEqual(cleanPostcodeDistrict("!!junk!!", "GB"), { ok: false, error: "invalid_district" });
  assert.deepEqual(cleanPostcodeDistrict("n1", "GB"), { ok: true, value: "N1" });
});

test("European and Turkish postcodes use the country's own format", () => {
  assert.equal(isPostcodeFor("DE", "10115"), true);
  assert.equal(isPostcodeFor("DE", "1011"), false);
  assert.equal(isPostcodeFor("NL", "1012 AB"), true);
  assert.equal(isPostcodeFor("PL", "00-001"), true);
  assert.equal(isPostcodeFor("TR", "34710"), true);
  assert.equal(isPostcodeFor("TR", "N1 9GU"), false);
});

test("a postcode is optional where asked so (Türkiye) and validated when given", () => {
  assert.deepEqual(cleanPostcode("", "TR", false), { ok: true, value: "" });
  assert.deepEqual(cleanPostcode("", "GB", true), { ok: false, error: "required" });
  assert.deepEqual(cleanPostcode("ZZZ 999", "GB", false), { ok: false, error: "invalid_postcode" });
  assert.deepEqual(cleanPostcode("n1 9gu", "GB", true), { ok: true, value: "N1 9GU" });
});

// ---------------------------------------------------------- contact fields

test("phone: E.164 for our markets; '+4412' and premium ranges refused", () => {
  assert.deepEqual(cleanPhone("+4412"), { ok: false, error: "invalid_phone" });
  assert.deepEqual(cleanPhone("12"), { ok: false, error: "invalid_phone" });
  assert.deepEqual(cleanPhone("07911 123456"), { ok: true, value: "+447911123456" });
  assert.deepEqual(cleanPhone("0532 123 45 67", "TR"), { ok: true, value: "+905321234567" });
  assert.deepEqual(cleanPhone("09011 123456"), { ok: false, error: "invalid_phone" }, "UK premium rate");
  assert.deepEqual(cleanPhone("", "GB", false), { ok: true, value: "" });
  assert.deepEqual(cleanPhone("", "GB", true), { ok: false, error: "required" });
});

test("email: 'junk-email' and 'a@b' refused, case folded", () => {
  assert.deepEqual(cleanEmail("junk-email"), { ok: false, error: "invalid_email" });
  assert.deepEqual(cleanEmail("a@b"), { ok: false, error: "invalid_email" });
  assert.deepEqual(cleanEmail(" Owner@Salon.CO.UK "), { ok: true, value: "owner@salon.co.uk" });
});

test("website: 'not a website' and javascript: refused, bare domains accepted, '' clears", () => {
  assert.deepEqual(cleanWebsite("not a website"), { ok: false, error: "invalid_website" });
  assert.deepEqual(cleanWebsite("javascript:alert(1)"), { ok: false, error: "invalid_website" });
  assert.deepEqual(cleanWebsite("ftp://salon.com"), { ok: false, error: "invalid_website" });
  assert.deepEqual(cleanWebsite("localhost"), { ok: false, error: "invalid_website" });
  assert.deepEqual(cleanWebsite("www.salon.co.uk"), { ok: true, value: "https://www.salon.co.uk/" });
  assert.deepEqual(cleanWebsite("https://salon.com/book"), { ok: true, value: "https://salon.com/book" });
  assert.deepEqual(cleanWebsite(""), { ok: true, value: "" });
});

// Merge r23: cleanInstagram now runs the profile editor's normaliser
// (socialLinks.ts) and returns the canonical LINK to store, not the bare
// handle, so the checklist and Profile > Social media save the same value.
test("instagram handle from @name, name or a profile link", () => {
  assert.deepEqual(cleanInstagram("@turkan.abla"), { ok: true, value: "https://www.instagram.com/turkan.abla/" });
  assert.deepEqual(cleanInstagram("turkan.abla"), { ok: true, value: "https://www.instagram.com/turkan.abla/" });
  assert.deepEqual(cleanInstagram("https://www.instagram.com/salon_ayse/"), { ok: true, value: "https://www.instagram.com/salon_ayse/" });
  assert.deepEqual(cleanInstagram("instagram.com/salon_ayse?hl=en"), { ok: true, value: "https://www.instagram.com/salon_ayse/" });
  assert.deepEqual(cleanInstagram(""), { ok: true, value: "" });
  assert.deepEqual(cleanInstagram("not a handle!"), { ok: false, error: "invalid_instagram" });
  assert.deepEqual(cleanInstagram("javascript:alert(1)"), { ok: false, error: "invalid_instagram" });
  assert.deepEqual(cleanInstagram("https://evil.example/instagram.com/x"), { ok: false, error: "invalid_instagram" });
});

// ---------------------------------------------------- company & tax numbers

test("UK company number: 8 digits or 2 letters + 6 digits; required for a limited company", () => {
  assert.deepEqual(cleanUkCompanyNumber("01234567"), { ok: true, value: "01234567" });
  assert.deepEqual(cleanUkCompanyNumber("sc 123456"), { ok: true, value: "SC123456" });
  assert.deepEqual(cleanUkCompanyNumber("OC123456"), { ok: true, value: "OC123456" });
  assert.deepEqual(cleanUkCompanyNumber("!!!"), { ok: false, error: "invalid_company_number" });
  assert.deepEqual(cleanUkCompanyNumber(""), { ok: false, error: "required" });
  assert.deepEqual(cleanRegistrationNumber("!!!"), { ok: false, error: "invalid_registration" });
  assert.deepEqual(cleanRegistrationNumber(""), { ok: true, value: "" });
});

test("Turkish tax number: VKN 10 digits; TCKN only for sole traders and only with valid check digits", () => {
  assert.deepEqual(cleanTrTaxNumber("1234567890", false), { ok: true, value: { value: "1234567890", isTckn: false } });
  assert.equal(isValidTckn("10000000146"), true);
  assert.equal(isValidTckn("10000000147"), false);
  assert.deepEqual(cleanTrTaxNumber("10000000146", true), { ok: true, value: { value: "10000000146", isTckn: true } });
  assert.deepEqual(cleanTrTaxNumber("10000000146", false), { ok: false, error: "invalid_tax_number" });
  assert.deepEqual(cleanMersis("0123456789012345", true), { ok: true, value: "0123456789012345" });
  assert.deepEqual(cleanMersis("123", true), { ok: false, error: "invalid_mersis" });
  assert.deepEqual(cleanUkVat("123 4567 89"), { ok: true, value: "GB123456789" });
  assert.deepEqual(cleanUkVat("GB12"), { ok: false, error: "invalid_vat" });
});

test("masked identifiers never show the full number", () => {
  assert.equal(maskIdentifier("10000000146"), "••••••••146");
  assert.ok(!maskIdentifier("10000000146").includes("10000000"));
});

// ------------------------------------------------------------ opening hours

test("a new business opens Mon-Sat 09:00-18:00, Sunday closed", () => {
  const hours = defaultOpeningHours();
  assert.equal(hours.length, 7);
  assert.deepEqual(hours.filter((day) => !day.isClosed).map((day) => day.day), ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
  assert.ok(hours.every((day) => day.isClosed || (day.open === "09:00" && day.close === "18:00")));
  assert.equal(hasOpenDay(hours), true);
});

test("hours: open before close, at least one open day", () => {
  const allClosed = defaultOpeningHours().map((day) => ({ ...day, isClosed: true }));
  assert.equal(hasOpenDay(allClosed), false);
  assert.deepEqual(cleanOpeningHours(allClosed), { ok: false, errors: { hours: "no_open_day" } });
  const backwards = defaultOpeningHours().map((day) => (day.day === "Monday" ? { ...day, open: "18:00", close: "09:00" } : day));
  const result = cleanOpeningHours(backwards);
  assert.equal(result.ok, false);
  assert.equal(result.errors["hours.Monday"], "invalid_hours");
  assert.equal(cleanOpeningHours(defaultOpeningHours()).ok, true);
});

// ------------------------------------------------------- no empty listings

test("bookable needs a priced active service AND an open day", () => {
  const hours = defaultOpeningHours();
  assert.equal(isBookable({ hours, services: [] }), false);
  assert.equal(isBookable({ hours, services: [{ price_minor: 0, active: true }] }), false, "£0 is not a priced service");
  assert.equal(isBookable({ hours, services: [{ price_minor: 2500, active: false }] }), false);
  assert.equal(isBookable({ hours: hours.map((day) => ({ ...day, isClosed: true })), services: [{ price_minor: 2500, active: true }] }), false);
  assert.equal(isBookable({ hours, services: [{ price_minor: 2500, active: true }] }), true);
});

test("onboarding no longer publishes at wizard finish", () => {
  const route = read("src/app/api/account/onboarding/route.ts");
  assert.doesNotMatch(route, /completed && trSubscribed \? "published"/);
});

// -------------------------------------------------- sign-up categories kept

test("sign-up categories are kept when services are added", () => {
  assert.deepEqual(keptSignupCategories({ signupCategories: ["Hair Styling", "Lashes & Brows", "Botox & Fillers", "Other"] }), ["Hair Styling", "Lashes & Brows", "Botox & Fillers", "Other"]);
  // Businesses onboarded before signupCategories existed fall back to the
  // primary and secondary categories on record.
  assert.deepEqual(keptSignupCategories({ primaryCategory: "Nails", secondaryCategories: ["Waxing", "Nails"] }), ["Nails", "Waxing"]);
  const sync = read("src/lib/servicesServer.ts");
  assert.match(sync, /keptSignupCategories\(extra\)/);
  assert.match(sync, /placeholder: true/);
});

// ------------------------------------------------------------------- slugs

test("slugs handle Turkish letters and never shadow a route", () => {
  assert.equal(slugify("Kırmızı Güzellik Salonu"), "kirmizi-guzellik-salonu");
  assert.equal(slugify("İstanbul Çiçeği"), "istanbul-cicegi");
  assert.equal(slugify("!!!"), "business");
  const migration = read("supabase/migrations/0050_business_slug_backfill.sql");
  assert.match(migration, /where slug is null/);
  assert.match(migration, /'start'/);
  assert.doesNotMatch(migration, /listing_status\s*=/, "the backfill never changes listing status");
});

// ------------------------------------------------------------ country lock

test("country: free until on record, then locked for the owner", () => {
  // Nothing on record yet: the submitted country is taken.
  assert.deepEqual(decideCountry("", "TR"), { country: "TR", refused: false });
  assert.deepEqual(decideCountry(undefined, "DE"), { country: "DE", refused: false });
  // Locked after the first save.
  assert.deepEqual(decideCountry("TR", "TR"), { country: "TR", refused: false });
  assert.deepEqual(decideCountry("TR", undefined), { country: "TR", refused: false });
});

test("TR -> GB and GB -> TR are both refused for a non-admin", () => {
  assert.deepEqual(decideCountry("TR", "GB"), { country: "TR", refused: true });
  assert.deepEqual(decideCountry("GB", "TR"), { country: "GB", refused: true });
  assert.deepEqual(decideCountry("GB", "DE"), { country: "GB", refused: true });
});

test("an admin may change a locked country", () => {
  assert.deepEqual(decideCountry("TR", "GB", true), { country: "GB", refused: false });
  assert.deepEqual(decideCountry("GB", "TR", true), { country: "TR", refused: false });
});

test("the stored country is read from the business row", () => {
  assert.equal(storedBusinessCountry({ matching_profile: { country: "TR" } }), "TR");
  assert.equal(storedBusinessCountry({ matching_profile: {} }), "");
  assert.equal(storedBusinessCountry(null), "");
});

test("the onboarding route never takes a country from the request for a business", () => {
  const server = read("src/lib/businessOnboardingServer.ts");
  const planner = read("src/lib/businessOnboarding.ts");
  // The business country comes from the row (or, before it exists, from the
  // account's sign-up), never from `data`.
  assert.doesNotMatch(planner, /data\.country/);
  // The server reads a submitted country ONLY for an account that never chose
  // one (old wizard, before its country step) - once, then locked.
  const uses = [...server.matchAll(/data\.country/g)].map((match) => match.index);
  const block = server.indexOf("if (needsCountry) {");
  const blockEnd = server.indexOf("const { data: business, error: readError }");
  assert.ok(uses.length > 0 && uses.every((index) => index > block && index < blockEnd));
  assert.match(planner, /The business's own country - never anything in the request/);
  // Old-wizard payloads (which carried matchingProfile.country) are refused.
  assert.match(read("src/app/api/account/onboarding/route.ts"), /if \(body\.version !== 2\)/);
});
