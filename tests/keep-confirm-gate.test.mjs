import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  KEEP_CONFIRM_PENDING_SQL,
  isKeepConfirmPending,
  keepConfirmPendingIds,
  withoutKeepConfirmPending,
} from "../src/lib/keepConfirmGate.ts";

// While "Is this you?" is unanswered (account_verification.keep_confirm_pending)
// the name, phone and marketing consent in her profile may have been typed by
// whoever pre-registered her address. Nothing that runs without her may use
// them: every such sender goes through src/lib/keepConfirmGate.ts.

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

function fakeAdmin(pending, calls = []) {
  return {
    calls,
    async sql(query, params) {
      calls.push({ query, params });
      return params[0].filter((id) => pending.includes(id)).map((id) => ({ id }));
    },
  };
}

test("gate: drops exactly the customers whose 'Is this you?' is pending, keeps order", async () => {
  const admin = fakeAdmin([B]);
  const rows = [{ id: A, n: 1 }, { id: B, n: 2 }, { id: C, n: 3 }];
  assert.deepEqual((await withoutKeepConfirmPending(admin, rows, (r) => r.id)).map((r) => r.n), [1, 3]);
  assert.equal(admin.calls.length, 1, "one query for the whole batch");
  assert.equal(admin.calls[0].query, KEEP_CONFIRM_PENDING_SQL);
  assert.equal(await isKeepConfirmPending(admin, B), true);
  assert.equal(await isKeepConfirmPending(admin, A), false);
});

test("gate: the SQL reads only the pending flag, by id", () => {
  assert.match(KEEP_CONFIRM_PENDING_SQL, /from public\.account_verification v/);
  assert.match(KEEP_CONFIRM_PENDING_SQL, /where v\.keep_confirm_pending and v\.user_id = any\(\$1::uuid\[\]\)/);
});

test("gate: no query for no ids or non-uuid ids; non-uuid rows are kept (not customers of a verification row)", async () => {
  const admin = fakeAdmin([]);
  assert.deepEqual([...(await keepConfirmPendingIds(admin, []))], []);
  assert.deepEqual([...(await keepConfirmPendingIds(admin, ["", "x", "null"]))], []);
  assert.equal(admin.calls.length, 0);
  assert.equal(await isKeepConfirmPending(admin, null), false);
});

test("gate: before migration 0044 nothing can be pending; any other error fails the sender closed", async () => {
  const missingColumn = { sql: async () => { throw new Error('column v.keep_confirm_pending does not exist'); } };
  const missingTable = { sql: async () => { throw new Error('relation "public.account_verification" does not exist'); } };
  assert.deepEqual(await withoutKeepConfirmPending(missingColumn, [{ id: A }], (r) => r.id), [{ id: A }]);
  assert.deepEqual(await withoutKeepConfirmPending(missingTable, [{ id: A }], (r) => r.id), [{ id: A }]);
  const down = { sql: async () => { throw new Error("connection terminated"); } };
  await assert.rejects(withoutKeepConfirmPending(down, [{ id: A }], (r) => r.id), /connection terminated/);
  await assert.rejects(isKeepConfirmPending(down, A), /connection terminated/);
});

// ---------------------------------------------------------------------------
// The walker: every file that reads marketing consent, syncs it, or sends a
// text, and every cron route, must go through the gate - or be listed below
// with the reason it acts only with the customer present (or never on her
// stored details).
// ---------------------------------------------------------------------------
const ALLOWED = new Map([
  ["src/lib/marketingConsent.ts", "defines the consent model"],
  ["src/lib/keepConfirmGate.ts", "the gate itself"],
  ["src/lib/brevo.ts", "defines the sync; every caller is checked here"],
  ["src/lib/infobip.ts", "defines sendSms"],
  ["src/lib/bookingEmails.ts", "defines sendBookingConfirmationSms; its caller (bookingServer) is checked here"],
  ["src/lib/verifyLaterServer.ts", "confirmKeptData: runs on her own 'Yes, keep them'"],
  ["src/app/api/account/bootstrap/route.ts", "her own sign-up; an unverified address is never synced"],
  ["src/app/api/account/marketing-consent/route.ts", "her own consent change"],
  ["src/app/api/account/onboarding/route.ts", "her own onboarding"],
  ["src/app/api/email/unsubscribe/route.ts", "withdrawal only - never adds consent"],
  ["src/components/ProfilePage.tsx", "her own profile page, in her browser"],
  ["src/lib/businessSetupServer.ts", "a business owner's own setup checklist"],
  ["src/lib/businessOnboardingServer.ts", "a business owner's own onboarding"],
  ["src/lib/crm/crmServer.ts", "business CRM: consent recorded by the business in crm_consents, never the customer profile"],
  ["src/app/api/admin/campaigns/route.ts", "audiences come only from campaignAudience / smsCampaignAudience (both gated, checked below)"],
  ["src/app/api/cron/crm/route.ts", "delegates to crmServer (business-recorded consent)"],
  ["src/app/api/cron/expire-pending/route.ts", "only the 'confirm your email' reminder to unverified accounts"],
  ["src/app/api/cron/instagram-token/route.ts", "refreshes a business token; no customer data"],
]);

const SENDS_OR_READS = /\b(hasEmailMarketingConsent|hasSmsMarketingConsent|readMarketingConsent|syncMarketingConsentToBrevo|sendSms|sendBookingConfirmationSms)\(/;
const USES_GATE = /from "@\/lib\/keepConfirmGate"/;
const CALLS_GATE = /\b(withoutKeepConfirmPending|isKeepConfirmPending|keepConfirmPendingIds)\(/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

test("walker: every cron route and every consent/SMS sender goes through the gate (or is an explained exception)", () => {
  const files = walk(join(ROOT, "src")).map((path) => relative(ROOT, path).split("\\").join("/"));
  const inScope = files.filter((file) => file.startsWith("src/app/api/cron/") || SENDS_OR_READS.test(readFileSync(join(ROOT, file), "utf8")));
  const missing = [];
  for (const file of inScope) {
    if (ALLOWED.has(file)) continue;
    const source = readFileSync(join(ROOT, file), "utf8");
    if (!USES_GATE.test(source) || !CALLS_GATE.test(source)) missing.push(file);
  }
  assert.deepEqual(missing, [], `these read consent, sync it, send a text or run unattended without keepConfirmGate: ${missing.join(", ")}`);
  // The walker really sees the senders (guards against a scope regex that matches nothing).
  for (const file of [
    "src/app/api/cron/quiet-deals/route.ts",
    "src/app/api/cron/nurture/route.ts",
    "src/app/api/cron/reminders/route.ts",
    "src/app/api/send-reminder/route.ts",
    "src/app/api/admin/brevo-sync/route.ts",
    "src/lib/smsCampaignServer.ts",
    "src/lib/bookingServer.ts",
  ]) assert.ok(inScope.includes(file), `${file} in scope`);
  // Allow-list entries must still exist, so a renamed file cannot hide.
  for (const file of ALLOWED.keys()) assert.ok(files.includes(file), `allow-listed ${file} exists`);
});

test("walker: audience builders and name/greeting users not caught by the regex are gated too", () => {
  for (const file of ["src/lib/marketingEmail.ts", "src/lib/jobsServer.ts"]) {
    const source = readFileSync(join(ROOT, file), "utf8");
    assert.match(source, USES_GATE, file);
    assert.match(source, CALLS_GATE, file);
  }
  const campaigns = readFileSync(join(ROOT, "src/app/api/admin/campaigns/route.ts"), "utf8");
  assert.match(campaigns, /import \{ campaignAudience, unsubscribeUrl \} from "@\/lib\/marketingEmail"/);
  assert.match(campaigns, /smsCampaignAudience/);
  assert.doesNotMatch(campaigns, /from\("profiles"\)/, "admin campaigns builds no audience of its own");
});

test("gated senders filter BEFORE they use consent, phone or name", () => {
  const read = (file) => readFileSync(join(ROOT, file), "utf8");
  const quiet = read("src/app/api/cron/quiet-deals/route.ts");
  assert.ok(quiet.indexOf("withoutKeepConfirmPending(admin") < quiet.indexOf("hasEmailMarketingConsent(extra)"));
  assert.match(quiet, /for \(const row of recipients\)/);
  const nurture = read("src/app/api/cron/nurture/route.ts");
  assert.match(nurture, /for \(const row of await withoutKeepConfirmPending\(admin, consentRows \?\? \[\], \(r\) => r\.id\)\)/);
  const sms = read("src/lib/smsCampaignServer.ts");
  assert.match(sms, /for \(const profile of await withoutKeepConfirmPending\(admin, profiles \?\? \[\], \(p\) => p\.id\)\)/);
  const reminders = read("src/app/api/cron/reminders/route.ts");
  assert.ok(reminders.indexOf("isKeepConfirmPending(admin, booking.customer_id)") < reminders.indexOf("consumeSmsAllowanceOrCredit(businessId"), "skipped before any claim or debit");
  const manual = read("src/app/api/send-reminder/route.ts");
  assert.match(manual, /if \(!phoneUnconfirmed && customerPhone/);
  const booking = read("src/lib/bookingServer.ts");
  assert.match(booking, /canUseSms\(plan\) && !phoneUnconfirmed\)/);
  const brevo = read("src/app/api/admin/brevo-sync/route.ts");
  assert.match(brevo, /if \(pending\.has\(String\(row\.id\)\) \|\| !hasEmailMarketingConsent\(extra\)\)/);
  const email = read("src/lib/marketingEmail.ts");
  assert.match(email, /const rows = await withoutKeepConfirmPending\(admin,/);
  const jobs = read("src/lib/jobsServer.ts");
  assert.match(jobs, /\(nameUnconfirmed \? "" : String\(profile\?\.display_name/);
});
