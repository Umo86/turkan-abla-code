// r28 fix 1: nothing of one account may stay in the tab when another signs in
// (or the first signs out); a draft typed while signed OUT still survives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  ACCOUNT_SCOPED_LOCAL_KEYS,
  ACCOUNT_SCOPED_ONCE_PREFIXES,
  ACCOUNT_SCOPED_SESSION_KEYS,
  LAST_ACCOUNT_KEY,
  SIGNUP_DOB_KEY,
  SIGNUP_DRAFT_KEY,
  accountMarker,
  accountTransition,
  clearAccountScopedStorage,
  observeAccount,
  onAccountReset,
  resetsMemory,
  signupDraftBelongsTo,
} from "../src/lib/accountScope.ts";
import { emptyDraft, jobDraftOwnedBy, jobDraftVisibleTo, sanitizeJobDraft } from "../src/lib/jobDraft.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, "utf8");

function fakeStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

const A = "0b9f6c1e-aaaa-4aaa-8aaa-000000000001";
const B = "0b9f6c1e-bbbb-4bbb-8bbb-000000000002";

test("transitions: sign-out and a different account reset; first sign-in and the same account do not", () => {
  assert.equal(accountTransition(undefined, null, A), "signedIn");
  assert.equal(accountTransition(undefined, accountMarker(A), A), "signedIn");
  assert.equal(accountTransition(A, accountMarker(A), A), "same");
  assert.equal(accountTransition(A, accountMarker(A), null), "signedOut");
  assert.equal(accountTransition(A, accountMarker(A), B), "changed");
  // A signed out (tab holds nobody), then B signs in: the device remembers A.
  assert.equal(accountTransition(null, accountMarker(A), B), "changed");
  // A reload after A, B signs in.
  assert.equal(accountTransition(undefined, accountMarker(A), B), "changed");
  assert.equal(accountTransition(null, null, null), "same");
  assert.equal(accountTransition(undefined, null, null), "same");
  assert.ok(resetsMemory("signedOut") && resetsMemory("changed"));
  assert.ok(!resetsMemory("signedIn") && !resetsMemory("same"));
});

test("the device keeps a short hash of the last account, never the id", () => {
  const marker = accountMarker(A);
  assert.match(marker, /^[0-9a-f]{8}$/);
  assert.notEqual(marker, accountMarker(B));
  assert.ok(!marker.includes(A.slice(0, 8)));
});

test("another account: every unkeyed preference goes; drafts typed signed out stay", () => {
  const local = fakeStorage({
    profileNudgeDismissedAt: "1",
    "pwa-install-dismissed-at": "1",
    "pwa-install-shown-at": "1",
    "pwa-installed": "1",
    ta_job_draft_v1: JSON.stringify({ description: "signed-out draft" }),
    ta_job_post_pending: "1",
    [SIGNUP_DRAFT_KEY]: JSON.stringify({ email: "b@example.com" }),
  });
  const session = fakeStorage({ ta_delight_flash: "x", [SIGNUP_DOB_KEY]: "1990-01-01" });
  const removed = clearAccountScopedStorage("changed", local, session, "b@example.com");
  for (const key of ACCOUNT_SCOPED_LOCAL_KEYS) assert.equal(local.getItem(key), null, key);
  for (const key of ACCOUNT_SCOPED_SESSION_KEYS) assert.equal(session.getItem(key), null, key);
  assert.ok(removed.includes("profileNudgeDismissedAt"));
  // A fact about the device, and the drafts "do not lose the info" protects.
  assert.equal(local.getItem("pwa-installed"), "1");
  assert.ok(local.getItem("ta_job_draft_v1"));
  assert.equal(local.getItem("ta_job_post_pending"), "1");
  // Her own sign-up form (same address) survives the sign-in it led to.
  assert.ok(local.getItem(SIGNUP_DRAFT_KEY));
  assert.equal(session.getItem(SIGNUP_DOB_KEY), "1990-01-01");
});

test("a sign-up form typed for another address (and its date of birth) goes when an account signs in", () => {
  const local = fakeStorage({ [SIGNUP_DRAFT_KEY]: JSON.stringify({ email: "A@Example.com", firstName: "Ayse" }) });
  const session = fakeStorage({ [SIGNUP_DOB_KEY]: "1990-01-01" });
  clearAccountScopedStorage("signedIn", local, session, "b@example.com");
  assert.equal(local.getItem(SIGNUP_DRAFT_KEY), null);
  assert.equal(session.getItem(SIGNUP_DOB_KEY), null);
  assert.ok(signupDraftBelongsTo("A@example.com ", "a@EXAMPLE.com"));
  assert.ok(signupDraftBelongsTo("a@example.com", null), "signed out, it is the visitor's");
  assert.ok(!signupDraftBelongsTo("a@example.com", "b@example.com"));
});

test("sign-out: the pending celebration goes, the account's preferences stay for her return", () => {
  const local = fakeStorage({ profileNudgeDismissedAt: "1" });
  const session = fakeStorage({ ta_delight_flash: "x" });
  clearAccountScopedStorage("signedOut", local, session);
  assert.equal(session.getItem("ta_delight_flash"), null);
  assert.equal(local.getItem("profileNudgeDismissedAt"), "1");
});

test("observeAccount: holders are emptied on sign-out and on another account, before it loads", () => {
  const local = fakeStorage();
  const session = fakeStorage({ ta_delight_flash: "x" });
  globalThis.window = { localStorage: local, sessionStorage: session };
  try {
    const calls = [];
    const stop = onAccountReset((next, transition) => calls.push([next, transition]));
    assert.equal(observeAccount(A, "a@example.com"), "signedIn");
    assert.deepEqual(calls, []);
    assert.equal(local.getItem(LAST_ACCOUNT_KEY), accountMarker(A));
    assert.equal(observeAccount(A), "same");
    local.setItem("profileNudgeDismissedAt", "1");
    assert.equal(observeAccount(null), "signedOut");
    assert.deepEqual(calls, [[null, "signedOut"]]);
    assert.equal(session.getItem("ta_delight_flash"), null);
    assert.equal(local.getItem("profileNudgeDismissedAt"), "1", "kept until someone else signs in");
    assert.equal(observeAccount(B, "b@example.com"), "changed");
    assert.deepEqual(calls.at(-1), [B, "changed"]);
    assert.equal(local.getItem("profileNudgeDismissedAt"), null);
    assert.equal(local.getItem(LAST_ACCOUNT_KEY), accountMarker(B));
    // Straight from B to A with no sign-out in between.
    assert.equal(observeAccount(A), "changed");
    stop();
    observeAccount(null);
    assert.equal(calls.length, 3, "unsubscribed");
  } finally {
    delete globalThis.window;
  }
});

test("job drafts: typed signed out follows her in; typed as A is A's alone", () => {
  const signedOut = { ...emptyDraft(), description: "Balayage please" };
  assert.ok(jobDraftVisibleTo(signedOut, null));
  assert.ok(jobDraftVisibleTo(signedOut, A), "survives sign-in");
  assert.ok(jobDraftVisibleTo(signedOut, B), "survives registration");
  const ownedByA = jobDraftOwnedBy(signedOut, A);
  assert.equal(ownedByA.ownerId, A);
  assert.ok(jobDraftVisibleTo(ownedByA, A));
  assert.ok(!jobDraftVisibleTo(ownedByA, B));
  assert.ok(!jobDraftVisibleTo(ownedByA, null), "not to the next signed-out visitor either");
  assert.equal(jobDraftOwnedBy(signedOut, null), signedOut, "signed out, no owner is added");
  assert.ok(!jobDraftVisibleTo(null, A));
  // The owner survives the server round trip; anything odd is dropped.
  assert.equal(sanitizeJobDraft(ownedByA).ownerId, A);
  assert.equal("ownerId" in sanitizeJobDraft({ ownerId: "x\"; drop" }), false);
  assert.equal("ownerId" in sanitizeJobDraft(signedOut), false);
});

test("BusinessProvider: resetAccountState puts EVERY piece of state back, and runs before another account loads", () => {
  const source = read("src/context/BusinessContext.tsx");
  const provider = source.slice(source.indexOf("export function BusinessProvider"));
  const setters = [...provider.matchAll(/const \[\w+, (set\w+)\] = useState/g)].map((match) => match[1]);
  assert.ok(setters.length >= 20, `found ${setters.length} state fields`);
  const reset = provider.slice(provider.indexOf("const resetAccountState"), provider.indexOf("const load = async"));
  for (const setter of setters) assert.ok(reset.includes(`${setter}(`), `${setter} is not reset`);
  const load = provider.slice(provider.indexOf("const load = async"), provider.indexOf("const generation = ++generationRef.current"));
  assert.match(load, /observeAccount\(userId\)/);
  assert.match(load, /appliedAccountRef\.current !== userId\) resetAccountState\(\)/);
  assert.match(provider, /onAccountReset\(\(\) => \{\s*if \(!cancelled\) resetAccountState\(\);/);
  assert.match(provider, /event === "SIGNED_OUT"\) observeAccount\(null\)/);
});

test("every holder subscribes, and sign-in / sign-out report the account", () => {
  const auth = read("src/lib/supabaseAuth.ts");
  const signIn = auth.slice(auth.indexOf("export const signInWithEmailCode"), auth.indexOf("export const signOutWithSupabase"));
  assert.match(signIn, /observeAccount\(refreshed\.session\.user\.id/);
  const signOut = auth.slice(auth.indexOf("export const signOutWithSupabase"), auth.indexOf("// Email verification"));
  assert.match(signOut, /supabase\.auth\.signOut\(\)[\s\S]*observeAccount\(null\)/);
  assert.match(read("src/hooks/useSupabaseUser.ts"), /onAccountReset\(/);
  assert.match(read("src/context/DelightContext.tsx"), /onAccountReset\(\(\) => \{\s*queueRef\.current = EMPTY_QUEUE;/);
  const form = read("src/components/jobs/JobForm.tsx");
  assert.match(form, /jobDraftVisibleTo\(localCopy, viewerId\)/);
  assert.match(form, /jobDraftVisibleTo\(serverCopy, viewerId\)/);
  assert.match(form, /writeLocalJobDraft\(jobDraftOwnedBy\(draft, user\?\.id\)\)/);
  assert.match(read("src/app/api/jobs/draft/submit/route.ts"), /if \(!jobDraftVisibleTo\(draft\.payload, user\.uid\)\)/);
  assert.match(read("src/components/business-onboarding/BusinessStartWizard.tsx"), /signupDraftBelongsTo\(stored\.email, user\?\.email\)/);
});

function listStorage(entries = {}) {
  const store = fakeStorage(entries);
  Object.defineProperty(store, "length", { get: () => store.map.size });
  store.key = (index) => [...store.map.keys()][index] ?? null;
  return store;
}

test("the 'job is live' flag is keyed by an account hash, never the email; email-keyed ones go on sight", () => {
  const banner = read("src/components/verify/UnverifiedEmailBanner.tsx");
  assert.match(banner, /once: `job_released:\$\{accountMarker\(accountIdRef\.current \|\| String\(status\.email \|\| ""\)\)\}`/);
  assert.doesNotMatch(banner, /job_released:\$\{status\.email\}/);
  const local = listStorage({
    "ta_delight_once:job_released:deniz@example.com": "1",
    [`ta_delight_once:job_released:${accountMarker(A)}`]: "1",
    "ta_delight_once:checkout:cs_123": "1",
  });
  clearAccountScopedStorage("same", local, fakeStorage(), "a@example.com");
  assert.equal(local.getItem("ta_delight_once:job_released:deniz@example.com"), null, "email-keyed flag removed");
  assert.equal(local.getItem(`ta_delight_once:job_released:${accountMarker(A)}`), "1", "kept for the same account");
  clearAccountScopedStorage("changed", local, fakeStorage(), "b@example.com");
  assert.equal(local.getItem(`ta_delight_once:job_released:${accountMarker(A)}`), null, "another account: gone");
  assert.equal(local.getItem("ta_delight_once:checkout:cs_123"), "1", "event-keyed flags are not account data");
});

test("the once-prefix list names the job-released flag", () => {
  assert.deepEqual([...ACCOUNT_SCOPED_ONCE_PREFIXES], ["ta_delight_once:job_released:"]);
});

// Final check r28: the server no longer hands a draft typed as account A to
// whoever holds the device cookie next; the form hid it, the answer did not.
test("GET /api/jobs/draft: an owned draft goes only to its owner's token", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const root = fileURLToPath(new URL("../", import.meta.url));
  const route = readFileSync(`${root}src/app/api/jobs/draft/route.ts`, "utf8");
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function PUT"));
  const gate = get.indexOf("if (draft.payload?.ownerId) {");
  assert.ok(gate > 0 && gate < get.indexOf("return NextResponse.json({ draft: draft.payload }"), "gate before the payload is sent");
  assert.match(get, /verifySupabaseAccessToken\(request\.headers\.get\("authorization"\)\)\.then\(\(user\) => user\.id\)\.catch\(\(\) => null\)/);
  assert.match(get, /if \(!jobDraftVisibleTo\(draft\.payload, viewer\)\) return NextResponse\.json\(\{ draft: null \}/);
  const client = readFileSync(`${root}src/lib/jobDraftClient.ts`, "utf8");
  const fetchDraft = client.slice(client.indexOf("export async function fetchServerJobDraft"), client.indexOf("export interface SubmitDraftResult"));
  assert.match(fetchDraft, /Authorization: `Bearer \$\{token\}`/);
});
