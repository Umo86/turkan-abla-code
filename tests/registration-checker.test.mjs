import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { checkMinimumAge } from "../src/lib/ageCheck.ts";
import { canonicalPhone, cleanOtherCategory } from "../src/lib/accountIdentity.ts";

// Checker pass on the registration changes (age gate, "Other", one phone per
// business, job drafts): the edges the first tests did not pin, and the
// privacy/abuse fixes made on top.

const src = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");
const at = (iso) => new Date(iso);

test("age: Europe/London 'today' around both 2026 clock changes and midnight", () => {
  // 29 Mar 2026: BST starts. 22:59Z = 23:59 London on the 29th; 23:30Z = 00:30 on the 30th.
  assert.equal(checkMinimumAge("2008-03-30", 18, at("2026-03-29T22:59:00Z")), "under_age");
  assert.equal(checkMinimumAge("2008-03-30", 18, at("2026-03-29T23:30:00Z")), "ok");
  // 25 Oct 2026: BST ends, so 23:59Z is still the 25th in London.
  assert.equal(checkMinimumAge("2008-10-26", 18, at("2026-10-25T23:59:59Z")), "under_age");
  assert.equal(checkMinimumAge("2008-10-26", 18, at("2026-10-26T00:00:00Z")), "ok");
  // Summer: 23:30Z is already the next day in London.
  assert.equal(checkMinimumAge("2010-07-02", 16, at("2026-07-01T23:30:00Z")), "ok");
  assert.equal(checkMinimumAge("2010-07-02", 16, at("2026-07-01T22:30:00Z")), "under_age");
  // New year.
  assert.equal(checkMinimumAge("2008-12-31", 18, at("2026-12-31T00:00:00Z")), "ok");
  assert.equal(checkMinimumAge("2009-01-01", 18, at("2026-12-31T23:59:00Z")), "under_age");
});

test("age: 29 February births and malformed input", () => {
  assert.equal(checkMinimumAge("2008-02-29", 18, at("2026-02-28T23:59:59Z")), "under_age");
  assert.equal(checkMinimumAge("2008-02-29", 18, at("2026-03-01T00:00:00Z")), "ok");
  assert.equal(checkMinimumAge("2008-02-29", 16, at("2024-02-29T12:00:00Z")), "ok");
  assert.equal(checkMinimumAge("2007-02-29", 16), "invalid");
  for (const bad of [" 2008-11-29", "2008-11-29 ", "2008-11-29\n", "２００８-11-29", "2008-1-29", "20081129", 20081129, 2008.5, "2008-11-29T00:00", "9".repeat(100000), null, {}, ["2008-11-29"]]) {
    assert.equal(checkMinimumAge(bad, 18), "invalid", String(bad).slice(0, 20));
  }
});

test("phone: one number, one canonical form; letters, extensions and fragments refused", () => {
  for (const typed of ["+44 7911 123456", "0044 7911 123456", "07911 123456", "(07911) 123-456", "+44 (0)7911 123456", "0044 (0)7911123456", "+4407911123456", "+44 07911 123456", "447911123456", "+44-7911-123456"]) {
    assert.equal(canonicalPhone(typed), "+447911123456", typed);
  }
  for (const typed of ["+90 532 123 45 67", "0090 532 123 45 67"]) assert.equal(canonicalPhone(typed), "+905321234567", typed);
  assert.equal(canonicalPhone("0532 123 45 67", "TR"), "+905321234567");
  for (const bad of ["07911", "079111234567890", "07911 123456 ext 12", "O7911 123456", "+44 7911 123456#", "٠٧٩١١١٢٣٤٥٦"]) {
    assert.equal(canonicalPhone(bad), "", bad);
  }
});

test("'Other' description: invisible and direction-changing characters are removed", () => {
  assert.equal(cleanOtherCategory("henna\u202E artist"), "henna artist");
  assert.equal(cleanOtherCategory("\u200B\u200Bab\uFEFF"), "ab");
  assert.equal(cleanOtherCategory("a\u2066b\u2069c"), "abc");
  assert.equal(cleanOtherCategory("line\u2028two"), "line two");
  assert.equal(cleanOtherCategory("\u200B\u200B"), "");
  assert.equal(cleanOtherCategory("kına sanatçısı 🙂"), "kına sanatçısı 🙂");
});

test("bootstrap: an applicant refused for age leaves no sign-in identity and no job draft", () => {
  const route = src("src/app/api/account/bootstrap/route.ts");
  const refusal = route.indexOf("if (ageResult === \"under_age\")");
  const forget = route.indexOf("forgetRefusedApplicant(admin, user.uid, request, refused, ");
  const upsert = route.indexOf('from("profiles").upsert(');
  assert.ok(refusal > 0 && forget > refusal && forget < upsert, "cleanup runs in the refusal branch, before any write");
  assert.match(route, /if \(!existingRow\) await forgetRefusedApplicant/);
  assert.match(route, /admin\.auth\.admin\.deleteUser\(uid\)/);
  assert.match(route, /deleteDraftPhotos\(draft\.id\)/);
  assert.match(route, /clearedDraftCookie\(\)/);
  const helper = route.slice(route.indexOf("async function forgetRefusedApplicant"));
  assert.doesNotMatch(helper.slice(0, helper.indexOf("\n}\n")), /console\./, "nothing about the applicant is logged");
});

test("customer sign-up: an age refusal throws away the job she filled in", () => {
  const page = src("src/app/customer/page.tsx");
  const handler = page.slice(page.indexOf("const refuseForAge = () => {"));
  assert.match(handler.slice(0, 400), /void discardJobDraft\(\);/);
  const client = src("src/lib/jobDraftClient.ts");
  assert.match(client, /export async function discardJobDraft[\s\S]*clearLocalJobDraft\(\);[\s\S]*method: "DELETE"/);
});

test("anonymous draft photos: capped across all visitors, adopted by pathname only", () => {
  const upload = src("src/app/api/uploads/job-photo/route.ts");
  assert.match(upload, /enforceDurableRateLimit\("job-photo-draft:all", JOB_DRAFT_UPLOADS_PER_HOUR_ALL/);
  const server = src("src/lib/jobDraftServer.ts");
  assert.match(server, /copy\(`job-photos\/\$\{draftFolder\}\/\$\{name\}\.jpg`/);
  assert.doesNotMatch(server, /copy\(url,/);
});

test("draft cookie is renewed on every save; posting needs a real customer profile", () => {
  const draft = src("src/app/api/jobs/draft/route.ts");
  assert.match(draft, /const token = newToken \|\| draftTokenFrom\(request\);/);
  const submit = src("src/app/api/jobs/draft/submit/route.ts");
  assert.match(submit, /user\.role !== "customer" \|\| typeof user\.profile\.id !== "string"/);
});

test("business-profile saves are rate limited; email availability reads the login email", () => {
  assert.match(src("src/app/api/account/business-profile/route.ts"), /enforceDurableRateLimit\(`business-profile-save:\$\{user\.uid\}`/);
  const check = src("src/app/api/auth/check-availability/route.ts");
  assert.match(check, /from neon_auth\."user" u left join public\.profiles p on p\.id = u\.id/);
  assert.ok(check.indexOf("enforceDurableRateLimit(`check-availability:") < check.indexOf("neon_auth"));
});

test("date of birth selects carry the error/refusal description themselves", () => {
  const field = src("src/components/DateOfBirthSelect.tsx");
  assert.equal((field.match(/aria-describedby=\{describedBy\} className=\{selectClass\}/g) || []).length, 3);
});
