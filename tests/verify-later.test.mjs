import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateKeyPairSync, sign as edSign, verify as edVerify } from "node:crypto";

import {
  UNVERIFIED_CAPABILITIES,
  UNVERIFIED_JOB_VISIBILITY,
  UNVERIFIED_LIMITS,
  UNVERIFIED_CLEANUP_DAYS,
  UNVERIFIED_REMINDER_DAYS,
  decideTransition,
  isPastCleanup,
  jobFlagsFor,
  jobVisibleToBusinesses,
  reminderDue,
  routeMatches,
  sessionFloorSeconds,
  unverifiedAccess,
  validateShortRegistration,
} from "../src/lib/verifyLater.ts";
import { verifyMessages } from "../src/lib/i18n/messages/verify.ts";
import { OTP_SEND_LIMITS, otpType, webhookSigningInput, webhookTimestampFresh } from "../src/lib/neonAuthWebhook.ts";

// "Verify later": a new customer is signed in at once with an unconfirmed
// email. These tests pin what she may and may not do, the takeover rules,
// job visibility, the send limits and the clean-up.

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const DAY = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Capability table
// ---------------------------------------------------------------------------

test("every action the owner listed as 'not before confirming' is blocked", () => {
  const blocked = [
    ["POST", "/api/payments/booking-intent"], // pay / pay a deposit
    ["POST", "/api/bookings"], // confirm a booking that commits a business's time
    ["POST", "/api/checkout"], // buy offers / vouchers
    ["POST", "/api/checkout/session"], // buy gift cards / products
    ["POST", "/api/checkout/quote"], // redeem a code / gift card at checkout
    ["POST", "/api/checkout/confirm"],
    ["PATCH", "/api/gift-cards"], // send or redeem gift cards
    ["POST", "/api/reviews"], // leave reviews
    ["POST", "/api/waitlist"], // a business contacting her
    ["POST", "/api/account/marketing-consent"], // subscribing an unproved address
    ["POST", "/api/welcome-customer"], // any email but the verification one
    ["POST", "/api/stripe/create-setup-intent"], // saving a card
    ["POST", "/api/account/accept-staff-invite"],
  ];
  for (const [method, path] of blocked) {
    assert.equal(unverifiedAccess(method, path).access, "block", `${method} ${path} must be blocked`);
  }
});

test("what she CAN do while unconfirmed is allowed", () => {
  const allowed = [
    ["POST", "/api/account/bootstrap"],
    ["POST", "/api/account/onboarding"],
    ["POST", "/api/account/profile"],
    ["GET", "/api/account/verification"],
    ["POST", "/api/account/verification"],
    ["POST", "/api/jobs"],
    ["GET", "/api/jobs"],
    ["POST", "/api/jobs/draft/submit"],
    ["POST", "/api/uploads/job-photo"],
    ["POST", "/api/account/delete"],
    ["GET", "/api/account/export"],
    ["POST", "/api/recommendations"],
  ];
  for (const [method, path] of allowed) {
    assert.equal(unverifiedAccess(method, path).access, "allow", `${method} ${path} must be allowed`);
  }
});

test("a route that is not in the table is BLOCKED (new routes are safe by default)", () => {
  assert.equal(unverifiedAccess("POST", "/api/some-new-route").access, "block");
  assert.equal(unverifiedAccess("DELETE", "/api/jobs").access, "block", "an unlisted METHOD on a listed path is blocked too");
  assert.equal(unverifiedAccess("post", "/api/jobs").access, "allow", "method case does not matter");
  assert.equal(unverifiedAccess("POST", "/api/jobs/").access, "allow", "a trailing slash does not matter");
});

test("route patterns match dynamic segments and nothing else", () => {
  assert.ok(routeMatches("/api/businesses/[id]/logo", "/api/businesses/abc/logo"));
  assert.ok(!routeMatches("/api/businesses/[id]/logo", "/api/businesses//logo"));
  assert.ok(!routeMatches("/api/jobs", "/api/jobs/feed"));
  assert.ok(!routeMatches("/api/jobs/feed", "/api/jobs"));
});

test("every authenticated customer write route in src/app/api is classified explicitly", () => {
  // Walk every route.ts; any POST/PUT/PATCH/DELETE handler reachable by a
  // signed-in customer (requireServerUser, or requireServerRole with
  // "customer") must have its own row in the table - even though unlisted
  // means blocked - so that a reviewer has looked at it.
  const apiDir = join(ROOT, "src/app/api");
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "route.ts") files.push(full);
    }
  };
  walk(apiDir);
  const missing = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const reachable = /requireServerUser\(/.test(source) || /requireServerRole\([^)]*"customer"/.test(source);
    if (!reachable) continue;
    // Admin-only routes: requireAdmin wraps requireServerUser.
    if (/requireAdmin\(/.test(source) && !/requireServerRole\(/.test(source) && !/requireServerUser\(request\)/.test(source.replace(/requireAdmin[\s\S]*?\n\}/, ""))) continue;
    const path = "/api/" + file.slice(apiDir.length + 1).replaceAll("\\", "/").replace(/\/route\.ts$/, "");
    const methods = [...source.matchAll(/export (?:async )?function (POST|PUT|PATCH|DELETE)\b|export const (POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1] || m[2]);
    for (const method of methods) {
      const listed = UNVERIFIED_CAPABILITIES.some((row) => row.method === method && routeMatches(row.path, path));
      // Business/staff-only routes can never be reached by an unverified
      // customer (no such role) and are blocked by default anyway.
      const businessOnly = /requireServerRole\(\w+, \[\s*["'](business|staff)["'](,\s*["'](business|staff)["'])?\s*\]\)/.test(source) && !/requireServerUser\(/.test(source);
      if (!listed && !businessOnly) missing.push(`${method} ${path}`);
    }
  }
  assert.deepEqual(missing, [], `customer-reachable write routes missing from UNVERIFIED_CAPABILITIES: ${missing.join(", ")}`);
});

test("the gate runs inside requireServerUser, before the profile is read, and needs a real profile for roles", () => {
  const auth = read("src/lib/serverAuth.ts");
  const fn = auth.slice(auth.indexOf("export async function requireServerUser"));
  const gate = fn.indexOf("unverifiedAccess(request.method");
  const profileRead = fn.indexOf('.from("profiles")');
  assert.ok(gate > 0 && profileRead > gate, "capability check before any profile read");
  assert.match(fn, /throw new EmailUnverifiedError/);
  // A sign-up metadata role is never trusted for an unverified account.
  assert.match(fn, /\(unverified \? null : metadataSignupRole\(supabaseUser\.user_metadata\?\.role\)\)/);
  assert.match(auth, /if \(error instanceof EmailUnverifiedError\) return 403;/);
  assert.match(auth, /if \(error instanceof SessionRefreshError\) return 401;/);
});

test("accepting a quote is still refused inside PATCH /api/jobs for an unverified account", () => {
  const route = read("src/app/api/jobs/route.ts");
  const accept = route.slice(route.indexOf("async function acceptBid"));
  assert.match(accept.slice(0, 1200), /if \(!user\.email_confirmed_at && !isLocalContactVerificationBypassEnabled\(\)\)/);
  const row = UNVERIFIED_CAPABILITIES.find((r) => r.method === "PATCH" && r.path === "/api/jobs");
  assert.match(row.note, /accept/);
});

// ---------------------------------------------------------------------------
// Takeover safety: the transition and the squatter rule
// ---------------------------------------------------------------------------

const base = { authVerified: false, hasRow: true, rowVerified: false, pending: false, tokenIatSeconds: 1000, floorSeconds: null, deviceMatches: false };

test("unverified stays unverified; legacy and business accounts are untouched", () => {
  assert.equal(decideTransition(base), "unverified");
  assert.equal(decideTransition({ ...base, hasRow: false, authVerified: true }), "verified", "no row: a legacy/business account");
  assert.equal(decideTransition({ ...base, rowVerified: true, authVerified: true }), "verified");
});

test("the first request after the inbox is proved ends older sessions (phase 1)", () => {
  assert.equal(decideTransition({ ...base, authVerified: true }), "phase1");
});

test("a token issued before the floor is refused, whoever holds it", () => {
  assert.equal(decideTransition({ ...base, authVerified: true, pending: true, floorSeconds: 2000, tokenIatSeconds: 1999 }), "stale_token");
  assert.equal(decideTransition({ ...base, authVerified: true, pending: true, floorSeconds: 2000, tokenIatSeconds: null }), "stale_token");
  assert.equal(sessionFloorSeconds(5_000_400), 5001, "the floor is the NEXT whole second, so this second's tokens are refused too");
});

test("squatter rule: the inbox owner on ANOTHER browser gets a clean account; the registering browser keeps its data", () => {
  const fresh = { ...base, authVerified: true, pending: true, floorSeconds: 2000, tokenIatSeconds: 2001 };
  assert.equal(decideTransition({ ...fresh, deviceMatches: false }), "wipe");
  assert.equal(decideTransition({ ...fresh, deviceMatches: true }), "keep");
});

test("phase 1 ends every session but the one it binds to, removes the password and sets the floor - once", () => {
  const server = read("src/lib/verifyLaterServer.ts");
  const fn = server.slice(server.indexOf("export async function endPreVerificationSessions"), server.indexOf("export async function bindProvingSession"));
  assert.match(fn, /where user_id = \$1::uuid and verified_at is null and pending_since is null/, "only the first caller claims it");
  assert.match(fn, /sessions_not_before = to_timestamp\(\$2\)/);
  const sql = server.slice(server.indexOf("function bindingSql"), server.indexOf("export interface BindResult"));
  // Every session of the user except the ONE kept (stricter than the old
  // "created before the verification moment").
  assert.match(sql, /delete from neon_auth\.session s\s+where s\."userId" = \$1::uuid and exists \(select 1 from claim\)\s+and not exists \(select 1 from keep k where k\.id = s\.id\)/);
  assert.match(sql, /update neon_auth\.account set password = null/);
  assert.match(sql, /"providerId" = 'credential'/);
});

test("phase 2: 'wipe' deletes the unverified profile (jobs and drafts cascade) and photos, without showing them", () => {
  const server = read("src/lib/verifyLaterServer.ts");
  const finish = server.slice(server.indexOf("export async function finishVerification"), server.indexOf("export async function wipeUnverifiedData"));
  assert.match(finish, /verified_at is null and pending_since is not null/, "phase 2 only after phase 1");
  assert.match(finish, /if \(!keep\) \{[\s\S]*?const wiped = await wipeUnverifiedData\(admin, uid\);/);
  const wipe = server.slice(server.indexOf("export async function wipeUnverifiedData"));
  assert.match(wipe, /delete from public\.profiles where id = \$1::uuid/);
  assert.match(wipe.slice(0, 900), /deleteJobPhotos\(uid, admin\)/);
  const sql = read("supabase/migrations/0042_job_drafts.sql") + read("supabase/migrations/0037_job_posts.sql");
  assert.match(sql, /posted_by\s+uuid references public\.profiles\(id\) on delete cascade/);
  assert.match(sql, /customer_id\s+uuid not null references public\.profiles\(id\) on delete cascade/);
});

test("the device cookie is httpOnly, random and stored only as a hash", () => {
  const server = read("src/lib/verifyLaterServer.ts");
  assert.match(server, /HttpOnly; SameSite=Lax/);
  assert.match(server, /randomBytes\(32\)\.toString\("base64url"\)/);
  assert.match(server, /hashDeviceToken\(token\)/);
  assert.match(server, /createHash\("sha256"\)\.update\(`reg-device:\$\{token\}`\)/);
  // The row is written BEFORE the profile, so a job is held from the start.
  const boot = read("src/app/api/account/bootstrap/route.ts");
  assert.ok(boot.indexOf("registerUnverifiedCustomer(admin") < boot.indexOf('admin.from("profiles").upsert('));
});

test("a verified customer or business with no profile and no record (someone else started the account) is hardened before anything is created", () => {
  const boot = read("src/app/api/account/bootstrap/route.ts");
  const at = boot.indexOf("await bindFirstProfile(admin, user)");
  assert.ok(at > 0);
  assert.ok(at < boot.indexOf('admin.from("profiles").upsert('));
  // r27: the answer may also carry retryAfterMs.
  assert.match(boot, /code: SESSION_REFRESH_CODE, \.\.\.\(bound\.reason \? \{ reason: bound\.reason \} : \{\}\), \.\.\.\(typeof bound\.retryAfterMs === "number" \? \{ retryAfterMs: bound\.retryAfterMs \} : \{\}\) \}, \{ status: 401 \}/);
});

test("businesses still verify first; marketing is never mirrored for an unproved address", () => {
  const boot = read("src/app/api/account/bootstrap/route.ts");
  assert.match(boot, /if \(!isEmailVerified && isBusiness\) \{\s*return NextResponse\.json\(\s*\{ error: t\("account\.verifyEmailFirst"\) \}/);
  assert.match(boot, /patch\.marketing && !verifyLaterSignup/);
  assert.match(boot, /emailVerified: !verifyLaterSignup/);
  const onboarding = read("src/app/api/account/onboarding/route.ts");
  assert.match(onboarding, /const unverifiedCustomer = !emailVerified && user\.role === "customer" && user\.verifyLater\.unverified;/);
  assert.match(onboarding, /if \(profilePatch\.marketing && !unverifiedCustomer\)/);
});

test("the age gate still applies before anything is stored, and a refusal leaves nothing", () => {
  const boot = read("src/app/api/account/bootstrap/route.ts");
  assert.ok(boot.indexOf('ageResult === "under_age"') < boot.indexOf("registerUnverifiedCustomer(admin"));
  assert.match(boot, /if \(!existingRow\) await forgetRefusedApplicant\(admin, user\.uid, request, refused, await ageRefusalMayRemove\(admin, user\)\);/);
  const page = read("src/app/customer/page.tsx");
  const check = page.slice(page.indexOf("const checkForm"), page.indexOf("const createProfile"));
  assert.match(check, /if \(age === "under_age"\) \{[\s\S]*refuseForAge\(\);/);
});

test("registering with an email that already has an account never signs up or signs in over it", () => {
  const page = read("src/app/customer/page.tsx");
  const handler = page.slice(page.indexOf("const handleRegister"), page.indexOf("const redeemExisting"));
  const taken = handler.indexOf("checkData.available === false");
  const existing = handler.indexOf("await startExistingAccount(cleanEmail);", taken);
  const signUp = handler.indexOf("registerCustomerWithSupabase(");
  assert.ok(taken > 0 && existing > taken && existing < signUp, "taken -> sign-in code path, before any sign-up");
  assert.match(handler.slice(taken, signUp), /return;/);
  // A sign-up the provider refuses as "exists" goes the same way.
  assert.match(handler, /if \(\/already\|exists\|registered\|taken\/i\.test\(msg\)\) \{\s*await startExistingAccount\(cleanEmail\);/);
  const start = page.slice(page.indexOf("const startExistingAccount"), page.indexOf("const handleRegister"));
  assert.match(start, /await requestLoginCode\(cleanEmail\)/, "the normal emailed sign-in code");
  assert.doesNotMatch(start, /bootstrap|jobs\/draft/, "nothing is attached before she redeems the code");
  // After the code: finish verification first, then the profile check.
  const cont = page.slice(page.indexOf("const continueSignedIn"), page.indexOf("const login = useEmailCodeLogin"));
  assert.ok(cont.indexOf("finishVerificationHere()") < cont.indexOf("getSupabaseUserProfile"));
});

// ---------------------------------------------------------------------------
// Resend / send limits (no inbox flooding)
// ---------------------------------------------------------------------------

test("verification sends are limited per account, per address and per IP", () => {
  assert.equal(UNVERIFIED_LIMITS.sendIntervalSeconds, 60);
  assert.ok(UNVERIFIED_LIMITS.sendsPerAccountPerDay <= 5);
  assert.ok(UNVERIFIED_LIMITS.sendsPerEmailPerDay <= 5);
  assert.ok(UNVERIFIED_LIMITS.sendsPerIpPerHour <= 10);
  const route = read("src/app/api/account/verification/route.ts");
  for (const key of ["verify-send-gap:${uid}", "verify-send-day:${uid}", "verify-send-email:${address}", "verify-send-ip:${clientIp(request)}"]) {
    assert.ok(route.includes(key), `missing limit ${key}`);
  }
  // Change email is limited too, and only while unverified.
  assert.match(route, /if \(!user\.verifyLater\.unverified\) \{/);
  assert.match(read("src/lib/verifyLaterServer.ts"), /where id = \$1::uuid and "emailVerified" = false and exists \(select 1 from v\)/);
  // The client asks the server before every send, including the first one.
  const client = read("src/lib/verifyLaterClient.ts");
  const send = client.slice(client.indexOf("export async function sendVerificationCode"));
  assert.ok(send.indexOf('action: "send"') < send.indexOf("sendEmailVerificationCode("));
  assert.match(read("src/app/customer/page.tsx"), /registerCustomerWithSupabase\(cleanEmail, cleanName, "", true, "", \{ sendCode: false \}\)/);
});

test("webhook (when enabled): hard per-address/IP limits, no customer content, signature checked", () => {
  assert.ok(OTP_SEND_LIMITS.verificationPerEmailPerDay <= 5);
  const route = read("src/app/api/webhooks/neon-auth/route.ts");
  assert.match(route, /otp-mail-email-hour:\$\{email\}/);
  assert.match(route, /otp-mail-ip-hour:\$\{ip\}/);
  assert.match(route, /if \(!\(await verified\(request, rawBody\)\)\)/);
  assert.doesNotMatch(route, /job_posts|description|display_name/, "never any job or profile content");
  assert.match(route, /email\.otp\.notYou/);
  assert.equal(otpType("email-verification"), "email-verification");
  assert.equal(otpType("anything"), null);
});

test("webhook signature input follows Neon's double base64url scheme (Ed25519 round trip)", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const body = JSON.stringify({ event_type: "send.otp", event_id: "x" });
  const timestamp = String(Date.now());
  const header = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: "k" })).toString("base64url");
  const payloadB64 = Buffer.from(`${timestamp}.${Buffer.from(body).toString("base64url")}`).toString("base64url");
  const signature = edSign(null, Buffer.from(`${header}.${payloadB64}`), privateKey).toString("base64url");
  const parts = webhookSigningInput(`${header}..${signature}`, timestamp, body);
  assert.ok(parts);
  assert.ok(edVerify(null, Buffer.from(parts.signingInput), publicKey, Buffer.from(parts.signature, "base64url")));
  assert.ok(!edVerify(null, Buffer.from(webhookSigningInput(`${header}..${signature}`, timestamp, body + " ").signingInput), publicKey, Buffer.from(signature, "base64url")), "a changed body fails");
  assert.equal(webhookSigningInput("a.b.c", timestamp, body), null, "not detached");
  assert.ok(webhookTimestampFresh(String(Date.now() - 60_000), Date.now()));
  assert.ok(!webhookTimestampFresh(String(Date.now() - 6 * 60_000), Date.now()));
});

// ---------------------------------------------------------------------------
// Jobs from unverified customers
// ---------------------------------------------------------------------------

test("ONE switch for job visibility, defaulting to hold", () => {
  assert.equal(UNVERIFIED_JOB_VISIBILITY, "hold");
  assert.deepEqual(jobFlagsFor("hold", false), { held: true, customerUnverified: true });
  assert.deepEqual(jobFlagsFor("show_marked", false), { held: false, customerUnverified: true });
  assert.deepEqual(jobFlagsFor("hold", true), { held: false, customerUnverified: false });
  assert.deepEqual(jobFlagsFor("show_marked", true), { held: false, customerUnverified: false });
  assert.equal(jobVisibleToBusinesses({ held: true }), false);
  assert.equal(jobVisibleToBusinesses({ held: false }), true);
});

test("held jobs never reach a business; marked jobs carry no customer details", () => {
  const sql = read("supabase/migrations/0043_verify_later.sql");
  assert.match(sql, /before insert on public\.job_posts/);
  assert.match(sql, /new\.held := true;/, "the database defaults to held");
  assert.match(sql, /before insert or update on public\.job_bids/);
  assert.match(sql, /raise exception 'job_not_open'/);
  assert.match(read("src/app/api/jobs/feed/route.ts"), /\.eq\("held", false\)/);
  assert.match(read("src/app/api/jobs/bids/route.ts"), /job\.held === true/);
  const server = read("src/lib/verifyLaterServer.ts");
  const apply = server.slice(server.indexOf("export async function applyUnverifiedJobVisibility"));
  assert.match(apply.slice(0, 400), /if \(flags\.held\) return;/, "hold: nothing to do");
  assert.match(apply.slice(0, 500), /set held = false where id = \$1::uuid and poster_unverified/, "show_marked: shown, still marked");
  // No bid email to an unproved address.
  assert.match(read("src/lib/jobsServer.ts"), /if \(profile\?\.email_verified !== true \|\| job\.poster_unverified === true\) return;/);
  // Released on verification (kept data only).
  assert.match(server, /admin\.rpc\("release_verified_customer_jobs", \{ p_customer: uid \}\)/);
});

test("unverified accounts: one open job, tighter limits per account and per IP", () => {
  assert.equal(UNVERIFIED_LIMITS.openJobs, 1);
  assert.ok(UNVERIFIED_LIMITS.jobPostsPerDay < 5);
  for (const path of ["src/app/api/jobs/route.ts", "src/app/api/jobs/draft/submit/route.ts"]) {
    const route = read(path);
    assert.match(route, /if \(unverified && openCount >= UNVERIFIED_LIMITS\.openJobs\)/);
    // r23 merge: the per-IP limit lives in one helper both routes call (after
    // validation, like the C5 daily cap), and the per-account daily cap uses
    // the unverified limit.
    assert.match(route, /if \(unverified\) \{\s*const ipLimited = await jobPostUnverifiedIpLimit\(request, t\);/);
    assert.match(route, /jobDailyLimitFor\(unverified\)/);
  }
  const limits = read("src/lib/jobPostLimits.ts");
  assert.match(limits, /job-post-unverified-ip:\$\{clientIp\(request\)\}`, UNVERIFIED_LIMITS\.jobPostsPerIpPerDay, 24 \* 60 \* 60 \* 1000/);
  assert.match(limits, /return unverified \? UNVERIFIED_LIMITS\.jobPostsPerDay : JOB_POSTS_PER_DAY;/);
});

// ---------------------------------------------------------------------------
// Clean-up and reminders
// ---------------------------------------------------------------------------

test("one reminder only (day 2), removal on day 30 - the reminder's 'we will not email you again' is true", () => {
  assert.deepEqual([...UNVERIFIED_REMINDER_DAYS], [2]);
  const created = Date.UTC(2026, 0, 10, 12);
  const at = (days) => created + days * DAY;
  const none = { createdAt: created, reminder1SentAt: null, reminder2SentAt: null };
  assert.equal(reminderDue(none, at(1)), null);
  assert.equal(reminderDue(none, at(2)), 1);
  assert.equal(reminderDue({ ...none, reminder1SentAt: at(2) }, at(14)), null, "never a second email");
  assert.equal(reminderDue({ ...none, reminder1SentAt: at(2) }, at(29)), null);
  assert.equal(reminderDue({ ...none, reminder2SentAt: at(14) }, at(20)), null, "a legacy second reminder counts too");
  assert.equal(reminderDue(none, at(30)), null, "nothing on removal day");
  assert.equal(UNVERIFIED_CLEANUP_DAYS, 30);
  assert.equal(isPastCleanup(created, at(29.9)), false, "a customer who verifies on day 29 is safe");
  assert.equal(isPastCleanup(created, at(30)), true);
});

test("the daily cron removes unverified accounts with their data and frees the address", () => {
  const cron = read("src/app/api/cron/expire-pending/route.ts");
  assert.match(cron, /await runUnverifiedCleanup\(admin\)/);
  const server = read("src/lib/verifyLaterServer.ts");
  const del = server.slice(server.indexOf("export async function deleteUnverifiedAccount"), server.indexOf("export async function applyUnverifiedJobVisibility"));
  assert.match(del, /u\."emailVerified" = false/, "never a verified account");
  assert.match(del, /delete from neon_auth\."user" where id in \(select id from target\)/);
  assert.match(del, /delete from public\.profiles/);
  assert.match(del, /deleteJobPhotos\(uid, admin\)/);
  const run = server.slice(server.indexOf("export async function runUnverifiedCleanup"));
  assert.match(run, /set reminder1_sent_at = now\(\)\s+where user_id = \$1::uuid and reminder1_sent_at is null and reminder2_sent_at is null/, "claimed before sending: never twice");
  assert.match(run, /if \(row\.auth_verified === true\) continue;/);
  const reminder = server.slice(server.indexOf("async function sendReminder"));
  assert.match(reminder, /email\.reminder\.notYou/);
  assert.doesNotMatch(reminder, /description|job/i);
});

// ---------------------------------------------------------------------------
// The one-screen form
// ---------------------------------------------------------------------------

test("short form: first name, email, terms (date of birth is ageCheck's)", () => {
  assert.deepEqual(validateShortRegistration({ firstName: "Ayşe", email: "ayse@example.com", acceptedTerms: true }), {});
  assert.deepEqual(validateShortRegistration({ firstName: "", email: "", acceptedTerms: false }), { firstName: "required", email: "required", terms: "required" });
  assert.equal(validateShortRegistration({ firstName: "A".repeat(61), email: "a@b.co", acceptedTerms: true }).firstName, "tooLong");
  assert.equal(validateShortRegistration({ firstName: "<b>", email: "a@b.co", acceptedTerms: true }).firstName, "unsafe");
  assert.equal(validateShortRegistration({ firstName: "Ay", email: "not-an-email", acceptedTerms: true }).email, "invalid");
  assert.equal(validateShortRegistration({ firstName: "Ay", email: "a@b", acceptedTerms: true }).email, "invalid");
});

test("the register screen has exactly the four fields, inline errors, and a button that is never disabled", () => {
  const page = read("src/app/customer/page.tsx");
  const register = page.slice(page.indexOf('data-screen="register"'), page.indexOf("</motion.form>", page.indexOf('data-screen="register"')));
  assert.match(register, /\{firstNameField\}/);
  assert.match(register, /id="customer-register-email"/);
  assert.match(register, /\{dobField\}/);
  assert.match(register, /\{termsField\}/);
  assert.doesNotMatch(register, /customer-register-phone|lastName|marketing/i);
  assert.match(page, /aria-invalid=\{fieldErrors\.firstName \? true : undefined\}/);
  assert.match(page, /role="alert" className="mt-1\.5 text-sm font-medium text-red-700">\{fieldErrors\.firstName\}/);
  const submit = register.match(/<button type="submit"[^>]*>/)[0];
  assert.doesNotMatch(submit, /(?<![-\w])disabled=/);
});

test("code boxes submit on the 6th digit and accept pasted codes", () => {
  const box = read("src/components/verify/CodeInput.tsx");
  assert.match(box, /autoComplete="one-time-code"/);
  assert.match(box, /onPaste=/);
  assert.match(box, /raw\.replace\(\/\\D\/g, ""\)\.slice\(0, 6\)/);
  assert.match(box, /if \(digits\.length === 6 && submitted\.current !== digits && !disabled\)/);
});

test("EN and TR have the same verify-later keys and placeholders", () => {
  assert.deepEqual(Object.keys(verifyMessages.en).sort(), Object.keys(verifyMessages.tr).sort());
  const tokens = (value) => {
    const parts = typeof value === "string" ? [value] : [value.one, value.other];
    return [...new Set(parts.join(" ").match(/\{\w+\}/g) || [])].sort();
  };
  for (const key of Object.keys(verifyMessages.en)) {
    assert.deepEqual(tokens(verifyMessages.tr[key]), tokens(verifyMessages.en[key]), key);
  }
  assert.match(verifyMessages.tr["gate.title"], /onaylayın/, "formal siz");
});

test("business sign-up routes from the r22 merge are classified and blocked for an unverified account", () => {
  for (const [method, path] of [
    ["GET", "/api/account/business-setup"],
    ["PATCH", "/api/account/business-setup"],
    ["POST", "/api/account/go-live"],
    ["POST", "/api/admin/business-review"],
  ]) {
    const row = UNVERIFIED_CAPABILITIES.find((r) => r.method === method && routeMatches(r.path, path));
    assert.ok(row, `${method} ${path} must be listed`);
    assert.equal(row.access, "block");
    assert.equal(unverifiedAccess(method, path).access, "block");
  }
});
