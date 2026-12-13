import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { buildBrevoAction, brevoSmsValue, brevoListIdFor, isBrevoConfigured, syncMarketingConsentToBrevo } from "../src/lib/brevo.ts";
import { WORDING_VERSION } from "../src/lib/marketingConsent.ts";

// ---------------------------------------------------------------------------
// Brevo mirrors the consent record - it never invents audience. These pins
// keep the mirror honest:
//   - the role decides the list, and the two roles never share one
//   - the SMS number travels ONLY with SMS consent (PECR)
//   - withdrawal and legacy records produce an unlink / never an upsert
//   - a Brevo failure can never fail the caller (fire-and-forget pins)
// ---------------------------------------------------------------------------

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const consented = (overrides = {}) => ({
  email: true,
  sms: false,
  consentedAt: "2026-08-07T10:00:00.000Z",
  wordingVersion: WORDING_VERSION,
  source: "settings",
  ...overrides,
});

test("env plumbing: unconfigured means skip, and each role maps to its own list", () => {
  delete process.env.BREVO_API_KEY;
  assert.equal(isBrevoConfigured(), false);

  process.env.BREVO_API_KEY = "test-key";
  process.env.BREVO_LIST_ID_CUSTOMERS = "11";
  process.env.BREVO_LIST_ID_BUSINESSES = "22";
  assert.equal(isBrevoConfigured(), true);
  assert.equal(brevoListIdFor("customer"), 11);
  assert.equal(brevoListIdFor("business"), 22);
  assert.notEqual(brevoListIdFor("customer"), brevoListIdFor("business"), "the lists must be separate");
});

test("a consented customer upserts into the CUSTOMER list only", () => {
  process.env.BREVO_LIST_ID_CUSTOMERS = "11";
  process.env.BREVO_LIST_ID_BUSINESSES = "22";
  const action = buildBrevoAction({
    email: "Person@Example.com",
    displayName: "Ayşe",
    phone: "+447700900123",
    role: "customer",
    consent: consented(),
  });
  assert.equal(action.kind, "upsert");
  assert.equal(action.body.email, "person@example.com", "emails are normalised");
  assert.deepEqual(action.body.listIds, [11]);
  assert.equal(action.body.updateEnabled, true, "repeat consent must update, not 400 on duplicate");
});

test("a consented business upserts into the BUSINESS list only", () => {
  const action = buildBrevoAction({
    email: "salon@example.com",
    role: "business",
    consent: consented(),
  });
  assert.equal(action.kind, "upsert");
  assert.deepEqual(action.body.listIds, [22]);
});

test("the SMS number travels ONLY with SMS consent", () => {
  const withSms = buildBrevoAction({
    email: "a@example.com",
    phone: "+447700900123",
    role: "customer",
    consent: consented({ sms: true }),
  });
  assert.equal(withSms.body.attributes.SMS, "+447700900123");

  const withoutSms = buildBrevoAction({
    email: "a@example.com",
    phone: "+447700900123",
    role: "customer",
    consent: consented({ sms: false }),
  });
  assert.equal(
    withoutSms.body.attributes.SMS,
    undefined,
    "email-only consent must not carry the phone number into the marketing tool"
  );
});

test("phone numbers that are not clean E.164 are dropped, not sent", () => {
  assert.equal(brevoSmsValue("+447700900123"), "+447700900123");
  assert.equal(brevoSmsValue("07700 900123"), null, "national format would 400 the whole contact write");
  assert.equal(brevoSmsValue("not a phone"), null);
  assert.equal(brevoSmsValue(""), null);
  assert.equal(brevoSmsValue(undefined), null);
});

test("withdrawal, refusal, legacy and no-record all mean UNLINK or skip - never an upsert", () => {
  const cases = [
    { label: "withdrawn", consent: { email: false, sms: false, withdrawnAt: "2026-08-07T11:00:00.000Z", wordingVersion: WORDING_VERSION, source: "settings" } },
    { label: "refused", consent: { email: false, sms: false, wordingVersion: WORDING_VERSION, source: "settings" } },
    { label: "legacy pre-ticked", consent: { email: true, sms: false, wordingVersion: "legacy", source: "legacy_soft_optin" } },
    { label: "no record", consent: null },
  ];
  for (const { label, consent } of cases) {
    const action = buildBrevoAction({ email: "a@example.com", role: "customer", consent });
    assert.equal(action.kind, "unlink", `${label}: must never land in a marketing list`);
  }
});

test("sms-only consent still leaves the email lists", () => {
  // The lists are email-marketing lists. Someone who consented to texts but
  // not emails must not be in them - conservative by design.
  const action = buildBrevoAction({
    email: "a@example.com",
    phone: "+447700900123",
    role: "customer",
    consent: consented({ email: false, sms: true }),
  });
  assert.equal(action.kind, "unlink");
});

test("garbage email skips instead of calling the API", () => {
  const action = buildBrevoAction({ email: "not-an-email", role: "customer", consent: consented() });
  assert.equal(action.kind, "skip");
});

test("a Brevo-rejected SMS number never costs the person their email-list place", async (t) => {
  // Found live on production: Brevo validates the SMS attribute as a real
  // mobile number and 400s the ENTIRE contact write when it dislikes the
  // value ("Invalid phone number"). First observed with the Ofcom fictional
  // test range, but a real user's typo that still passes our E.164 shape
  // check hits the same wall. Email consent must survive: retry without SMS.
  process.env.BREVO_API_KEY = "test-key";
  process.env.BREVO_LIST_ID_CUSTOMERS = "11";
  process.env.BREVO_LIST_ID_BUSINESSES = "22";

  const calls = [];
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body });
    if (body.attributes?.SMS) {
      return new Response('{"code":"invalid_parameter","message":"Invalid phone number"}', { status: 400 });
    }
    return new Response("", { status: 201 });
  };

  await syncMarketingConsentToBrevo({
    email: "a@example.com",
    displayName: "A",
    phone: "+447700900123",
    role: "customer",
    consent: consented({ sms: true }),
  });

  assert.equal(calls.length, 2, "one rejected attempt, one retry");
  assert.equal(calls[0].body.attributes.SMS, "+447700900123", "the first attempt carries the number");
  assert.equal(calls[1].body.attributes.SMS, undefined, "the retry drops ONLY the number");
  assert.equal(calls[1].body.email, "a@example.com", "the retry still upserts the same contact");
  assert.deepEqual(calls[1].body.listIds, [11], "the retry keeps the list");
});

test("a happy-path upsert makes exactly one request", async (t) => {
  process.env.BREVO_API_KEY = "test-key";
  process.env.BREVO_LIST_ID_CUSTOMERS = "11";
  process.env.BREVO_LIST_ID_BUSINESSES = "22";
  const calls = [];
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    void init;
    return new Response("", { status: 201 });
  };
  await syncMarketingConsentToBrevo({ email: "a@example.com", role: "customer", consent: consented() });
  assert.equal(calls.length, 1);
});

// ---------------------------------------------------------------------------
// Source pins: every consent write point mirrors to Brevo, fire-and-forget.
// ---------------------------------------------------------------------------

test("every consent write point AWAITS the Brevo sync - fire-and-forget dies on serverless", () => {
  // The original design used `void sync(...)` so a Brevo outage could never
  // slow the response. On Vercel that meant the sync never ran AT ALL: the
  // function freezes the moment the response is sent, killing any promise
  // started after it. Contacts silently never arrived. The never-fails
  // guarantee lives INSIDE syncMarketingConsentToBrevo (it catches everything),
  // so awaiting is safe - and on serverless it is the only way the call happens.
  for (const file of [
    "../src/app/api/account/bootstrap/route.ts",
    "../src/app/api/account/onboarding/route.ts",
    "../src/app/api/account/marketing-consent/route.ts",
    "../src/app/api/email/unsubscribe/route.ts",
  ]) {
    const source = read(file);
    assert.match(source, /await syncMarketingConsentToBrevo/, `${file}: the sync must be awaited or serverless kills it mid-flight`);
    assert.ok(!/void syncMarketingConsentToBrevo/.test(source), `${file}: the void form must never return`);
  }
});

test("the sync itself can never throw into a caller", () => {
  const source = read("../src/lib/brevo.ts");
  assert.match(source, /catch \(error\)/, "the sender wraps everything");
  assert.ok(!/api-key[^\n]*console/.test(source), "the API key must never be logged");
});

test("the backfill is admin-only and consent-strict", () => {
  const source = read("../src/app/api/admin/brevo-sync/route.ts");
  // The doc comment explains WHY there is no includeLegacy switch - only
  // executable code containing one would be a violation.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(code, /requireAdmin/);
  assert.match(code, /hasEmailMarketingConsent\(extra\)/, "backfill syncs only valid opt-in consent");
  assert.ok(!/includeLegacy/.test(code), "legacy contacts never reach Brevo via a button");
});

test("the privacy policy names Brevo as a processor in both languages", () => {
  const dict = read("../src/lib/i18n/messages/marketing.ts");
  const brevoMentions = dict.split("Brevo").length - 1;
  assert.ok(brevoMentions >= 2, `expected Brevo in the en AND tr sharing clauses (found ${brevoMentions})`);
});

test("the env names are documented where the owner will look", () => {
  const env = read("../.env.example");
  for (const name of ["BREVO_API_KEY", "BREVO_LIST_ID_CUSTOMERS", "BREVO_LIST_ID_BUSINESSES"]) {
    assert.match(env, new RegExp(`^${name}=`, "m"), `${name} must be in .env.example`);
  }
});

test("health reports Brevo state without ever echoing the key", () => {
  const health = read("../src/app/api/health/route.ts");
  assert.match(health, /brevo: isBrevoConfigured\(\)/, "health must expose configured-or-not");
  // The probe may READ the key (it has to, to test it) but the key may only
  // ever travel in the api-key request header - never into a response field.
  for (const line of health.split("\n")) {
    if (!line.includes("process.env.BREVO_API_KEY")) continue;
    assert.match(line, /"api-key"/, `the key may only appear as a request header, found: ${line.trim()}`);
  }
  assert.match(health, /keyValid = account\.ok/, "the probe reports a boolean verdict");
  assert.ok(!/result\.key\s*=/.test(health), "no field may carry the key itself");
});

test("the admin ops panel has the one-click backfill", () => {
  const panel = read("../src/app/gs/components/AuditTab.tsx");
  assert.match(panel, /\/api\/admin\/brevo-sync/, "the button must call the backfill route");
  assert.match(panel, /ops\.brevoResult/, "and show the counts, not raw JSON");
  const dict = read("../src/lib/i18n/messages/admin.ts");
  for (const key of ["ops.runBrevoSync", "ops.brevoResult"]) {
    const occurrences = dict.split(`"${key}"`).length - 1;
    assert.equal(occurrences, 2, `${key} must exist in en and tr (found ${occurrences})`);
  }
});
