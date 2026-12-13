import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  bindingDecision,
  firstProfileBindingApplies,
  parseSessionClaim,
  passwordClearAllowed,
} from "../src/lib/verifyLater.ts";

// r24 business sign-up hardening: the same takeover fix as customers, for
// business owners (bootstrap) and staff invitees (accept-staff-invite). SQL
// behaviour was run on the TEST branch in rolled-back transactions.

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const ID = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
const T = 1_800_000_000_000;

function fnBody(source, name) {
  const start = source.search(new RegExp(`(export )?(async )?function ${name}\\b`));
  assert.ok(start >= 0, `${name} exists`);
  const next = source.slice(start + 10).search(/\n(export |async function |function |const [A-Z_]+ =)/);
  return source.slice(start, next < 0 ? undefined : start + 10 + next);
}

// ---------------------------------------------------------------------------
// Which accounts may have the password cleared
// ---------------------------------------------------------------------------
test("password rule: an unverified account with no profile (a sign-up in progress of any role) - yes", () => {
  assert.equal(passwordClearAllowed({ emailVerified: false, profileRole: null, moment: "before_proof" }), true);
  assert.equal(passwordClearAllowed({ emailVerified: false, profileRole: null, moment: "first_profile_binding" }), true);
});

test("password rule: an unverified customer - yes, as before", () => {
  assert.equal(passwordClearAllowed({ emailVerified: false, profileRole: "customer", moment: "before_proof" }), true);
});

test("password rule: a just-verified account with no profile, at its first profile binding - yes; at any other moment - no", () => {
  assert.equal(passwordClearAllowed({ emailVerified: true, profileRole: null, moment: "first_profile_binding" }), true);
  assert.equal(passwordClearAllowed({ emailVerified: true, profileRole: null, moment: "before_proof" }), false);
});

test("password rule: a verified business, staff or admin account with a profile - NEVER, at any moment", () => {
  for (const role of ["business", "staff", "admin"]) {
    for (const moment of ["before_proof", "first_profile_binding"]) {
      assert.equal(passwordClearAllowed({ emailVerified: true, profileRole: role, moment }), false, `${role} ${moment}`);
      assert.equal(passwordClearAllowed({ emailVerified: false, profileRole: role, moment }), false, `unverified ${role} ${moment}`);
    }
  }
});

test("password rule: a verified customer with a profile is left alone here (0045 is a separate step)", () => {
  assert.equal(passwordClearAllowed({ emailVerified: true, profileRole: "customer", moment: "first_profile_binding" }), false);
  assert.equal(passwordClearAllowed({ emailVerified: true, profileRole: "customer", moment: "before_proof" }), false);
});

test("the SQL of clearPasswordBeforeProof is the before_proof half of the rule", () => {
  const server = read("src/lib/verifyLaterServer.ts");
  const clear = fnBody(server, "clearPasswordBeforeProof");
  assert.match(clear, /u\."emailVerified" = false/);
  assert.match(clear, /not exists \(select 1 from public\.profiles p where p\.id = u\.id and p\.role <> 'customer'\)/);
  // serverAuth uses the rule itself
  const auth = read("src/lib/serverAuth.ts");
  assert.match(auth, /passwordClearAllowed\(\{ emailVerified: false, profileRole: supabaseUser\.profile_role, moment: "before_proof" \}\)/);
});

// ---------------------------------------------------------------------------
// When the first-profile binding runs
// ---------------------------------------------------------------------------
test("first-profile binding: verified, no profile, no row, no bypass - and only then", () => {
  const base = { emailVerified: true, hasProfile: false, hasVerifyRow: false, localBypass: false };
  assert.equal(firstProfileBindingApplies(base), true);
  assert.equal(firstProfileBindingApplies({ ...base, emailVerified: false }), false, "unverified: verify-later rules instead");
  assert.equal(firstProfileBindingApplies({ ...base, hasProfile: true }), false, "established account untouched");
  assert.equal(firstProfileBindingApplies({ ...base, hasVerifyRow: true }), false, "already bound: the retry proceeds");
  assert.equal(firstProfileBindingApplies({ ...base, localBypass: true }), false);
});

// ---------------------------------------------------------------------------
// Business binding decision paths (the same bindingDecision as customers)
// ---------------------------------------------------------------------------
test("business binding decision: proving session named -> bind; nothing named -> defer; 'none' -> end_all; old session -> defer", () => {
  const cutoff = T;
  assert.equal(bindingDecision({ claim: parseSessionClaim(ID), live: true, createdAtMs: T + 1000 }, cutoff), "bind");
  assert.equal(bindingDecision({ claim: parseSessionClaim(null), live: false, createdAtMs: null }, cutoff), "defer");
  assert.equal(bindingDecision({ claim: parseSessionClaim("none"), live: false, createdAtMs: null }, cutoff), "end_all");
  assert.equal(bindingDecision({ claim: parseSessionClaim(ID), live: true, createdAtMs: T - 1000 }, cutoff), "defer", "a pre-proof (attacker or sign-up) session is never kept");
  assert.equal(bindingDecision({ claim: parseSessionClaim(ID), live: false, createdAtMs: T + 1000 }, cutoff), "defer");
  assert.equal(bindingDecision({ claim: parseSessionClaim(ID), live: true, createdAtMs: T + 1000 }, null), "end_all");
});

test("bindFirstProfile maps the SQL result to refresh / ended / proceed and has no customer-only steps", () => {
  const server = read("src/lib/verifyLaterServer.ts");
  const body = fnBody(server, "bindFirstProfile");
  assert.match(body, /if \(decision === "defer"\) return \{ outcome: "refresh", reason: "bind_deferred" \};/);
  assert.match(body, /if \(!bound\.claimed\) return \{ outcome: "proceed" \};/);
  // r27: the refresh answer also says how long to wait (the floor is unchanged).
  assert.match(body, /return bound\.kept \? \{ outcome: "refresh", retryAfterMs: refreshWaitMs\(bound\.floorSeconds, Date\.now\(\)\) \} : \{ outcome: "ended" \};/);
  assert.doesNotMatch(body, /wipe|device|keep_confirm/i);
});

// ---------------------------------------------------------------------------
// Business bootstrap: order of the gates is unchanged
// ---------------------------------------------------------------------------
test("business bootstrap: age gate (and forgetRefusedApplicant) before any write, then mobile/country/phone, then the binding, then the profile", () => {
  const boot = read("src/app/api/account/bootstrap/route.ts");
  const at = (needle) => {
    const index = boot.indexOf(needle);
    assert.ok(index > 0, `missing: ${needle}`);
    return index;
  };
  const age = at('ageResult === "under_age"');
  const forget = at("if (!existingRow) await forgetRefusedApplicant(admin, user.uid, request, refused, await ageRefusalMayRemove(admin, user));");
  const mobile = at("if (isBusiness && !existingRow && !phoneNumber)");
  const country = at("if (isBusiness && !existingRow && !businessCountry)");
  const phoneTaken = at("await isBusinessPhoneTaken(admin, phoneNumber, user.uid)");
  const verifyFirst = at("if (!isEmailVerified && isBusiness)");
  const bind = at("await bindFirstProfile(admin, user)");
  const upsert = at('admin.from("profiles").upsert(');
  assert.ok(age < forget && forget < mobile && mobile < country && country < phoneTaken && phoneTaken < verifyFirst && verifyFirst < bind && bind < upsert);
  // Nothing is written before the age gate (the only writes are the binding, the verify-later row and the profile).
  const beforeAge = boot.slice(boot.indexOf("export async function POST"), age);
  assert.doesNotMatch(beforeAge, /\.upsert\(|\.insert\(|bindFirstProfile|registerUnverifiedCustomer\(admin/);
  // Business rules intact.
  assert.match(boot, /code: typedPhone \? "invalid_phone" : "phone_required"/);
  assert.match(boot, /code: "country_required"/);
  assert.match(boot, /isBusiness && businessCountry && !existing\.country \? \{ country: businessCountry \}/);
  assert.match(boot, /if \(isBusinessPhoneConflict\(error\)\)/);
  // The catch still passes code/reason through.
  assert.match(boot, /\.\.\.\(code \? \{ code \} : \{\}\), \.\.\.\(reason \? \{ reason \} : \{\}\)/);
});

// ---------------------------------------------------------------------------
// The wizard: authedFetch, both codes, password cleared right after sign-up
// ---------------------------------------------------------------------------
test("the business wizard creates the account row through authedFetch and handles session_refresh and session_ended", () => {
  const wizard = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  assert.match(wizard, /import \{ authedFetch \} from "@\/lib\/verifyLaterClient";/);
  const boot = wizard.slice(wizard.indexOf("const bootstrap = async"), wizard.indexOf("const restartWithNewCode"));
  assert.match(boot, /await authedFetch\("\/api\/account\/bootstrap", \{/);
  assert.match(boot, /\}, 4, true\);/, "forced first refresh; authedFetch retries on session_refresh");
  assert.doesNotMatch(boot, /await fetch\("\/api\/account\/bootstrap"/);
  assert.match(boot, /if \(result\.code === SESSION_ENDED_CODE\) \{\s*await restartWithNewCode\(\);\s*return "ended";/);
  const restart = wizard.slice(wizard.indexOf("const restartWithNewCode"), wizard.indexOf("const afterAccountCreated"));
  assert.match(restart, /signOutWithSupabase\(\)/);
  assert.match(restart, /setPurpose\("sign_in"\)/);
  assert.match(restart, /setView\("code"\)/);
  assert.match(restart, /setAlert\(tVerify\("api\.sessionEnded"\)\)/);
  assert.match(restart, /await requestLoginCode\(email\)/);
  // Step-1 answers survive: the account state is not reset and the drafts are not cleared.
  assert.doesNotMatch(restart, /setAccount\(|clearDrafts\(|sessionStorage\.removeItem/);
  // Onboarding steps also go through authedFetch (a stale token is refreshed).
  assert.match(wizard, /await authedFetch\("\/api\/account\/onboarding", \{/);
});

test("the throwaway password of a new business sign-up is removed before the code is sent", () => {
  const lib = read("src/lib/supabaseAuth.ts");
  const register = lib.slice(lib.indexOf("export const registerBusinessWithSupabase"), lib.indexOf("async function clearPasswordBeforeCode"));
  assert.ok(register.indexOf("supabase.auth.signUp(") < register.indexOf("await clearPasswordBeforeCode(email)"));
  assert.ok(register.indexOf("await clearPasswordBeforeCode(email)") < register.indexOf("sendEmailVerificationCode("));
});

// ---------------------------------------------------------------------------
// Staff invite acceptance and admin sign-out
// ---------------------------------------------------------------------------
test("staff invite: the first acceptance binds to the proving session; an existing account is untouched", () => {
  const route = read("src/app/api/account/accept-staff-invite/route.ts");
  assert.match(route, /firstProfileBindingApplies\(\{ emailVerified: true, hasProfile: typeof user\.profile\.id === "string", hasVerifyRow: user\.verifyLater\.hasRow/);
  assert.ok(route.indexOf("if (!user.email_confirmed_at)") < route.indexOf("bindFirstProfile(admin, user)"));
  assert.ok(route.indexOf("bindFirstProfile(admin, user)") < route.indexOf('admin.from("profiles").upsert('));
  assert.match(route, /\.\.\.\(code \? \{ code \} : \{\}\), \.\.\.\(reason \? \{ reason \} : \{\}\)/);
  const client = read("src/lib/auth.ts");
  const accept = client.slice(client.indexOf("export const acceptStaffInviteWithCode"), client.indexOf("Fully deletes the current user's account"));
  assert.match(accept, /authedFetch\("\/api\/account\/accept-staff-invite"/);
  assert.match(accept, /result\.code === "session_ended"/);
  const page = read("src/app/business/login/page.tsx");
  assert.match(page, /code === "session_ended"\) \{ setStaffCodeSent\(false\); setStaffCode\(""\); setResendAfter\(0\); \}/);
});

test("admin sign-out uses the shared sign-out (device cookie cleared)", () => {
  const gs = read("src/app/gs/page.tsx");
  const handler = gs.slice(gs.indexOf("const handleSignOut"), gs.indexOf("const loginErrorText"));
  assert.match(handler, /await signOutWithSupabase\(\);/);
  assert.doesNotMatch(handler, /auth\.signOut\(\)/);
  const lib = read("src/lib/supabaseAuth.ts");
  const signOut = lib.slice(lib.indexOf("export const signOutWithSupabase"), lib.indexOf("export const resendSignupEmailOtp"));
  assert.match(signOut, /await postAndRead\("\/api\/account\/sign-out-device"\);/);
});

// ---------------------------------------------------------------------------
// Migration 0046
// ---------------------------------------------------------------------------
test("0046 ANDs token_fresh() into business and staff SELECT policies and keeps clients' write expressions", () => {
  const sql = read("supabase/migrations/0046_business_token_floor.sql");
  for (const policy of ["bookings business read", "booking_payments business read", "payout_requests owner read", "staff_invites business read", "businesses owner read", "staff_time_off own read", "payment_refunds business read"]) {
    assert.ok(sql.includes(`'${policy}'`), policy);
  }
  assert.match(sql, /alter policy %I on public\.%I using \(\(%s\) and \(select public\.token_fresh\(\)\)\)/);
  assert.match(sql, /create policy "clients owner read" on public\.clients for select to authenticated\s+using \(public\.is_business_owner\(business_id\) and \(select public\.token_fresh\(\)\)\);/);
  assert.match(sql, /"clients owner insert" on public\.clients for insert to authenticated\s+with check \(public\.is_business_owner\(business_id\)\);/);
  assert.match(sql, /"clients owner update" on public\.clients for update to authenticated\s+using \(public\.is_business_owner\(business_id\)\)\s+with check \(public\.is_business_owner\(business_id\)\);/);
  assert.match(sql, /"clients owner delete" on public\.clients for delete to authenticated\s+using \(public\.is_business_owner\(business_id\)\);/);
  assert.doesNotMatch(sql, /create or replace function public\.is_business_owner/, "the helper itself is unchanged (it is also used by write policies)");
});
