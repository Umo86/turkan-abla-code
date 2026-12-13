import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// r27: defects found by the live test of the deployed test site (r24 tester).
// Each section names the defect it guards.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// 1. Dashboard hung after the business wizard / a sign-in by code
// ---------------------------------------------------------------------------

test("1: cause - Neon's auth adapter never tells this tab's onAuthStateChange about its own sign-in", () => {
  // The provider relied on onAuthStateChange to load after a sign-in without a
  // reload. The adapter forwards broadcast messages to its listeners only when
  // they come from ANOTHER tab, so a same-tab sign-in never reached it.
  const adapter = read("node_modules/@neondatabase/auth/dist/supabase-adapter-hYitiCZ_.mjs");
  const forward = adapter.slice(adapter.indexOf("getGlobalBroadcastChannel().subscribe((message) => {"));
  assert.match(forward.slice(0, 200), /if \(message\.clientId === CURRENT_TAB_CLIENT_ID\) return;/);
});

test("1: the business provider loads when the dashboard asks, not only at mount", async () => {
  const { shouldLoadBusinessData } = await import("../src/lib/businessDataLoad.ts");
  const none = { inFlight: null, currentGeneration: 0, loadedFor: null };
  // Mounted signed out (wizard, sign-in page): nothing loaded -> the dashboard's request loads.
  assert.equal(shouldLoadBusinessData(none, "u1"), true);
  // Loaded while on wizard step 1, before the business row existed -> load again.
  assert.equal(shouldLoadBusinessData({ ...none, currentGeneration: 1, loadedFor: { userId: "u1", hadBusiness: false } }, "u1"), true);
  // Loaded with the business -> reused, unless fresh from the wizard (force).
  const loaded = { ...none, currentGeneration: 1, loadedFor: { userId: "u1", hadBusiness: true } };
  assert.equal(shouldLoadBusinessData(loaded, "u1"), false);
  assert.equal(shouldLoadBusinessData(loaded, "u1", true), true);
  // Another account in the same tab -> load theirs.
  assert.equal(shouldLoadBusinessData(loaded, "u2"), true);
  // A load already running for this user is not doubled, even when forced...
  assert.equal(shouldLoadBusinessData({ ...none, inFlight: { userId: "u1", generation: 2 }, currentGeneration: 2 }, "u1", true), false);
  // ...but a superseded one (a retry started after it) does not block.
  assert.equal(shouldLoadBusinessData({ ...none, inFlight: { userId: "u1", generation: 2 }, currentGeneration: 3 }, "u1"), true);

  const context = read("src/context/BusinessContext.tsx");
  assert.match(context, /shouldLoadBusinessData\(state, userId, options\?\.force === true\)/);
  // Only the newest load writes state; the flag is set by it alone.
  // r28: the flag is set by markLoaded(), once, and still only by the newest load.
  assert.match(context, /if \(markedLoaded \|\| !live\(\)\) return;\s*markedLoaded = true;\s*inFlightRef\.current = null;\s*loadedForRef\.current = \{ userId, hadBusiness \};\s*setBusinessDataLoaded\(true\);/);
  assert.match(context, /ensureBusinessData, reloadBusinessData,|ensureBusinessData,\s*reloadBusinessData,/);

  const page = read("src/app/dashboard/page.tsx");
  assert.match(page, /ensureBusinessData\(user\.id, \{ force: arrivedFromWizard \}\)/);
  assert.match(page, /const arrivedFromWizard = searchParams\.get\("welcome"\) === "1"/);
});

test("1: a loading screen retries once, then says so with Try again", async () => {
  const { startLoadWatchdog, LOAD_RETRY_AFTER_MS, LOAD_GIVE_UP_AFTER_MS } = await import("../src/lib/loadWatchdog.ts");
  const timers = [];
  const setTimer = (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length - 1; };
  const clearTimer = (handle) => { timers[handle].cleared = true; };
  const events = [];
  startLoadWatchdog({ onRetry: () => events.push("retry"), onStall: () => events.push("stall"), setTimer, clearTimer });
  assert.equal(timers[0].ms, LOAD_RETRY_AFTER_MS);
  timers[0].fn();
  assert.deepEqual(events, ["retry"]);
  assert.equal(timers[1].ms, LOAD_GIVE_UP_AFTER_MS);
  timers[1].fn();
  assert.deepEqual(events, ["retry", "stall"]);
  assert.ok(LOAD_RETRY_AFTER_MS + LOAD_GIVE_UP_AFTER_MS <= 20000, "the message comes within 20 s");

  // Data arrived: nothing fires afterwards.
  const quiet = [];
  const timers2 = [];
  const stop = startLoadWatchdog({
    onRetry: () => quiet.push("retry"), onStall: () => quiet.push("stall"),
    setTimer: (fn) => { timers2.push(fn); return timers2.length - 1; }, clearTimer: () => {},
  });
  stop();
  timers2[0]();
  assert.deepEqual(quiet, []);

  for (const file of ["src/app/dashboard/page.tsx", "src/app/customer/dashboard/page.tsx", "src/app/staff/dashboard/page.tsx"]) {
    const page = read(file);
    assert.match(page, /useLoadWatchdog\(/, `${file} watches its loading state`);
    assert.match(page, /<DashboardLoading label=\{t\("(shell|state)\.loading"\)\} stalled=\{loadWatch\.stalled\} onTryAgain=\{loadWatch\.tryAgain\} \/>/, file);
  }
  assert.doesNotMatch(read("src/app/customer/dashboard/page.tsx"), /safetyTimer/, "no more 'Profile not found' after a slow request");
  const { commonMessages } = await import("../src/lib/i18n/messages/common.ts");
  assert.equal(commonMessages.en["load.slow.title"], "This is taking longer than usual");
  assert.ok(commonMessages.tr["load.slow.title"]);
});

// ---------------------------------------------------------------------------
// 2. A second bootstrap silently replaced an existing profile's name and phone
// ---------------------------------------------------------------------------

test("2: bootstrap of an existing profile keeps its name, phone, date of birth and country", async () => {
  const { withoutExistingIdentity } = await import("../src/lib/bootstrapIdentity.ts");
  const fromB = {
    id: "u", email: "a@x.test", role: "business",
    displayName: "Testb Fakeperson", nickname: "", firstName: "Testb", lastName: "Fakeperson",
    phoneNumber: "+447700900472", businessPhone: "+447700900472",
    dateOfBirth: "1990-01-01", birthdayDay: 1, birthdayMonth: 1, birthdayConfirmed: true,
    country: "GB", acceptedTerms: true,
  };
  const savedByA = {
    displayName: "Testc Fakeperson", firstName: "Testc", lastName: "Fakeperson",
    phoneNumber: "+447700900483", dateOfBirth: "1985-05-05", country: "TR",
  };
  const resumed = withoutExistingIdentity(fromB, savedByA);
  for (const field of ["displayName", "firstName", "lastName", "phoneNumber", "businessPhone", "dateOfBirth", "birthdayDay", "birthdayMonth", "birthdayConfirmed", "country"]) {
    assert.equal(field in resumed, false, `${field} is not written over the saved profile`);
  }
  // Non-identity fields still go through (role, terms...).
  assert.equal(resumed.role, "business");
  assert.equal(resumed.acceptedTerms, true);
  // A field the saved profile does not have yet is filled, not replaced.
  assert.equal(withoutExistingIdentity(fromB, { displayName: "Testc Fakeperson" }).phoneNumber, "+447700900472");
  // A new account (no profile) gets everything typed.
  assert.deepEqual(withoutExistingIdentity(fromB, null), fromB);
});

test("2: bootstrap applies it after every existing guard, in the same order, and says it resumed", () => {
  const route = read("src/app/api/account/bootstrap/route.ts");
  const at = (needle) => {
    const index = route.indexOf(needle);
    assert.ok(index > 0, needle);
    return index;
  };
  const order = [
    at("checkMinimumAge(dateOfBirth, minimumAge)"),
    at("await forgetRefusedApplicant(admin, user.uid, request, refused"),
    at('code: typedPhone ? "invalid_phone" : "phone_required"'),
    at('code: "country_required"'),
    at("await isBusinessPhoneTaken(admin, phoneNumber, user.uid)"),
    at('t("account.verifyEmailFirst")'),
    at("const bound = await bindFirstProfile(admin, user);"),
    at("const patch: Record<string, unknown> = withoutExistingIdentity({"),
    at('await admin.from("profiles").upsert(profileToRow(patch, baseExtra)'),
  ];
  assert.deepEqual([...order].sort((a, b) => a - b), order, "guard order unchanged");
  assert.match(route, /\}, existingRow \? existing : null\);/);
  assert.match(route, /resumed: !isNewAccount/);

  const wizard = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  assert.match(wizard, /if \(response\.ok\) return result\.resumed === true \? "resumed" : "ok";/);
  assert.match(wizard, /await hydrateSignedIn\(user\.id, resumed \? null : "business"\);/);
  assert.equal((wizard.match(/afterAccountCreated\(outcome === "resumed"\)/g) || []).length, 2);
});

// ---------------------------------------------------------------------------
// 3. Two 401s before every successful bootstrap; a "duplicate" before-code
// ---------------------------------------------------------------------------

/**
 * The real timing, simulated: the binding writes the floor (next whole
 * second); every token's iat is the whole second it is minted in; the server
 * refuses a token whose iat is below the floor. Returns the answers the
 * browser saw, with the client's pause rule plugged in.
 */
function simulate(bindAtMs, pauseFor, { sessionFloorSeconds, refreshWaitMs }) {
  let now = bindAtMs;
  const floor = sessionFloorSeconds(bindAtMs);
  const answers = [{ status: 401, retryAfterMs: refreshWaitMs(floor, now) }]; // the binding itself
  for (let attempt = 0; attempt < 4; attempt++) {
    now += pauseFor(answers[answers.length - 1], attempt);
    now += 40; // refresh + request
    const iat = Math.floor(now / 1000);
    if (iat >= floor) {
      answers.push({ status: 200 });
      break;
    }
    answers.push({ status: 401, retryAfterMs: refreshWaitMs(floor, now) });
  }
  return answers;
}

test("3: one refusal then success - the browser waits as long as the server says", async () => {
  const verifyLater = await import("../src/lib/verifyLater.ts");
  const { refreshWaitMs, MAX_REFRESH_WAIT_MS, sessionFloorSeconds } = verifyLater;
  const oldPause = (_answer, attempt) => (attempt === 0 ? 300 : 900);
  // Mirrors refreshPauseMs in verifyLaterClient.ts (pinned below).
  const newPause = (answer, attempt) => (typeof answer.retryAfterMs === "number" ? Math.min(MAX_REFRESH_WAIT_MS, Math.max(0, answer.retryAfterMs)) : oldPause(answer, attempt));
  let oldTwoRefusals = 0;
  for (let offset = 0; offset < 1000; offset += 50) {
    const bindAt = 1_795_931_000_000 + offset;
    const before = simulate(bindAt, oldPause, verifyLater);
    if (before.filter((a) => a.status === 401).length >= 2) oldTwoRefusals++;
    const after = simulate(bindAt, newPause, verifyLater);
    assert.deepEqual(after.map((a) => a.status), [401, 200], `bind at +${offset} ms`);
  }
  assert.ok(oldTwoRefusals > 10, "the old fixed pauses gave a second refusal most of the time");
  // The floor is not touched: a token below it is still refused, and the wait is bounded.
  assert.equal(sessionFloorSeconds(1_795_931_000_999), 1_795_931_001);
  assert.ok(refreshWaitMs(sessionFloorSeconds(1_795_931_000_000), 1_795_931_000_000) <= MAX_REFRESH_WAIT_MS);
  assert.equal(MAX_REFRESH_WAIT_MS, 1200);
  assert.equal(refreshWaitMs(null, 5), 0);

  const client = read("src/lib/verifyLaterClient.ts");
  assert.match(client, /await sleep\(refreshPauseMs\(body\?\.retryAfterMs, attempt\)\);/);
  assert.match(client, /return Math\.min\(MAX_REFRESH_WAIT_MS, Math\.max\(0, retryAfterMs\)\);/);
  // The server says it on all three routes.
  const server = read("src/lib/verifyLaterServer.ts");
  assert.match(server, /return bound\.kept \? \{ outcome: "refresh", retryAfterMs: refreshWaitMs\(bound\.floorSeconds, Date\.now\(\)\) \}/);
  const serverAuth = read("src/lib/serverAuth.ts");
  assert.match(serverAuth, /"refresh", refreshWaitMs\(floorSeconds, Date\.now\(\)\)\);/);
  assert.match(serverAuth, /"refresh", refreshWaitMs\(bound\.floorSeconds, Date\.now\(\)\)\);/);
  for (const route of ["src/app/api/account/bootstrap/route.ts", "src/app/api/account/accept-staff-invite/route.ts"]) {
    const text = read(route);
    assert.match(text, /\.\.\.\(typeof bound\.retryAfterMs === "number" \? \{ retryAfterMs: bound\.retryAfterMs \} : \{\}\)/, route);
    assert.match(text, /\.\.\.\(typeof retryAfterMs === "number" \? \{ retryAfterMs \} : \{\}\)/, route);
  }
  assert.match(read("src/app/api/account/verification/route.ts"), /retryAfterMs: error\.retryAfterMs/);
});

test("3: the before-code call is read to the end, so no aborted twin is logged", () => {
  const auth = read("src/lib/supabaseAuth.ts");
  const helper = auth.slice(auth.indexOf("async function clearPasswordBeforeCode"), auth.indexOf("export const requestLoginCode"));
  assert.doesNotMatch(helper, /AbortSignal\.timeout/, "an unread body was aborted 3 s later and logged as FAILED");
  assert.match(helper, /await response\.text\(\);/);
  assert.match(helper, /finally \{\s*clearTimeout\(timer\);/);
  assert.equal((helper.match(/fetch\(/g) || []).length, 1, "one request");
});

// ---------------------------------------------------------------------------
// 4. The install prompt covered the confirm-email banner (and the header)
// ---------------------------------------------------------------------------

test("4: install prompt is in the page on phones and stays away while her email needs her", async () => {
  const prompt = read("src/components/InstallPrompt.tsx");
  const card = prompt.slice(prompt.indexOf("<div data-on-dark data-install-prompt"));
  const classes = card.match(/className="([^"]+)"/)[1].split(/\s+/);
  // Not fixed below sm (no top-* either): it cannot overlap anything on a phone.
  assert.ok(!classes.includes("fixed"), "not fixed on phones");
  assert.ok(classes.includes("sm:fixed"), "the small corner card from sm up");
  assert.ok(!classes.some((c) => /^top-/.test(c)), "never pinned to the top");
  // Hidden while unconfirmed / "Is this you?" pending.
  assert.match(prompt, /\[data-verify-banner="pending"\], \[data-keep-confirm\]/);
  assert.match(prompt, /document\.documentElement\.hasAttribute\(VERIFY_ATTENTION_ATTR\)/);
  assert.match(prompt, /attributeFilter: \[VERIFY_ATTENTION_ATTR\]/);
  const banner = read("src/components/verify/UnverifiedEmailBanner.tsx");
  assert.match(banner, /if \(!status\.verified \|\| status\.confirmKeep\) root\.setAttribute\(VERIFY_ATTENTION_ATTR, status\.verified \? "keep" : "unconfirmed"\);\s*else root\.removeAttribute\(VERIFY_ATTENTION_ATTR\);/);
  const { VERIFY_ATTENTION_ATTR } = await import("../src/lib/verifyLater.ts");
  assert.equal(VERIFY_ATTENTION_ATTR, "data-verify-attention");
  // Rendered in the flow above the footer.
  const layout = read("src/app/layout.tsx");
  assert.ok(layout.indexOf("<InstallPrompt />") < layout.indexOf("<Footer />"));
});

// ---------------------------------------------------------------------------
// 5. A held job said "Open", "Saved - confirm..." and "Posted - confirm..."
// ---------------------------------------------------------------------------

test("5: a held job has one state and one message, and updates the moment she confirms", async () => {
  const jobs = read("src/components/jobs/CustomerJobs.tsx");
  // The badge is the held state, not "Open".
  assert.match(jobs, /if \(job\.held && job\.status === "open"\) \{\s*return <StatusBadge status="held" label=\{tv\(attention === "keep" \? "jobs\.waiting\.keepBadge" : "jobs\.waiting\.badge"\)\} \/>;/);
  assert.equal((jobs.match(/<JobStatus job=\{job\} \/>/g) || []).length, 2, "list and detail both use it");
  // One sentence; the old three messages are gone from the page.
  for (const gone of ["jobs.held.badge", "jobs.savedHeld", "jobs.held.body"]) {
    assert.doesNotMatch(jobs, new RegExp(gone.replace(/\./g, "\\.")), `${gone} no longer shown`);
  }
  assert.match(jobs, /tv\(keep \? "jobs\.waiting\.keepBody" : "jobs\.waiting\.body"\)/);
  // "Enter code" beside it on the job page.
  assert.match(jobs, /\{onEnterCode && !keep && \(/);
  assert.match(jobs, /onEnterCode=\{\(\) => void emailGate\.ensureVerified\(\)\}/);
  // My jobs reloads on confirmation / "Yes, these are mine" (the job page already did).
  const list = jobs.slice(jobs.indexOf("export function CustomerJobsList"), jobs.indexOf("// Job detail"));
  assert.match(list, /window\.addEventListener\(EMAIL_VERIFIED_EVENT, onVerified\)/);
  assert.match(read("src/components/verify/UnverifiedEmailBanner.tsx"), /window\.dispatchEvent\(new CustomEvent\(EMAIL_VERIFIED_EVENT, \{ detail: next \}\)\)/);

  const { verifyMessages } = await import("../src/lib/i18n/messages/verify.ts");
  assert.equal(verifyMessages.en["jobs.waiting.badge"], "Waiting for email confirmation");
  assert.equal(verifyMessages.en["jobs.waiting.body"], "It will be sent to professionals as soon as you confirm your email.");
  assert.equal(verifyMessages.tr["jobs.waiting.badge"], "E-posta onayı bekleniyor");
  assert.match(read("src/components/jobs/JobPieces.tsx"), /held: "bg-amber-50 text-amber-900 border-amber-300"/);
});

// ---------------------------------------------------------------------------
// 6. "Is this you?" read as an accusation - reworded, NOT removed or weakened
// ---------------------------------------------------------------------------

test("6: 'Check your details' is calm, still a real question, and the step itself is unchanged", async () => {
  const { verifyMessages } = await import("../src/lib/i18n/messages/verify.ts");
  const en = verifyMessages.en;
  const tr = verifyMessages.tr;
  assert.equal(en["keep.title"], "Check your details");
  assert.equal(en["keep.yes"], "Yes, these are mine");
  assert.equal(en["keep.no"], "No, start fresh");
  assert.match(en["keep.body"], /\{details\}.*\?$/, "lists the details and asks");
  assert.equal(tr["keep.title"], "Bilgilerinizi kontrol edin");
  assert.equal(tr["keep.yes"], "Evet, bunlar benim");
  assert.match(tr["keep.body"], /\{details\}.*\?$/);
  for (const text of [en["keep.title"], en["keep.body"], tr["keep.title"], tr["keep.body"]]) {
    assert.doesNotMatch(text, /Is this you|siz misiniz/i);
  }
  const card = read("src/components/verify/KeepDetailsConfirm.tsx");
  // The why-line is shown to everyone; both answers still go to the server.
  assert.match(card, /<p className="mt-1 text-xs text-gray-600">\{t\("keep\.note"\)\}<\/p>/);
  assert.match(card, /answerKeptDetails\(keep\)/);
  assert.match(card, /onClick=\{\(\) => void answer\(true\)\}/);
  assert.match(card, /onClick=\{\(\) => void answer\(false\)\}/);
  // The control itself: still shown whenever the server says the question is open.
  assert.match(read("src/components/verify/UnverifiedEmailBanner.tsx"), /if \(status\?\.verified && status\.confirmKeep\) \{/);
});

// ---------------------------------------------------------------------------
// 7a. English "Step 1 of 5 · Your account" on the Turkish business form
// ---------------------------------------------------------------------------

test("7a: the wizard's screen-reader step line is made at render time, in the current language", () => {
  const wizard = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  assert.doesNotMatch(wizard, /setAnnounce\(t\(/, "no translated text frozen in state by the mount-time closure");
  assert.match(wizard, /setAnnounceStep\(next\);/);
  assert.match(wizard, /<p aria-live="polite" className="sr-only">\{announceStep \? t\("wiz\.stepOf"/);
});

// ---------------------------------------------------------------------------
// 7b. Sign-out was an icon only on phones
// ---------------------------------------------------------------------------

test("7b: phone sign-out keeps its accessible name, has a tooltip and a label where there is room", () => {
  // r43: business and customer phones sign out from the end of the "More"
  // sheet (a labelled button, next to the language switch), not the header.
  for (const file of ["src/app/dashboard/page.tsx", "src/app/customer/dashboard/page.tsx"]) {
    const page = read(file);
    const footer = page.slice(page.indexOf("footer={"), page.indexOf("groups=", page.indexOf("footer={")));
    assert.match(footer, /<LanguageSwitcher /, file);
    assert.match(footer, /onClick=\{handleLogout\}[^>]*>\s*<LogOut size=\{16\} aria-hidden="true" \/> \{t\("nav\.signOut"\)\}/, file);
  }
  for (const [file, labelClass] of [
    ["src/app/staff/dashboard/page.tsx", "text-xs font-semibold"],
  ]) {
    const page = read(file);
    const button = page.slice(page.indexOf('aria-label={t("nav.signOut")}'), page.indexOf("</button>", page.indexOf('aria-label={t("nav.signOut")}')));
    assert.match(button, /title=\{t\("nav\.signOut"\)\}/, file);
    assert.match(button, /<LogOut size=\{18\} aria-hidden="true" \/>/, file);
    assert.ok(button.includes(`<span className="${labelClass}">{t("nav.signOut")}</span>`), file);
  }
});

// ---------------------------------------------------------------------------
// 7c. Invitation email failed: say what to do, with the link to copy right there
// ---------------------------------------------------------------------------

test("7c: a failed invitation email always comes with the do-this line and a Copy link control", async () => {
  const staff = read("src/components/StaffManager.tsx");
  const fallback = staff.slice(staff.indexOf("function InviteLinkFallback"), staff.indexOf("export default"));
  assert.match(fallback, /t\("staff\.invite\.emailFailedTitle"\)/);
  assert.match(fallback, /t\("staff\.invite\.emailFailedBody", \{ email \}\)/);
  assert.match(fallback, /navigator\.clipboard\.writeText\(link\)/);
  assert.match(fallback, /copied \? t\("action\.copied"\) : t\("action\.copy"\)/);
  // Both places: right after inviting, and after "Resend invitation".
  assert.match(staff, /<InviteLinkFallback email=\{String\(newStaff\.email \|\| ""\)\} link=\{generatedInvite\.link\} t=\{t\} \/>/);
  assert.match(staff, /setResendFallback\(\{ email: String\(member\?\.email \|\| ""\), link: result\.inviteLink \}\);/);
  const { peopleMessages } = await import("../src/lib/i18n/messages/people.ts");
  assert.match(peopleMessages.en["staff.invite.emailFailedBody"], /Copy the invitation link below and send it to \{email\} yourself/);
  assert.ok(peopleMessages.tr["staff.invite.emailFailedBody"].includes("{email}"));
});
