import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  CONSENT_VERSION,
  CONSENT_STORAGE_KEY,
  CONSENT_COOKIE,
  CONSENT_COOKIE_MAX_AGE,
  createConsent,
  serializeConsent,
  parseConsent,
  isAnalyticsCookieName,
} from "../src/lib/cookieConsent.ts";

// ---------------------------------------------------------------------------
// The model - pure functions, exercised directly.
// ---------------------------------------------------------------------------

test("the consent version and store names are pinned", () => {
  // The version is the wording the visitor agreed to. Changing it re-asks
  // everyone, which must be a deliberate act, so it is pinned here.
  assert.equal(CONSENT_VERSION, "2026-08-08");
  // One name across localStorage and the cookie mirror. The cookie policy at
  // /cookies names ta_cookie_consent as a strictly necessary cookie - renaming
  // it silently makes the policy wrong.
  assert.equal(CONSENT_STORAGE_KEY, "ta_cookie_consent");
  assert.equal(CONSENT_COOKIE, "ta_cookie_consent");
  // Six months: the ICO expects consent to be refreshed periodically.
  assert.equal(CONSENT_COOKIE_MAX_AGE, 60 * 60 * 24 * 180);
});

test("a decision round-trips through serialize and parse", () => {
  for (const analytics of [true, false]) {
    const consent = createConsent(analytics, new Date("2026-08-08T10:00:00.000Z"));
    const parsed = parseConsent(serializeConsent(consent));
    assert.deepEqual(parsed, {
      analytics,
      decidedAt: "2026-08-08T10:00:00.000Z",
      version: CONSENT_VERSION,
    });
  }
});

test("createConsent records the moment of decision as ISO 8601", () => {
  const consent = createConsent(true);
  assert.ok(!Number.isNaN(Date.parse(consent.decidedAt)), "decidedAt must parse as a date");
  assert.equal(consent.version, CONSENT_VERSION);
});

test("parseConsent rejects anything that is not a valid current-version record", () => {
  // Garbage in - a "never decided" out, which re-raises the banner. A broken
  // record must never read as permission.
  assert.equal(parseConsent(null), null);
  assert.equal(parseConsent(undefined), null);
  assert.equal(parseConsent(""), null);
  assert.equal(parseConsent("not json"), null);
  assert.equal(parseConsent("[]"), null);
  assert.equal(parseConsent("42"), null);
  assert.equal(parseConsent(JSON.stringify({ decidedAt: new Date().toISOString(), version: CONSENT_VERSION })), null, "missing analytics");
  assert.equal(parseConsent(JSON.stringify({ analytics: "yes", decidedAt: new Date().toISOString(), version: CONSENT_VERSION })), null, "non-boolean analytics");
  assert.equal(parseConsent(JSON.stringify({ analytics: true, decidedAt: "nonsense", version: CONSENT_VERSION })), null, "unparseable decidedAt");
  assert.equal(
    parseConsent(JSON.stringify({ analytics: true, decidedAt: new Date().toISOString(), version: "2025-01-01" })),
    null,
    "a record for an older wording must not authorise the current one"
  );
});

test("the analytics-cookie matcher covers exactly the names the policy lists", () => {
  // Withdrawal deletes these (ICO: remove, do not merely stop using). The
  // matcher must cover every analytics cookie named on /cookies and must never
  // touch an essential one.
  for (const name of ["_ga", "_ga_ABC123", "_fbp", "_fbc"]) {
    assert.equal(isAnalyticsCookieName(name), true, `${name} must be treated as an analytics cookie`);
  }
  for (const name of ["ta_locale", "ta_cookie_consent", "sb-exampleprojectref-auth-token", "__stripe_mid", "__stripe_sid", "_gat_extra"]) {
    assert.equal(isAnalyticsCookieName(name), false, `${name} must never be deleted by a consent withdrawal`);
  }
});

test("withdrawing consent clears the analytics cookies before announcing the change", () => {
  const src = readFileSync(fileURLToPath(new URL("../src/lib/cookieConsent.ts", import.meta.url)), "utf8");
  const clear = src.indexOf("if (!analytics) clearAnalyticsCookies();");
  const dispatch = src.indexOf("dispatchEvent(new CustomEvent(CONSENT_CHANGED_EVENT");
  assert.ok(clear > -1, "writeConsent(false) must delete the analytics cookies");
  assert.ok(dispatch > -1 && clear < dispatch, "deletion must happen before the change event fires");
});

// ---------------------------------------------------------------------------
// Source pins - the compliance properties that a refactor could silently lose.
// ---------------------------------------------------------------------------

const read = (relative) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

test("AnalyticsScripts checks consent before any script injection", () => {
  const src = read("../src/components/AnalyticsScripts.tsx");

  // It must read the stored consent and react to the banner's event.
  assert.match(src, /readConsent\(\)\?\.analytics === true/);
  assert.match(src, /addEventListener\(CONSENT_CHANGED_EVENT, sync\)/);
  assert.match(src, /removeEventListener\(CONSENT_CHANGED_EVENT, sync\)/);

  // The gate itself, and its position: BOTH third-party loaders appear only
  // after the unconditional `return null` for the unconsented state. This is
  // what PECR reg. 6 "prior consent" means in this file.
  const gate = src.indexOf("if (!analyticsAllowed) return null;");
  assert.ok(gate > -1, "the consent gate must exist");
  const ga = src.indexOf("googletagmanager.com");
  const meta = src.indexOf("connect.facebook.net");
  assert.ok(ga > gate, "the GA4 loader must sit below the consent gate");
  assert.ok(meta > gate, "the Meta Pixel loader must sit below the consent gate");
  // No script markup of any kind above the gate.
  assert.ok(!src.slice(0, gate).includes("<Script"), "no <Script> may render before the consent gate");
});

test("trackEvent forwards nothing without a positive analytics consent", () => {
  const src = read("../src/lib/analytics.ts");
  const guard = src.indexOf("if (!isAnalyticsConsented()) return;");
  assert.ok(guard > -1, "trackEvent must be consent-gated");
  assert.ok(guard < src.indexOf("window.gtag("), "the consent guard must run before any gtag call");
  assert.ok(guard < src.indexOf("window.fbq("), "the consent guard must run before any fbq call");
});

test("the banner's Accept and Reject carry EXACTLY the same styling", () => {
  // ICO guidance: "Reject all" must be as prominent as "Accept all". The two
  // buttons share one class constant, so equal prominence is structural.
  const src = read("../src/components/CookieBanner.tsx");
  assert.match(src, /const CHOICE_BUTTON_CLASSES =/);
  assert.match(src, /<button type="button" className=\{CHOICE_BUTTON_CLASSES\} onClick=\{acceptAll\}>/);
  assert.match(src, /<button type="button" className=\{CHOICE_BUTTON_CLASSES\} onClick=\{rejectNonEssential\}>/);
  // Neither decision may pick up extra classes that break the equality.
  assert.doesNotMatch(src, /className=\{`\$\{CHOICE_BUTTON_CLASSES\}/);
});

test("the banner has no dismiss route other than the three choices", () => {
  const src = read("../src/components/CookieBanner.tsx");
  // Every setVisible(false) is inside decide() - accepting, rejecting or
  // saving. No close icon, no click-outside, no escape hatch that leaves the
  // visitor undecided-but-untracked-looking.
  const closes = src.match(/setVisible\(false\)/g) || [];
  assert.equal(closes.length, 1, "only decide() may hide the banner");
  assert.ok(src.includes("const decide = useCallback"));
});

test("the banner reopens on the manage-cookies event, seeded with the stored choice", () => {
  const src = read("../src/components/CookieBanner.tsx");
  assert.match(src, /addEventListener\(CONSENT_OPEN_EVENT, reopen\)/);
  assert.match(src, /setAnalyticsChecked\(readConsent\(\)\?\.analytics === true\)/);
});

test("the cookie policy names every cookie the audit found", () => {
  const src = read("../src/app/cookies/page.tsx");
  for (const name of [
    "_ga",
    "_ga_*",
    "_fbp",
    "_fbc",
    "ta_locale",
    "ta_cookie_consent",
    "ta_job_draft",
    "ta_reg_device",
    "ta_preview",
    // Neon Auth's session cookie (the site moved off Supabase).
    "__Secure-neon-auth.session_token",
    // Stripe.js (SaveCardForm) sets these for fraud prevention - found in the
    // adversarial audit; the policy must name third-party cookies too.
    "__stripe_mid",
    "__stripe_sid",
    "pwa-install-dismissed-at",
    "pwa-installed",
    "profileNudgeDismissedAt",
    "turkan-abla-static-v1",
    "turkan-abla-pages-v1",
  ]) {
    assert.ok(src.includes(name), `cookie policy must name ${name}`);
  }
  assert.ok(!src.includes("sb-exampleprojectref-auth-token"), "cookie policy must not list the old Supabase session cookie");
});

test("the footer links the cookie policy and offers a consent-withdrawal control", () => {
  const src = read("../src/components/Footer.tsx");
  assert.match(src, /href="\/cookies"/);
  assert.match(src, /onClick=\{openCookieSettings\}/);
});
