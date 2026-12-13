import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { verifyMessages } from "../src/lib/i18n/messages/verify.ts";
import { reminderDue } from "../src/lib/verifyLater.ts";

// Fixes from the adversarial review of "verify later" (r21 checker).

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const DAY = 24 * 60 * 60 * 1000;
const server = read("src/lib/verifyLaterServer.ts");

function fnBody(source, name) {
  const start = source.indexOf(`export async function ${name}`);
  assert.ok(start >= 0, `${name} exists`);
  const next = source.indexOf("\nexport ", start + 10);
  return source.slice(start, next < 0 ? undefined : next);
}

test("registration removes the registrant-chosen password at once (no new password session after the real owner verifies)", () => {
  const register = fnBody(server, "registerUnverifiedCustomer");
  assert.match(register, /await clearThrowawayPassword\(admin, uid\)/);
  const clear = fnBody(server, "clearThrowawayPassword");
  assert.match(clear, /update neon_auth\.account set password = null/);
  assert.match(clear, /"providerId" = 'credential'/);
  // Only while the address is still unproved: never touches a verified account.
  assert.match(clear, /"emailVerified" = false/);
});

test("the wipe and the 30-day removal refuse an account holding anything only a verified account can create", () => {
  const sql = server.slice(server.indexOf("const COMMITTED_DATA_SQL"), server.indexOf("export async function hasCommittedData"));
  for (const table of ["bookings", "booking_payments", "orders", "gift_cards", "reviews", "loyalty_accounts", "vouchers", "waitlist", "businesses", "business_seats", "job_bids"]) {
    assert.match(sql, new RegExp(`public\\.${table}\\b`), `guard checks ${table}`);
  }
  const wipe = fnBody(server, "wipeUnverifiedData");
  assert.match(wipe, /if \(await hasCommittedData\(admin, uid\)\)/);
  assert.ok(wipe.indexOf("hasCommittedData") < wipe.indexOf("deleteJobPhotos"), "guard before anything is deleted");
  assert.match(wipe, /not \(\$\{COMMITTED_DATA_SQL\}\)/, "and again inside the delete itself");
  // The inbox owner does not inherit the registrant's chosen name.
  assert.match(wipe, /update neon_auth\."user" set name = '', image = null/);
  const remove = fnBody(server, "deleteUnverifiedAccount");
  assert.match(remove, /if \(await hasCommittedData\(admin, uid\)\)/);
  assert.match(remove, /not \(\$\{COMMITTED_DATA_SQL\}\)/);
  // A refused wipe releases nothing and reports nothing as wiped.
  const finish = fnBody(server, "finishVerification");
  assert.match(finish, /outcome: wiped \? "wiped" : "none"/);
});

test("the cron keeps the row of an account the guard refused (only drops rows whose auth user is gone)", () => {
  const cleanup = fnBody(server, "runUnverifiedCleanup");
  assert.match(cleanup, /not exists \(select 1 from neon_auth\."user" u where u\.id = v\.user_id\)/);
});

test("one reminder only, so 'we will not email you about it again' is true", () => {
  const created = Date.UTC(2026, 2, 1);
  assert.equal(reminderDue({ createdAt: created, reminder1SentAt: null, reminder2SentAt: null }, created + 2 * DAY), 1);
  assert.equal(reminderDue({ createdAt: created, reminder1SentAt: created + 2 * DAY, reminder2SentAt: null }, created + 14 * DAY), null);
  assert.match(verifyMessages.en["email.reminder.notYou"], /will not email you about it again/);
  const cleanup = fnBody(server, "runUnverifiedCleanup");
  assert.doesNotMatch(cleanup, /set reminder2_sent_at/);
});

test("unverified accounts get the visitor-draft caps on job photos (storage abuse by throwaway accounts)", () => {
  const route = read("src/app/api/uploads/job-photo/route.ts");
  const signedIn = route.slice(route.indexOf("const user = await requireServerUser"), route.indexOf("} else {"));
  assert.match(signedIn, /if \(user\.verifyLater\.unverified\)/);
  assert.match(signedIn, /job-photo-unverified:\$\{user\.uid\}`, JOB_DRAFT_MAX_UPLOADS, 24 \* 60 \* 60 \* 1000/);
  assert.match(signedIn, /job-photo-draft:\$\{clientIp\(request\)\}/);
  assert.match(signedIn, /"job-photo-draft:all"/);
});

test("deleting an account also removes its verify-later row (it holds the email)", () => {
  const admin = read("src/lib/supabaseAdmin.ts");
  const del = admin.slice(admin.indexOf("async deleteUser(id)"));
  assert.match(del, /delete from public\.account_verification where user_id = \$1::uuid/);
});

test("the webhook lets Neon's retry through when our delivery failed", () => {
  const route = read("src/app/api/webhooks/neon-auth/route.ts");
  assert.equal((route.match(/await releaseEventClaim\(eventId\)/g) || []).length, 2, "after a missing key and after a failed send");
  assert.match(route, /createHash\("sha256"\)\.update\(`neon-webhook-event:\$\{eventId\}`\)/, "same key as the claim");
});

test("registration waits for the code request before navigating away", () => {
  const page = read("src/app/customer/page.tsx");
  assert.match(page, /await sendInitialVerification\(\);\s*const destination = afterSignIn/);
  assert.doesNotMatch(page, /void sendVerificationCode\(\);/);
  assert.match(page, /await Promise\.race\(\[\s*sendVerificationCode\(\)/);
});

test("the confirm-email dialog keeps Tab inside and returns focus to the action", () => {
  const gate = read("src/components/verify/useConfirmEmailGate.tsx");
  assert.match(gate, /event\.key !== "Tab"/);
  assert.match(gate, /returnFocus\.current = document\.activeElement/);
  assert.match(gate, /back\.focus\(\)/);
  assert.match(gate, /ref=\{dialogRef\}/);
});
