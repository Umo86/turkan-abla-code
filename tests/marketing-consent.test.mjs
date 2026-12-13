import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  WORDING_VERSION,
  acceptedWordingVersion,
  applyMarketingConsentUpdate,
  hasEmailMarketingConsent,
  migrateLegacyOptIn,
  readMarketingConsent,
  withdrawEmailConsent,
} from "../src/lib/marketingConsent.ts";

// ---------------------------------------------------------------------------
// Marketing consent under UK GDPR / PECR. These pins encode LEGAL rules, not
// style preferences - each one maps to a requirement the ICO enforces:
//   - consent is a positive action (no pre-ticked boxes - Planet49)
//   - absence of a record is NOT consent
//   - a legacy pre-ticked value must never be laundered into fresh consent
//   - withdrawal is recorded, dated, and as easy as consenting was
// ---------------------------------------------------------------------------

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

test("the wording version is a date and the capture surfaces reference it", () => {
  assert.match(WORDING_VERSION, /^\d{4}-\d{2}-\d{2}$/);
  // The customer registration screen no longer asks about marketing at all
  // (verify later: one short screen); onboarding step 1 does.
  for (const file of [
    "../src/app/customer/onboarding/page.tsx",
    // Business marketing consent left the sign-up form: it is an optional
    // item in the dashboard checklist (SetupMarketing, sign-up v2 step 3).
    "../src/components/business-onboarding/SetupForms.tsx",
  ]) {
    assert.match(read(file), /WORDING_VERSION/, `${file} must record which consent sentence it showed`);
  }
  assert.doesNotMatch(read("../src/app/customer/page.tsx"), /marketing\.(emailOptIn|smsOptIn)/, "no marketing boxes on the short registration screen");
  assert.equal(acceptedWordingVersion("2026-01-01"), "2026-01-01", "a well-formed client version is recorded as shown");
  assert.equal(acceptedWordingVersion("<script>"), WORDING_VERSION, "garbage falls back to the server version");
  assert.equal(acceptedWordingVersion(undefined), WORDING_VERSION);
});

test("no marketing checkbox starts ticked - the ICO pre-ticked rule, pinned in source", () => {
  const onboarding = read("../src/app/customer/onboarding/page.tsx");
  assert.ok(
    !/setMarketingOptIn\] = useState\(true\)/.test(onboarding),
    "the old pre-ticked marketing state must not come back"
  );
  for (const file of [
    "../src/app/customer/onboarding/page.tsx",
    "../src/app/customer/page.tsx",
    "../src/components/business-onboarding/BusinessStartWizard.tsx",
  ]) {
    const source = read(file);
    for (const match of source.matchAll(/set(MarketingEmailOptIn|MarketingSmsOptIn)\] = useState\(([^)]*)\)/g)) {
      assert.equal(match[2], "false", `${file}: marketing consent must start unticked (found useState(${match[2]}))`);
    }
    assert.ok(!/marketing[^"]*"[^"]*defaultChecked/.test(source), `${file}: no defaultChecked on consent boxes`);
  }
});

test("consent is never a condition of signing up", () => {
  // The submit gates must not mention the marketing states. Pinned on the
  // exact disabled conditions so a future edit that bundles consent fails.
  // Verify later: the register button is never disabled (problems are shown
  // on their field), and the form has no marketing state at all.
  const customer = read("../src/app/customer/page.tsx");
  const register = customer.slice(customer.indexOf('data-screen="register"'));
  const submit = register.match(/<button type="submit"[^>]*>/)?.[0] ?? "";
  assert.ok(submit.length > 0, "expected the signup submit button to exist");
  assert.ok(!/(?<![-\w])disabled=/.test(submit), "the signup button stays pressable");
  assert.ok(!/marketing/i.test(customer), "signup must be submittable without marketing consent");
});

test("a legacy pre-ticked value is quarantined, never laundered into consent", () => {
  const optedIn = migrateLegacyOptIn({ marketingOptIn: true });
  assert.equal(optedIn.source, "legacy_soft_optin");
  assert.equal(optedIn.email, true);
  assert.equal(optedIn.sms, false, "the old box never mentioned text messages");
  assert.equal(optedIn.consentedAt, undefined, "a pre-ticked box cannot mint a consent timestamp");

  const optedOut = migrateLegacyOptIn({ marketingOptIn: false });
  assert.equal(optedOut.email, false);
  assert.equal(optedOut.consentedAt, undefined);

  assert.equal(migrateLegacyOptIn({}), null, "absence of the key is absence of a record");
  assert.equal(migrateLegacyOptIn(undefined), null);
});

test("granting stamps the record; withdrawing keeps the history and dates the withdrawal", () => {
  const t1 = "2026-08-07T10:00:00.000Z";
  const t2 = "2026-08-07T11:00:00.000Z";

  const granted = applyMarketingConsentUpdate(null, { email: true, sms: false }, "settings", t1);
  assert.equal(granted.consentedAt, t1);
  assert.equal(granted.wordingVersion, WORDING_VERSION);
  assert.equal(granted.withdrawnAt, undefined);

  const withdrawn = applyMarketingConsentUpdate(granted, { email: false, sms: false }, "settings", t2);
  assert.equal(withdrawn.email, false);
  assert.equal(withdrawn.consentedAt, t1, "the original consent date is evidence and must survive withdrawal");
  assert.equal(withdrawn.withdrawnAt, t2);

  const reGranted = applyMarketingConsentUpdate(withdrawn, { email: true, sms: true }, "settings", t2);
  assert.equal(reGranted.consentedAt, t2, "re-consenting is a fresh positive action");
  assert.equal(reGranted.withdrawnAt, undefined, "re-consent clears the withdrawal");
});

test("email:true and withdrawnAt can never co-exist", () => {
  // The audience predicate depends on this invariant.
  const t = "2026-08-07T10:00:00.000Z";
  const states = [
    applyMarketingConsentUpdate(null, { email: true, sms: false }, "signup", t),
    applyMarketingConsentUpdate(null, { email: false, sms: false }, "settings", t),
    withdrawEmailConsent({ email: true, sms: false, wordingVersion: "x", source: "settings", consentedAt: t }, t),
    withdrawEmailConsent(null, t),
  ];
  for (const state of states) {
    assert.ok(!(state.email === true && state.withdrawnAt), `invariant broken: ${JSON.stringify(state)}`);
  }
});

test("the unsubscribe link records a dated withdrawal and preserves what it can", () => {
  const t = "2026-08-07T10:00:00.000Z";
  const fromNothing = withdrawEmailConsent(null, t);
  assert.equal(fromNothing.email, false);
  assert.equal(fromNothing.source, "legacy_soft_optin", "an unsubscribe with no record means the send was legacy");
  assert.equal(fromNothing.withdrawnAt, t);

  const smsKept = withdrawEmailConsent(
    { email: true, sms: true, wordingVersion: WORDING_VERSION, source: "settings", consentedAt: t },
    t
  );
  assert.equal(smsKept.sms, true, "the email link withdraws email only");
  assert.equal(smsKept.withdrawnAt, undefined, "a channel is still live, so this is not a full withdrawal");
});

test("the audience predicate: explicit opt-in only, legacy excluded by default", () => {
  const consented = {
    marketing: { email: true, sms: false, consentedAt: "2026-08-07T10:00:00.000Z", wordingVersion: WORDING_VERSION, source: "settings" },
  };
  assert.equal(hasEmailMarketingConsent(consented), true);

  assert.equal(hasEmailMarketingConsent({}), false, "no record means OUT - the old filter had this backwards");
  assert.equal(hasEmailMarketingConsent(undefined), false);
  assert.equal(hasEmailMarketingConsent({ marketingOptIn: true }), false, "legacy pre-ticked is out by default");
  assert.equal(
    hasEmailMarketingConsent({ marketingOptIn: true }, { includeLegacy: true }),
    true,
    "legacy is reachable only by explicit owner decision"
  );
  assert.equal(hasEmailMarketingConsent({ marketingOptIn: false }), false);
  assert.equal(hasEmailMarketingConsent({ marketingOptIn: false }, { includeLegacy: true }), false);

  const withdrawn = {
    marketing: { email: false, sms: false, withdrawnAt: "2026-08-07T11:00:00.000Z", wordingVersion: WORDING_VERSION, source: "settings" },
  };
  assert.equal(hasEmailMarketingConsent(withdrawn), false);
  assert.equal(hasEmailMarketingConsent(withdrawn, { includeLegacy: true }), false, "withdrawal beats everything");
});

test("readMarketingConsent prefers the real record over the legacy boolean", () => {
  const both = {
    marketingOptIn: true,
    marketing: { email: false, sms: false, withdrawnAt: "2026-08-07T11:00:00.000Z", wordingVersion: WORDING_VERSION, source: "settings" },
  };
  assert.equal(readMarketingConsent(both).email, false, "a dated withdrawal outranks a stale legacy true");
});

test("the audience code path uses the shared predicate - source pins", () => {
  const audience = read("../src/lib/marketingEmail.ts");
  // Strip comments first: the doc comment legitimately QUOTES the old filter
  // to explain why it was wrong; only executable code must never contain it.
  const code = audience.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/marketingOptIn !== false/.test(code), "the absence-counts-as-opted-in filter must never return");
  assert.match(audience, /hasEmailMarketingConsent\(extra, \{ includeLegacy \}\)/, "one predicate, shared");
  assert.match(audience, /options\?\.includeLegacy === true/, "legacy inclusion must be an explicit opt-in");

  const campaigns = read("../src/app/api/admin/campaigns/route.ts");
  const campaignsCode = campaigns.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(campaignsCode, /campaignAudience\(\)/, "the admin sender uses the default (legacy excluded)");
  // The OWNER NOTE comment names includeLegacy as a lawful option - that is
  // documentation. Only executable code passing it is a violation.
  assert.ok(!/includeLegacy: true/.test(campaignsCode), "re-admitting legacy contacts is the owner's call, not code's");
});

test("the settings route exists, requires a user, and stamps server time", () => {
  const route = read("../src/app/api/account/marketing-consent/route.ts");
  assert.match(route, /requireServerUser/);
  assert.match(route, /applyMarketingConsentUpdate/);
  assert.match(route, /new Date\(\)\.toISOString\(\)/, "consent timestamps come from the server clock, never the browser");
});

test("the unsubscribe route stamps the withdrawal in the new shape", () => {
  const route = read("../src/app/api/email/unsubscribe/route.ts");
  assert.match(route, /withdrawEmailConsent\(readMarketingConsent\(extra\)/);
  assert.match(route, /marketingOptIn: false/, "the legacy boolean stays in sync for old readers");
});

test("onboarding prefills consent from the profile - an unticked default is a silent withdrawal", () => {
  // Found live on production: the signup form records consent, then the
  // onboarding page rendered its own boxes UNTICKED and sent email/sms false
  // on save - which the server rightly treats as a withdrawal. Consent given
  // minutes earlier was silently erased and the contact unlinked from Brevo.
  // The page must seed its checkbox state from the record it is about to
  // overwrite.
  const onboarding = read("../src/app/customer/onboarding/page.tsx");
  assert.match(onboarding, /profileExtra\.marketing/, "the saved record must be read");
  assert.match(onboarding, /setMarketingEmailOptIn\(savedMarketing\.email === true\)/, "email box mirrors the record");
  assert.match(onboarding, /setMarketingSmsOptIn\(savedMarketing\.sms === true\)/, "sms box mirrors the record");
});

test("onboarding sends marketing only after she clicks a box - no re-stamping on other steps", () => {
  // Every step save used to re-send the prefilled choice, so the server
  // re-stamped consentedAt and source "onboarding" on steps 1-3, where the
  // boxes were not even on screen. Untouched = key omitted = record unchanged.
  const onboarding = read("../src/app/customer/onboarding/page.tsx");
  assert.match(onboarding, /\.\.\.\(marketingTouched \? \{ marketing:/, "marketing is sent only when touched");
  assert.ok(!/^\s*marketing: \{ email: marketingEmailOptIn/m.test(onboarding), "no unconditional marketing key");
  assert.match(onboarding, /setMarketingEmailOptIn\(e\.target\.checked\); setMarketingTouched\(true\)/);
  assert.match(onboarding, /setMarketingSmsOptIn\(e\.target\.checked\); setMarketingTouched\(true\)/);
  assert.match(onboarding, /savedMarketing\.source !== "legacy_soft_optin"/, "a quarantined legacy value never pre-ticks a box");
});
