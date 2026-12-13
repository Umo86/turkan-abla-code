import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  NO_SESSION_ID,
  SESSION_HEADER,
  bindingDecision,
  isCrossSiteBrowserRequest,
  isValidFirstName,
  parseSessionClaim,
  phase2Allowed,
  subjectSafeName,
  validateShortRegistration,
} from "../src/lib/verifyLater.ts";
import { verifyMessages } from "../src/lib/i18n/messages/verify.ts";

// r24 auth hardening: H2 (session binding + no customer passwords), M1 (RLS
// session floor), M2 (deleted sessions), M3 (honest send limits), L1 (shared
// computer "Is this you?") and the smaller items. SQL behaviour was also run
// on the TEST branch in rolled-back transactions (see the report).

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const server = read("src/lib/verifyLaterServer.ts");
const auth = read("src/lib/serverAuth.ts");

function fnBody(source, name) {
  const start = source.search(new RegExp(`(export )?(async )?function ${name}\\b`));
  assert.ok(start >= 0, `${name} exists`);
  const next = source.slice(start + 10).search(/\n(export |async function |function |const [A-Z_]+ =)/);
  return source.slice(start, next < 0 ? undefined : start + 10 + next);
}

const ID = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
const T = 1_800_000_000_000;

// ---------------------------------------------------------------------------
// H2: binding to ONE session
// ---------------------------------------------------------------------------

test("the session claim: absent, 'none', or a well-formed id - anything else names nothing", () => {
  assert.deepEqual(parseSessionClaim(null), { kind: "absent" });
  assert.deepEqual(parseSessionClaim(undefined), { kind: "absent" });
  assert.deepEqual(parseSessionClaim(NO_SESSION_ID), { kind: "none" });
  assert.deepEqual(parseSessionClaim(ID.toUpperCase()), { kind: "id", id: ID });
  assert.deepEqual(parseSessionClaim("x' or 1=1 --"), { kind: "none" });
  assert.deepEqual(parseSessionClaim(""), { kind: "none" });
  assert.equal(SESSION_HEADER, "x-ta-session");
});

test("phase 1 / orphan: no header defers (changes nothing); 'none' ends every session; only a live session created at/after the cutoff can be kept", () => {
  const live = (createdAtMs) => ({ claim: { kind: "id", id: ID }, live: true, createdAtMs });
  assert.equal(bindingDecision({ claim: { kind: "absent" }, live: false, createdAtMs: null }, T), "defer");
  assert.equal(bindingDecision({ claim: { kind: "none" }, live: false, createdAtMs: null }, T), "end_all");
  assert.equal(bindingDecision({ claim: { kind: "id", id: ID }, live: false, createdAtMs: null }, T), "defer", "deleted / foreign / expired session");
  assert.equal(bindingDecision(live(T - 1), T), "defer", "a pre-verification session is never kept");
  assert.equal(bindingDecision(live(T), T), "bind");
  assert.equal(bindingDecision(live(T + 500), T), "bind");
  assert.equal(bindingDecision(live(T + 500), null), "end_all", "unknown verification moment: keep nothing");
});

test("phase 2 (keep / wipe) only runs for a request naming a live session", () => {
  assert.equal(phase2Allowed({ claim: { kind: "id", id: ID }, live: true, createdAtMs: T }), true);
  assert.equal(phase2Allowed({ claim: { kind: "id", id: ID }, live: false, createdAtMs: null }), false);
  assert.equal(phase2Allowed({ claim: { kind: "none" }, live: false, createdAtMs: null }), false);
  assert.equal(phase2Allowed({ claim: { kind: "absent" }, live: false, createdAtMs: null }), false);
});

test("the binding SQL keeps only the named session, only when no password could have opened it, and ends all others", () => {
  const sql = fnBody(server, "bindingSql");
  // password safe: none now, none removed at/after the cutoff
  assert.match(sql, /a\.password is not null or a\."updatedAt" >= \$3::timestamptz/);
  // keep: this user's, named, created at/after the cutoff, not expired, only when safe and claimed
  assert.match(sql, /s\."userId" = \$1::uuid and \$4::text is not null and s\.id::text = \$4::text/);
  assert.match(sql, /s\."createdAt" >= \$3::timestamptz and s\."expiresAt" > now\(\)/);
  assert.match(sql, /and \(select ok from safe\) and exists \(select 1 from claim\)/);
  // every other session ends; the password goes
  assert.match(sql, /and not exists \(select 1 from keep k where k\.id = s\.id\)/);
  assert.match(sql, /update neon_auth\.account set password = null/);
  // never reads, compares or returns a session token
  assert.doesNotMatch(server, /\.token\b|"token"|s\.token/);
});

test("phase 1 in requireServerUser: deferred before anything is written, ended when nothing could be kept, phase 2 needs a live session", () => {
  const phase1 = auth.slice(auth.indexOf('if (step === "phase1")'), auth.indexOf("let finished: FinishResult | null = null;"));
  assert.match(phase1, /const decision = bindingDecision\(session, supabaseUser\.auth_updated_at_ms\);/);
  assert.ok(phase1.indexOf('decision === "defer"') < phase1.indexOf("endPreVerificationSessions("), "defer before any write");
  assert.match(phase1, /"bind_deferred"/);
  assert.match(phase1, /if \(bound\.claimed && !bound\.kept\) throw new SessionEndedError/);
  const phase2 = auth.slice(auth.indexOf('if (step === "keep" || step === "wipe")'));
  assert.ok(phase2.indexOf("phase2Allowed(session)") < phase2.indexOf("finishVerification("));
  assert.match(auth, /verifySupabaseAccessToken\(authHeader, request\.headers\.get\(SESSION_HEADER\)\)/);
  assert.match(auth, /if \(error instanceof SessionEndedError\) return 401;/);
});

test("the token check looks the named session up for THIS user only, unexpired, in the same query", () => {
  const verify = read("src/lib/supabaseServerAuth.ts");
  assert.match(verify, /where s\.id::text = \$2::text and s\."userId" = u\.id and s\."expiresAt" > now\(\)/);
  assert.match(verify, /a\."providerId" = 'credential' and a\.password is not null\) as has_password/);
  assert.match(verify, /\[sub, sessionId\]/);
});

test("the orphan (account started by someone else, maybe straight through Neon's API) is bound the same way at bootstrap - customer AND business", () => {
  const boot = read("src/app/api/account/bootstrap/route.ts");
  const block = boot.slice(boot.indexOf("if (firstProfileBindingApplies("), boot.indexOf("const referralCode"));
  assert.match(block, /firstProfileBindingApplies\(\{ emailVerified: isEmailVerified, hasProfile: Boolean\(existingRow\), hasVerifyRow: user\.verifyLater\.hasRow, localBypass \}\)/);
  assert.doesNotMatch(block, /isBusiness/, "no business exclusion any more");
  assert.match(block, /await bindFirstProfile\(admin, user\)/);
  assert.match(block, /code: SESSION_REFRESH_CODE/);
  assert.match(block, /code: SESSION_ENDED_CODE/);
  assert.ok(boot.indexOf("bindFirstProfile(admin, user)") < boot.indexOf('admin.from("profiles").upsert('));
  const first = fnBody(server, "bindFirstProfile");
  assert.ok(first.indexOf('decision === "defer"') < first.indexOf("bindProvingSession("));
  assert.match(first, /decision === "bind" \? user\.session\.id : null/);
  // r27: plus how long to wait before refreshing (the floor is unchanged).
  assert.match(first, /bound\.kept \? \{ outcome: "refresh", retryAfterMs: refreshWaitMs\(bound\.floorSeconds, Date\.now\(\)\) \} : \{ outcome: "ended" \}/);
  assert.doesNotMatch(first, /wipeUnverifiedData|deviceCookie|creator_device_hash/, "no customer-only keep/wipe or device steps");
  // The old orphan wrapper had no callers (bindFirstProfile does the job): gone.
  assert.doesNotMatch(server, /hardenVerifiedOrphan/);
  const bind = fnBody(server, "bindProvingSession");
  assert.match(bind, /on conflict \(user_id\) do nothing/, "only the first caller binds");
  assert.match(bind, /input\.cutoffMs === null \? null : input\.sessionId/);
});

test("the browser names its session (id only, never the token) and says 'none' only after two deferred binds", () => {
  const client = read("src/lib/verifyLaterClient.ts");
  const fetcher = fnBody(client, "authedFetch");
  assert.match(fetcher, /\[SESSION_HEADER\]: sessionId \?\? NO_SESSION_ID/);
  assert.match(fetcher, /const sessionId = deferredBinds >= 2 \? null : await currentSessionId\(\);/);
  assert.match(fetcher, /if \(body\?\.reason === "bind_deferred"\) deferredBinds\+\+;/);
  const sid = fnBody(client, "currentSessionId").split("\n}\n")[0];
  assert.match(sid, /session\?\.id/);
  assert.doesNotMatch(sid, /token/);
  // Right after the code is entered the cached session is the OLD one: force a re-read.
  assert.match(fnBody(client, "finishVerificationHere"), /authedFetch\("\/api\/account\/verification", \{\}, 4, true\)/);
  // The bootstrap keeps the codes so authedFetch can act on them.
  assert.match(read("src/app/api/account/bootstrap/route.ts"), /error instanceof SessionRefreshError \|\| error instanceof SessionEndedError \? error\.code : undefined/);
  assert.match(read("src/app/api/account/verification/route.ts"), /code: SESSION_REFRESH_CODE, reason: error\.reason/);
});

test("a signed-out-for-safety customer is sent to sign in with a new code", () => {
  const page = read("src/app/customer/page.tsx");
  assert.match(page, /if \(result\.code === SESSION_ENDED_CODE\) \{[\s\S]*?signOutWithSupabase\(\)[\s\S]*?setIsLogin\(true\);[\s\S]*?tv\("api\.sessionEnded"\)/);
});

// ---------------------------------------------------------------------------
// H2: no password on customer accounts
// ---------------------------------------------------------------------------

test("passwords are removed only from unproved customer / no-profile accounts - never business, staff or admin", () => {
  const clear = fnBody(server, "clearPasswordBeforeProof");
  assert.match(clear, /u\."emailVerified" = false/);
  assert.match(clear, /not exists \(select 1 from public\.profiles p where p\.id = u\.id and p\.role <> 'customer'\)/);
  assert.match(clear, /a\."providerId" = 'credential' and a\.password is not null/);
});

test("the password goes the first time the server meets such an account: any request, a code being asked for, the send.otp webhook, registration", () => {
  // any authenticated request
  const block = auth.slice(auth.indexOf("The first time the server meets"), auth.indexOf("const unverified ="));
  assert.match(block, /step === "unverified" && supabaseUser\.has_password && passwordClearAllowed\(\{ emailVerified: false, profileRole: supabaseUser\.profile_role, moment: "before_proof" \}\)/);
  assert.match(block, /clearPasswordBeforeProof\(admin, \{ uid: supabaseUser\.id \}\)/);
  // our pages, before a sign-in code exists
  const login = read("src/lib/supabaseAuth.ts");
  const req = login.slice(login.indexOf("export const requestLoginCode"), login.indexOf("export const signInWithEmailCode"));
  assert.ok(req.indexOf("await clearPasswordBeforeCode(email)") >= 0 && req.indexOf("await clearPasswordBeforeCode(email)") < req.indexOf("sendVerificationOtp("), "cleared before the code is asked for");
  const helper = login.slice(login.indexOf("async function clearPasswordBeforeCode"), login.indexOf("export const requestLoginCode"));
  assert.match(helper, /await postAndRead\("\/api\/account\/before-code", \{ email: email\.trim\(\)\.toLowerCase\(\) \}\);/);
  // Still bounded to 3 s (r27: by a timer cleared once the answer is read,
  // instead of AbortSignal.timeout, which aborted the unread body later).
  assert.match(helper, /setTimeout\(\(\) => controller\.abort\(\), 3000\)/);
  const before = read("src/app/api/account/before-code/route.ts");
  assert.match(before, /clearPasswordBeforeProof\(getSupabaseAdmin\(\), \{ email \}\)/);
  assert.match(before, /before-code-ip:\$\{clientIp\(request\)\}/);
  // r24 checker: no per-address limit (the squatter could use it up and turn her call into a no-op)
  assert.doesNotMatch(before, /before-code-email/);
  assert.equal((before.match(/return OK\(\);/g) || []).length, 3, "the same answer whatever happens (no account enumeration)");
  assert.doesNotMatch(before, /requireServerUser/);
  // the webhook, before the code email is sent
  const hook = read("src/app/api/webhooks/neon-auth/route.ts");
  assert.ok(hook.indexOf("clearPasswordBeforeProof(") < hook.indexOf("getResend().emails.send"));
  assert.match(hook, /if \(user\.email_verified !== true && \/\^\[0-9a-f-\]\{36\}\$\/i\.test\(userId\)\)/);
  // registration (from the previous round)
  assert.match(fnBody(server, "registerUnverifiedCustomer"), /await clearThrowawayPassword\(admin, uid\)/);
});

// ---------------------------------------------------------------------------
// 0044 / 0045
// ---------------------------------------------------------------------------

test("0044: token_fresh() is STABLE, keyed on auth.uid(), fresh when there is no row, AND-ed into the ten customer policies, idempotent", () => {
  const sql = read("supabase/migrations/0044_auth_hardening.sql");
  assert.match(sql, /create or replace function public\.token_fresh\(\)\s+returns boolean\s+language sql\s+stable\s+security definer/);
  assert.match(sql, /where v\.user_id = auth\.uid\(\)\s+\), true\)/, "no row: fresh");
  assert.match(sql, /when v\.sessions_not_before is null then true/);
  assert.match(sql, /to_timestamp\(\(auth\.jwt\(\) ->> 'iat'\)::double precision\) >= v\.sessions_not_before/);
  assert.match(sql, /else false/, "a floor and no readable iat: refused");
  for (const [table, policy] of [
    ["profiles", "profiles self read"], ["bookings", "bookings customer read"], ["booking_payments", "booking_payments customer read"],
    ["orders", "orders customer read"], ["vouchers", "vouchers customer read"], ["waitlist", "waitlist customer read"],
    ["loyalty_accounts", "loyalty customer read"], ["gift_cards", "gift_cards purchaser read"], ["reviews", "reviews author read"],
    ["customer_vendor_relationships", "cvr customer read"],
  ]) {
    assert.ok(sql.includes(`'${table}',`) && sql.includes(`'${policy}'`), `${policy}`);
  }
  assert.match(sql, /'alter policy %I on public\.%I using \(\(\(select auth\.uid\(\)\) = %I\) and \(select public\.token_fresh\(\)\)\)'/);
  assert.doesNotMatch(sql, /alter policy[^;]*business/i, "business policies untouched");
  assert.match(sql, /add column if not exists keep_confirm_pending/);
  assert.match(sql, /create table if not exists public\.blob_cleanup_pending/);
  assert.doesNotMatch(sql.replace(/--[^\n]*/g, ""), /^\s*(update|delete)\b/im, "schema only: changes no row");
});

test("0045 (unapplied): clears passwords of customer / no-profile accounts only, and ships its read-only count query", () => {
  const sql = read("supabase/migrations/0045_clear_customer_throwaway_passwords.sql");
  assert.match(sql, /NOT APPLIED/);
  assert.match(sql, /--   select coalesce\(p\.role, '\(no profile\)'\) as role/);
  assert.match(sql, /and not exists \(\s*select 1 from public\.profiles p\s+where p\.id = a\."userId" and p\.role <> 'customer'\s*\)/);
  assert.match(sql, /a\."providerId" = 'credential'/);
});

// ---------------------------------------------------------------------------
// L1: shared computer
// ---------------------------------------------------------------------------

test("'keep' releases nothing until 'Is this you?' is answered yes", () => {
  const finish = fnBody(server, "finishVerification");
  assert.match(finish, /keep_confirm_pending = \$4/);
  assert.doesNotMatch(finish, /release_verified_customer_jobs|syncMarketingConsentToBrevo|sendWelcome/);
  const yes = fnBody(server, "confirmKeptData");
  assert.match(yes, /where user_id = \$1::uuid and keep_confirm_pending and verified_at is not null returning user_id/, "once");
  assert.match(yes, /release_verified_customer_jobs/);
  assert.match(yes, /syncMarketingConsentToBrevo/);
  assert.match(yes, /sendWelcome/);
  const no = fnBody(server, "startFresh");
  assert.match(no, /keep_confirm_pending and verified_at is not null/);
  assert.match(no, /wipeUnverifiedData\(admin, uid\)/, "the same guarded wipe");
  const shown = fnBody(server, "keepConfirmationFor");
  assert.match(shown, /extra->>'firstName'/);
  assert.match(shown, /j\.held order by j\.created_at desc limit 1/);
});

test("the verification route answers 'Is this you?' and forgets the device cookie either way", () => {
  const route = read("src/app/api/account/verification/route.ts");
  assert.match(route, /action === "confirm_keep" \|\| action === "start_fresh"/);
  assert.ok(route.indexOf('action === "confirm_keep" || action === "start_fresh"') < route.indexOf("if (!user.verifyLater.unverified) {"));
  assert.match(route, /response\.headers\.append\("Set-Cookie", clearedDeviceCookie\(\)\)/);
  assert.match(route, /confirmKeep,/);
});

test("explicit sign-out clears the device cookie through a same-origin server route", () => {
  const login = read("src/lib/supabaseAuth.ts");
  const out = login.slice(login.indexOf("export const signOutWithSupabase"));
  assert.ok(out.indexOf('fetch("/api/account/sign-out-device"') < out.indexOf("supabase.auth.signOut()"));
  const route = read("src/app/api/account/sign-out-device/route.ts");
  assert.match(route, /isCrossSiteBrowserRequest\(/);
  assert.match(route, /clearedDeviceCookie\(\)/);
  assert.match(server, /export function clearedDeviceCookie\(\): string \{\s+return deviceCookie\("", 0\);/);
  assert.match(server, /Max-Age=\$\{maxAgeSeconds\}/);
});

test("cross-site browser requests are refused; same-origin and non-browser ones are not", () => {
  const self = "https://turkanabla.com";
  assert.equal(isCrossSiteBrowserRequest("https://evil.example", "cross-site", self), true);
  assert.equal(isCrossSiteBrowserRequest(null, "same-site", self), true);
  assert.equal(isCrossSiteBrowserRequest("https://evil.example", null, self), true);
  assert.equal(isCrossSiteBrowserRequest("null", null, self), true);
  assert.equal(isCrossSiteBrowserRequest("https://turkanabla.com", "same-origin", self), false);
  assert.equal(isCrossSiteBrowserRequest(null, null, self), false);
});

test("'Is this you?' is one small accessible card with two 44px buttons, shown by the account bar", () => {
  const card = read("src/components/verify/KeepDetailsConfirm.tsx");
  assert.match(card, /aria-labelledby="keep-details-title"/);
  assert.match(card, /headingRef\.current\?\.focus\(\)/);
  assert.equal((card.match(/min-h-\[44px\]/g) || []).length, 2);
  assert.match(card, /t\("keep\.yes"\)/);
  assert.match(card, /t\("keep\.no"\)/);
  assert.match(card, /answerKeptDetails\(keep\)/);
  assert.match(card, /flex-col gap-2 sm:flex-row/, "stacked on a 390px screen");
  const bar = read("src/components/verify/UnverifiedEmailBanner.tsx");
  assert.match(bar, /if \(status\?\.verified && status\.confirmKeep\)/);
  assert.match(bar, /if \(status\.confirmKeep\) return;/, "no 'jobs sent' moment while the question is open");
  // r27: reworded to be calm for the honest user; still a real yes/no question.
  assert.equal(verifyMessages.en["keep.body"], "When this account was started, these details were saved: {details}. Are they yours?");
  assert.equal(verifyMessages.en["keep.yes"], "Yes, these are mine");
  assert.equal(verifyMessages.en["keep.no"], "No, start fresh");
});

// ---------------------------------------------------------------------------
// M3: honest send limits
// ---------------------------------------------------------------------------

test("no comment claims the browser-sent code is limited by us or by Neon", () => {
  const route = read("src/app/api/account/verification/route.ts");
  assert.match(route, /ADVISORY/);
  assert.doesNotMatch(route, /strict limits/);
  const login = read("src/lib/supabaseAuth.ts");
  assert.doesNotMatch(login, /Neon Auth throttles sends on its side/);
  const client = read("src/lib/verifyLaterClient.ts");
  assert.doesNotMatch(client, /\(strict limits\)/);
  assert.match(client, /Hard limits on every code email need the\s+\* send\.otp webhook/);
});

// ---------------------------------------------------------------------------
// Smaller items
// ---------------------------------------------------------------------------

test("first names: Unicode letters (Turkish too), spaces, hyphens, apostrophes - and nothing else", () => {
  for (const ok of ["Ayşe", "Gülşen Nur", "Çağla", "İpek", "Anne-Marie", "O'Neil", "D’Angelo", "José"]) {
    assert.equal(isValidFirstName(ok), true, ok);
    assert.equal(validateShortRegistration({ firstName: ok, email: "a@b.co", acceptedTerms: true }).firstName, undefined, ok);
  }
  for (const bad of ["<b>", "www.example.com", "Ayşe2", "a:b", "x/y", "-Ayşe", "Ayşe-", "A  B", "http://x", "😀"]) {
    assert.equal(isValidFirstName(bad), false, bad);
    assert.equal(validateShortRegistration({ firstName: bad, email: "a@b.co", acceptedTerms: true }).firstName, "unsafe", bad);
  }
  assert.equal(validateShortRegistration({ firstName: "A".repeat(61), email: "a@b.co", acceptedTerms: true }).firstName, "tooLong");
  assert.match(verifyMessages.en["register.error.firstName.unsafe"], /letters, spaces, hyphens and apostrophes/);
  assert.match(verifyMessages.tr["register.error.firstName.unsafe"], /kesme işareti/);
});

test("the welcome email subject can only carry a plain first name", () => {
  assert.equal(subjectSafeName("Ayşe"), "Ayşe");
  assert.equal(subjectSafeName("  Gülşen   Nur "), "Gülşen Nur");
  assert.equal(subjectSafeName("Claim your prize at evil.example"), "");
  assert.equal(subjectSafeName("https://evil.example"), "");
  assert.equal(subjectSafeName("A".repeat(41)), "");
  assert.equal(subjectSafeName(null), "");
  const welcome = fnBody(server, "sendWelcome");
  assert.match(welcome, /name: subjectSafeName\(name\) \|\| tEmail\("shell\.defaultName"\)/);
});

test("a failed or partial photo clean-up is recorded and retried by the next daily run", () => {
  const del = fnBody(server, "deleteBlobPrefix");
  assert.match(del, /insert into public\.blob_cleanup_pending \(prefix, last_error\)/);
  assert.match(del, /on conflict \(prefix\) do update set attempts = blob_cleanup_pending\.attempts \+ 1/);
  assert.match(del, /if \(!hasMore\) return true;/);
  const retry = fnBody(server, "retryPendingBlobCleanup");
  assert.match(retry, /delete from public\.blob_cleanup_pending where prefix = \$1/);
  const cron = read("src/app/api/cron/expire-pending/route.ts");
  assert.match(cron, /await retryPendingBlobCleanup\(admin\)/);
});

test("rows proved in Neon but with no later request no longer use up the cron batch", () => {
  const run = fnBody(server, "runUnverifiedCleanup");
  assert.match(run, /where v\.verified_at is null\s+[\s\S]*?and \(u\.id is null or u\."emailVerified" = false\)\s+order by v\.created_at\s+limit \$1/);
});

test("rate-limit counters past their window are purged by the daily cron", () => {
  assert.match(fnBody(server, "purgeExpiredRateLimits"), /delete from public\.rate_limits where reset_at < now\(\) - interval '1 day'/);
  assert.match(read("src/app/api/cron/expire-pending/route.ts"), /await purgeExpiredRateLimits\(admin\)/);
});

test("the six code boxes show a focus ring (the real input is invisible)", () => {
  const box = read("src/components/verify/CodeInput.tsx");
  assert.match(box, /data-code-focus-ring className="relative rounded-xl focus-within:outline-none focus-within:ring-2 focus-within:ring-black focus-within:ring-offset-2"/);
});

test("Turkish buttons use the formal siz", () => {
  assert.equal(verifyMessages.tr["banner.enterCode"], "Kodu girin");
  assert.equal(verifyMessages.tr["register.existing.other"], "Başka bir e-posta kullanın");
  // r27 reworded the card: "Evet, bunlar benim" has no verb (no register to
  // get wrong); the title keeps the formal imperative (-in).
  assert.equal(verifyMessages.tr["keep.yes"], "Evet, bunlar benim");
  assert.equal(verifyMessages.tr["keep.no"], "Hayır, sıfırdan başlayın");
  assert.equal(verifyMessages.tr["keep.title"], "Bilgilerinizi kontrol edin");
});

test("business sign-up can reuse the binding helper (documented call)", () => {
  const bind = server.slice(server.indexOf("For any account whose email has JUST been proved"), server.indexOf("export async function bindProvingSession"));
  assert.match(bind, /bindingDecision\(user\.session, user\.verifyLater\.authUpdatedAtMs\)/);
  assert.match(bind, /await bindProvingSession\(admin, \{/);
  assert.match(bind, /SESSION_ENDED_CODE/);
  assert.match(auth, /session: \{ claim: SessionClaim; id: string \| null; live: boolean; createdAtMs: number \| null \};/);
});
