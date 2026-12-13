// r55 security S2: deleting an account whose email is NOT proved must not
// wipe other businesses' client rows for that email or delete its Brevo contact.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { provedEmail } from "../src/lib/provedEmail.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("S2: only a confirmed, non-verify-later email counts as proved", () => {
  const confirmed = "2026-12-01T10:00:00Z";
  assert.equal(provedEmail({ email: " Ayse@Example.com ", email_confirmed_at: confirmed, verifyLater: { unverified: false } }), "ayse@example.com");
  assert.equal(provedEmail({ email: "ayse@example.com", email_confirmed_at: null, verifyLater: { unverified: false } }), "");
  assert.equal(provedEmail({ email: "ayse@example.com", email_confirmed_at: confirmed, verifyLater: { unverified: true } }), "");
  assert.equal(provedEmail({ email: "ayse@example.com", email_confirmed_at: confirmed }), "", "missing verify-later state is not proof");
  assert.equal(provedEmail({ email: "ayse@example.com", verifyLater: { unverified: true } }), "");
});

test("S2: the delete route keys the Brevo delete and the clients wipe on the PROVED email only", () => {
  const route = read("src/app/api/account/delete/route.ts");
  assert.match(route, /const emailProved = provedEmail\(user\);/);
  assert.match(route, /if \(emailProved\) await deleteBrevoContact\(emailProved\);/);
  // r58 round 7 (J1): the cleanup (before the login goes) is handed the proved email only.
  assert.match(route, /customerPrepared\(admin, user\.uid, emailProved,/);
  assert.ok(!/deleteBrevoContact\(\(profileRow/.test(route), "no Brevo delete keyed on the profile's unproved email");
  assert.ok(!/profileRow\?\.email as string \| null\) \|\| user\.email/.test(route), "no unproved email fallback");
  // The cross-business clients wipe is still guarded by that (possibly empty) email.
  assert.match(route, /emailProved\s*\?\s*admin\s*\.from\("clients"\)/);
  // An unverified account still deletes its own login and photos.
  assert.match(route, /admin\.auth\.admin\.deleteUser\(user\.uid\)/);
  assert.match(route, /await deleteJobPhotos\(user\.uid\);/);
});
