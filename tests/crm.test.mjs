import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// The CRM's money and consent rules live in dependency-free modules
// (src/lib/crm/*.ts) precisely so they can be pinned here directly.
const core = await import("../src/lib/crm/core.ts");
const sms = await import("../src/lib/crm/sms.ts");
const content = await import("../src/lib/crm/content.ts");
const csv = await import("../src/lib/crm/importCsv.ts");
const automations = await import("../src/lib/crm/automations.ts");
const tokens = await import("../src/lib/crm/tokens.ts");
const template = await import("../src/lib/crm/emailTemplate.ts");
const webhook = await import("../src/lib/crm/webhookVerify.ts");
const plans = await import("../src/lib/plans.ts");
const catalogue = await import("../src/lib/billingCatalogue.ts");
const { crmMessages } = await import("../src/lib/i18n/messages/crm.ts");

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

function filesUnder(dir) {
  const out = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...filesUnder(rel));
    else out.push(rel);
  }
  return out;
}

const granted = { status: "granted", source: "manual", grantedAt: "2026-11-01T10:00:00Z" };

// ---------------------------------------------------------------------------
// Consent gating
// ---------------------------------------------------------------------------
test("consent: no record is NOT consent, on either channel", () => {
  assert.equal(core.isMarketable({ channel: "email", address: "a@b.co", consent: undefined, suppressed: false }), false);
  assert.deepEqual(core.marketability({ channel: "sms", address: "+447911123456", consent: undefined, suppressed: false }), { ok: false, reason: "no_consent" });
});

test("consent: granted + address + not suppressed is marketable", () => {
  assert.equal(core.isMarketable({ channel: "email", address: "a@b.co", consent: granted, suppressed: false }), true);
  assert.equal(core.isMarketable({ channel: "sms", address: "+447911123456", consent: granted, suppressed: false }), true);
});

test("consent: withdrawn, suppressed (unsubscribe/STOP/bounce) or no address all block", () => {
  assert.deepEqual(core.marketability({ channel: "email", address: "a@b.co", consent: { ...granted, status: "withdrawn" }, suppressed: false }), { ok: false, reason: "withdrawn" });
  assert.deepEqual(core.marketability({ channel: "email", address: "a@b.co", consent: granted, suppressed: true }), { ok: false, reason: "suppressed" });
  assert.deepEqual(core.marketability({ channel: "email", address: "", consent: granted, suppressed: false }), { ok: false, reason: "no_address" });
});

test("consent is per channel: email consent never makes a client textable", () => {
  const consents = { email: granted };
  assert.equal(core.isMarketable({ channel: "sms", address: "+447911123456", consent: consents.sms, suppressed: false }), false);
});

test("SMS: Turkish (+90) and non-mobile numbers are refused for marketing, UK/EU mobiles allowed", () => {
  assert.equal(sms.isMarketingSmsDestination("+905321234567"), false);
  assert.equal(sms.smsExclusionReason("+905321234567"), "turkey");
  assert.equal(sms.isMarketingSmsDestination("+442071234567"), false, "UK landline");
  assert.equal(sms.isMarketingSmsDestination("+447911123456"), true);
  assert.equal(sms.isMarketingSmsDestination("+4915112345678"), true, "Germany");
  assert.deepEqual(core.marketability({ channel: "sms", address: "+905321234567", consent: granted, suppressed: false }), { ok: false, reason: "sms_destination" });
});

test("addresses normalise: emails lower-cased, UK/TR national numbers to E.164", () => {
  assert.equal(core.normalizeEmail("  Ayse@Example.COM "), "ayse@example.com");
  assert.equal(core.normalizeEmail("not-an-email"), "");
  assert.equal(core.normalizePhone("07911 123456", "GB"), "+447911123456");
  assert.equal(core.normalizePhone("0532 123 45 67", "TR"), "+905321234567");
  assert.equal(core.normalizePhone("0044 7911 123456", "GB"), "+447911123456");
  assert.equal(core.normalizePhone("12", "GB"), "");
});

// ---------------------------------------------------------------------------
// Credit math
// ---------------------------------------------------------------------------
test("credits: the included allowance is used first, then credits", () => {
  assert.deepEqual(core.planFunding(300, 1, 500, 0), { ok: true, fromAllowance: 300, fromCredits: 0, shortfall: 0 });
  assert.deepEqual(core.planFunding(700, 1, 500, 1000), { ok: true, fromAllowance: 500, fromCredits: 200, shortfall: 0 });
});

test("credits: all or nothing - a shortfall sends NOTHING (no overage)", () => {
  const plan = core.planFunding(700, 1, 500, 150);
  assert.equal(plan.ok, false);
  assert.equal(plan.shortfall, 50);
});

test("credits: SMS cost is segments x recipients and never touches an allowance", () => {
  assert.deepEqual(core.planFunding(10, 2, 0, 20), { ok: true, fromAllowance: 0, fromCredits: 20, shortfall: 0 });
  assert.equal(core.planFunding(10, 2, 0, 19).ok, false);
});

test("credits: refunds return credits always, included emails only in the same month", () => {
  assert.deepEqual(
    core.planRefund([
      { fundedAllowance: 1, fundedCredits: 0, sameMonth: true },
      { fundedAllowance: 0, fundedCredits: 1, sameMonth: false },
      { fundedAllowance: 1, fundedCredits: 0, sameMonth: false },
    ]),
    { credits: 1, allowance: 1 }
  );
});

test("plans: monthly free emails are Silver 500, Gold 2,000, Bronze 0 - in every country", () => {
  assert.equal(plans.emailAllowance("small"), 500);
  assert.equal(plans.emailAllowance("big"), 2000);
  assert.equal(plans.emailAllowance("free"), 0);
  assert.equal(plans.emailAllowance("nonsense"), 0);
  assert.equal(plans.emailAllowanceRemaining("small", 600), 0);
  assert.equal(plans.emailAllowanceRemaining("small", 120), 380);
});

test("packs: email 1,000/£5, 5,000/£20, 20,000/£60; SMS packs unchanged", () => {
  assert.deepEqual(
    catalogue.EMAIL_PACK_ORDER.map((id) => [catalogue.EMAIL_PACKS[id].credits, catalogue.EMAIL_PACKS[id].priceMinor]),
    [[1000, 500], [5000, 2000], [20000, 6000]]
  );
  assert.deepEqual(
    catalogue.SMS_PACK_ORDER.map((id) => [catalogue.SMS_PACKS[id].credits, catalogue.SMS_PACKS[id].priceMinor]),
    [[500, 2000], [2000, 7000], [5000, 15000]]
  );
  for (const id of catalogue.EMAIL_PACK_ORDER) assert.match(catalogue.EMAIL_PACKS[id].envVar, /^STRIPE_PRICE_EMAIL_/);
  assert.equal(catalogue.isEmailPackId("email_5000"), true);
  assert.equal(catalogue.isEmailPackId("email_1"), false);
});

test("atomic deduction: funding and refunds happen in single SQL functions under a row lock", () => {
  const sql = read("supabase/migrations/0038_crm.sql");
  const fund = sql.slice(sql.indexOf("create function public.crm_fund"), sql.indexOf("create function public.crm_refund_messages"));
  assert.match(fund, /for update/, "the balance row is locked");
  assert.match(fund, /insufficient/, "a shortfall returns without debiting");
  assert.ok(fund.indexOf("for update") < fund.indexOf("email_credit_ledger\n     where"), "allowance is counted UNDER the lock");
  const refund = sql.slice(sql.indexOf("create function public.crm_refund_messages"));
  assert.match(refund, /refunded_at is null/, "each message is refunded at most once");
  assert.match(refund, /created_at >= v_month/, "included emails only come back within their month");
  assert.match(sql, /email_ledger_session_idx[\s\S]*stripe_session_id/, "a replayed Stripe webhook cannot top up twice");
  assert.match(sql, /balance\s+integer not null default 0 check \(balance >= 0\)/, "balances can never go negative");
});

test("the server never debits in TypeScript - it calls crm_fund / crm_refund_messages", () => {
  const server = read("src/lib/crm/crmServer.ts");
  assert.match(server, /rpc\("crm_fund"/);
  assert.match(server, /rpc\("crm_refund_messages"/);
  assert.doesNotMatch(server, /update public\.(email|sms)_credit_balances/);
});

// ---------------------------------------------------------------------------
// Segments
// ---------------------------------------------------------------------------
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 25, 12);
const stats = (over = {}) => ({ visits: 3, lastVisitMs: NOW - 10 * DAY, totalSpendMinor: 15000, birthday: "1990-11-14", tags: ["VIP"], services: ["Balayage", "Hair"], ...over });

test("segments: not visited in X days / visited in last X days", () => {
  assert.equal(core.matchesSegment(stats({ lastVisitMs: NOW - 90 * DAY }), { notVisitedDays: 60 }, NOW, 11), true);
  assert.equal(core.matchesSegment(stats(), { notVisitedDays: 60 }, NOW, 11), false);
  assert.equal(core.matchesSegment(stats({ lastVisitMs: null }), { notVisitedDays: 60 }, NOW, 11), false, "never visited is not lapsed");
  assert.equal(core.matchesSegment(stats(), { visitedWithinDays: 30 }, NOW, 11), true);
  assert.equal(core.matchesSegment(stats({ lastVisitMs: NOW - 40 * DAY }), { visitedWithinDays: 30 }, NOW, 11), false);
});

test("segments: birthday this month, tag, service/category, spend, new vs returning", () => {
  assert.equal(core.matchesSegment(stats(), { birthdayThisMonth: true }, NOW, 11), true);
  assert.equal(core.matchesSegment(stats(), { birthdayThisMonth: true }, NOW, 12), false);
  assert.equal(core.matchesSegment(stats(), { tag: "vip" }, NOW, 11), true);
  assert.equal(core.matchesSegment(stats(), { tag: "Bride" }, NOW, 11), false);
  assert.equal(core.matchesSegment(stats(), { service: "balay" }, NOW, 11), true);
  assert.equal(core.matchesSegment(stats(), { minSpendMinor: 20000 }, NOW, 11), false);
  assert.equal(core.matchesSegment(stats(), { minSpendMinor: 15000 }, NOW, 11), true);
  assert.equal(core.matchesSegment(stats({ visits: 1 }), { visitorType: "new" }, NOW, 11), true);
  assert.equal(core.matchesSegment(stats({ visits: 1 }), { visitorType: "returning" }, NOW, 11), false);
  assert.equal(core.matchesSegment(stats(), { visitorType: "returning", tag: "VIP", service: "hair" }, NOW, 11), true, "filters combine with AND");
});

test("segments: browser input is sanitised (unknown keys dropped, bounds applied)", () => {
  const clean = core.sanitizeSegment({ notVisitedDays: "-5", visitedWithinDays: "99999", tag: "  VIP ", minSpendMinor: "abc", visitorType: "evil", sql: "drop" });
  assert.equal(clean.notVisitedDays, null);
  assert.equal(clean.visitedWithinDays, 3650);
  assert.equal(clean.tag, "VIP");
  assert.equal(clean.minSpendMinor, null);
  assert.equal(clean.visitorType, "any");
  assert.equal("sql" in clean, false);
});

// ---------------------------------------------------------------------------
// SMS segments
// ---------------------------------------------------------------------------
test("SMS segments: GSM-7 160 / 153, extension chars count double", () => {
  assert.deepEqual([sms.smsSegments("a".repeat(160)).segments, sms.smsSegments("a".repeat(160)).encoding], [1, "GSM-7"]);
  assert.equal(sms.smsSegments("a".repeat(161)).segments, 2);
  assert.equal(sms.smsSegments("a".repeat(306)).segments, 2);
  assert.equal(sms.smsSegments("a".repeat(307)).segments, 3);
  assert.equal(sms.smsSegments("€".repeat(80)).units, 160, "€ is an extension character (2 septets)");
  assert.equal(sms.smsSegments("€".repeat(81)).segments, 2);
});

test("SMS segments: Turkish letters or emoji switch to UCS-2 (70 / 67)", () => {
  const tr = sms.smsSegments("Doğum gününüz kutlu olsun");
  assert.equal(tr.encoding, "UCS-2");
  assert.equal(sms.smsSegments("ş".repeat(70)).segments, 1);
  assert.equal(sms.smsSegments("ş".repeat(71)).segments, 2);
  assert.equal(sms.smsSegments("ş".repeat(134)).segments, 2);
  assert.equal(sms.smsSegments("😀".repeat(35)).units, 70, "an emoji costs two UTF-16 units");
});

test("SMS: every marketing text names the business and carries the opt-out link; {firstName} is dropped", () => {
  const text = sms.composeMarketingSms("Hi {firstName}, 20% off at {businessName} this week", "Glow Studio", "https://turkanabla.com/o/TOKEN", "en");
  assert.match(text, /Glow Studio\. Opt out: turkanabla\.com\/o\/TOKEN$/);
  assert.match(text, /^Hi, 20% off at Glow Studio this week\n/);
  assert.doesNotMatch(text, /\{firstName\}/);
  assert.match(sms.composeMarketingSms("İndirim", "Salon", "https://x.co/o/T", "tr"), /Ret: x\.co\/o\/T$/);
});

// ---------------------------------------------------------------------------
// Quiet hours
// ---------------------------------------------------------------------------
test("quiet hours: no marketing texts 21:00-08:00 local", () => {
  for (const h of [21, 22, 23, 0, 3, 7]) assert.equal(sms.isQuietHour(h), true, `${h}:00 is quiet`);
  for (const h of [8, 12, 20]) assert.equal(sms.isQuietHour(h), false, `${h}:00 is allowed`);
});

test("quiet hours follow the recipient's country (UK vs Germany vs Turkey)", () => {
  const at = new Date("2026-11-25T20:30:00Z"); // 20:30 London, 21:30 Berlin, 23:30 Istanbul
  assert.equal(sms.isQuietHoursFor(at, "+447911123456", "GB"), false);
  assert.equal(sms.isQuietHoursFor(at, "+4915112345678", "GB"), true);
  assert.equal(sms.localHour(at, sms.timeZoneForCountry("TR")), 23);
  const summer = new Date("2026-07-01T07:30:00Z"); // 08:30 BST
  assert.equal(sms.isQuietHoursFor(summer, "+447911123456", "GB"), false);
});

test("quiet hours are enforced server-side at create AND at send", () => {
  assert.match(read("src/app/api/crm/campaigns/route.ts"), /err\.quietHours/);
  assert.match(read("src/lib/crm/crmServer.ts"), /isQuietHoursFor\(now, m\.address/);
});

// ---------------------------------------------------------------------------
// Unsubscribe tokens
// ---------------------------------------------------------------------------
test("opt-out tokens verify, are channel-bound, and reject tampering", () => {
  process.env.EMAIL_UNSUBSCRIBE_SECRET = "test-secret-for-crm-tokens-0123456789";
  const id = "3f2b8c4e-9a1d-4e2f-8b7a-1c2d3e4f5a6b";
  const email = tokens.optOutToken(id, "email");
  const text = tokens.optOutToken(id, "sms");
  assert.equal(tokens.verifyOptOutToken(email, "email"), id);
  assert.equal(tokens.verifyOptOutToken(text, "sms"), id);
  assert.equal(text.length, 34, "SMS tokens stay short");
  assert.equal(tokens.verifyOptOutToken(email, "sms"), null, "an email token cannot opt someone out of SMS");
  const flipped = `${email.slice(0, -1)}${email.endsWith("A") ? "B" : "A"}`;
  assert.equal(tokens.verifyOptOutToken(flipped, "email"), null);
  const otherId = tokens.optOutToken("00000000-0000-4000-8000-000000000001", "email");
  assert.equal(tokens.verifyOptOutToken(`${otherId.slice(0, 22)}${email.slice(22)}`, "email"), null, "a signature cannot be moved to another client");
  assert.equal(tokens.verifyOptOutToken("", "email"), null);
  assert.equal(tokens.verifyOptOutToken(null, "sms"), null);
  process.env.EMAIL_UNSUBSCRIBE_SECRET = "a-different-secret-entirely-9876543210";
  assert.equal(tokens.verifyOptOutToken(email, "email"), null, "a rotated secret invalidates old tokens");
  assert.match(tokens.emailUnsubscribeUrl("https://turkanabla.com/", id), /^https:\/\/turkanabla\.com\/api\/crm\/unsubscribe\?t=/);
  assert.match(tokens.smsOptOutUrl("https://turkanabla.com", id), /^https:\/\/turkanabla\.com\/o\/[A-Za-z0-9_-]{34}$/);
});

test("unsubscribe: GET only confirms (scanner-safe), POST opts out; /o is open behind the coming-soon gate", () => {
  const route = read("src/app/api/crm/unsubscribe/route.ts");
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.doesNotMatch(get, /optOutClient/);
  assert.match(route.slice(route.indexOf("export async function POST")), /optOutClient\(clientId, "email", "unsubscribe_link"\)/);
  const o = read("src/app/o/[token]/route.ts");
  assert.doesNotMatch(o.slice(o.indexOf("export async function GET"), o.indexOf("export async function POST")), /optOutClient/);
  assert.match(read("src/proxy.ts"), /"\/o",/);
});

test("every marketing email sends List-Unsubscribe + one-click POST headers and a reply-to", () => {
  const server = read("src/lib/crm/crmServer.ts");
  assert.match(server, /"List-Unsubscribe": `<\$\{unsubscribe\}>`/);
  assert.match(server, /"List-Unsubscribe-Post": "List-Unsubscribe=One-Click"/);
  assert.match(server, /replyTo/);
  assert.match(server, /via Turkan Abla`;/);
  assert.match(server, /`"\$\{displayName\}" <\$\{marketingFromEmail\(\)\}>`/, "display name is quoted (commas in a business name)");
  assert.doesNotMatch(server, /getEmailFrom\(\)/, "marketing never falls back to the transactional sender");
});

test("an opt-out is honoured immediately: queued messages to that address are skipped and refunded", () => {
  const server = read("src/lib/crm/crmServer.ts");
  const optOut = server.slice(server.indexOf("export async function optOutClient"), server.indexOf("// Balances"));
  assert.match(optOut, /status = 'skipped', error = 'opted_out'/);
  assert.match(optOut, /crm_refund_messages/);
  assert.match(optOut, /addSuppression/);
  const deliver = server.slice(server.indexOf("export async function deliverMessages"));
  assert.match(deliver, /no_longer_marketable/, "consent and suppression are re-checked at send time");
});

// ---------------------------------------------------------------------------
// Email rendering
// ---------------------------------------------------------------------------
const baseEmail = {
  template: "classic",
  locale: "en",
  subject: "Hello {firstName}",
  body: "Line <b>one</b>\n\nSee https://example.com/offer",
  buttonLabel: "Book",
  buttonUrl: "javascript:alert(1)",
  imageUrl: "http://insecure.example.com/x.png",
  branding: { primaryColor: "#123456", accentColor: "#F2BE71", buttonStyle: "pill", signOff: "Love, <Team>", replyTo: "", showLogo: true },
  business: { name: "Glow & Co", logoUrl: "https://turkanabla.com/api/businesses/x/logo", address: "1 High St" },
  recipient: { firstName: "Ayşe" },
  unsubscribeUrl: "https://turkanabla.com/api/crm/unsubscribe?t=abc",
  copy: { sentVia: "Sent by Glow & Co via Turkan Abla.", reason: "You agreed to hear from Glow & Co.", unsubscribe: "Unsubscribe", fallbackName: "there", greeting: "Hi {firstName}," },
};

test("email: business text is escaped, unsafe links/images dropped, identity + unsubscribe in footer", () => {
  const { html, text, subject } = template.renderCrmEmail(baseEmail);
  assert.equal(subject, "Hello Ayşe");
  assert.match(html, /Line &lt;b&gt;one&lt;\/b&gt;/);
  assert.doesNotMatch(html, /javascript:/i);
  assert.doesNotMatch(html, /insecure\.example\.com/);
  assert.match(html, /Glow &amp; Co/);
  assert.match(html, /1 High St/);
  assert.match(html, /href="https:\/\/turkanabla\.com\/api\/crm\/unsubscribe\?t=abc"/);
  assert.match(html, /Love, &lt;Team&gt;/);
  assert.match(text, /Unsubscribe: https:\/\/turkanabla\.com\/api\/crm\/unsubscribe\?t=abc/);
});

test("email: every template renders the same footer; branding falls back on bad colours", () => {
  for (const id of content.EMAIL_TEMPLATES) {
    const { html } = template.renderCrmEmail({ ...baseEmail, template: id });
    assert.match(html, /Sent by Glow &amp; Co via Turkan Abla\./, id);
  }
  const b = content.sanitizeBranding({ primaryColor: "red", accentColor: "#ABCDEF", buttonStyle: "blob", replyTo: "nope", signOff: "x".repeat(500) });
  assert.equal(b.primaryColor, content.DEFAULT_BRANDING.primaryColor);
  assert.equal(b.accentColor, "#ABCDEF");
  assert.equal(b.buttonStyle, "pill");
  assert.equal(b.replyTo, "");
  assert.equal(b.signOff.length, 200);
  assert.equal(content.readableTextOn("#111111"), "#FFFFFF");
  assert.equal(content.readableTextOn("#F2BE71"), "#111111");
});

// ---------------------------------------------------------------------------
// Content screening
// ---------------------------------------------------------------------------
test("content screen: shorteners, http links, phishing phrases and link spam are blocked", () => {
  assert.deepEqual(content.screenContent({ body: "Book now at https://glow.example.com" }, "email"), []);
  assert.ok(content.screenContent({ body: "Deal: https://bit.ly/abc" }, "email").includes("shortener"));
  assert.ok(content.screenContent({ body: "Go http://glow.example.com" }, "email").includes("insecure_link"));
  assert.ok(content.screenContent({ body: "Please verify your account here" }, "email").includes("phishing"));
  assert.ok(content.screenContent({ body: "Şifrenizi girin" }, "sms").includes("phishing"));
  assert.ok(content.screenContent({ body: "https://a.co https://b.co" }, "sms").includes("too_many_links"));
  assert.equal(content.isAllowedButtonUrl("https://glow.example.com/book"), true);
  assert.equal(content.isAllowedButtonUrl("http://glow.example.com"), false);
  assert.equal(content.isAllowedButtonUrl("https://tinyurl.com/x"), false);
  assert.equal(content.isAllowedButtonUrl("https://user:pw@glow.example.com"), false);
});

// ---------------------------------------------------------------------------
// Import validation & de-duplication
// ---------------------------------------------------------------------------
test("import: CSV parsing handles quotes, commas, semicolons and BOM", () => {
  assert.deepEqual(csv.parseCsv('﻿Name,Email\n"Smith, Ann",ann@x.co\n"Say ""hi""",b@x.co\n'), [["Name", "Email"], ["Smith, Ann", "ann@x.co"], ['Say "hi"', "b@x.co"]]);
  assert.deepEqual(csv.parseCsv("Ad;E-posta\nAyşe;a@x.co"), [["Ad", "E-posta"], ["Ayşe", "a@x.co"]]);
});

test("import: headers are guessed, consent columns are not mistaken for email", () => {
  assert.deepEqual(
    csv.guessMapping(["Full name", "Email address", "Mobile", "Date of birth", "Tags", "Email marketing consent", "SMS opt-in", "Shoe size"]),
    ["name", "email", "phone", "birthday", "tags", "emailConsent", "smsConsent", "ignore"]
  );
  assert.deepEqual(csv.guessMapping(["Ad", "Soyad", "E-posta", "Telefon"]), ["firstName", "lastName", "email", "phone"]);
});

test("import: without the owner's confirmation NOBODY is marketable, whatever the columns say", () => {
  const rows = [{ name: "A", email: "a@x.co", phone: "07911123456", emailConsent: "yes", smsConsent: "yes" }];
  const off = csv.validateImport(rows, [], { confirmConsent: false, defaultCountry: "GB" });
  assert.equal(off[0].row.emailConsent, false);
  assert.equal(off[0].row.smsConsent, false);
  const on = csv.validateImport(rows, [], { confirmConsent: true, defaultCountry: "GB" });
  assert.equal(on[0].row.emailConsent, true);
  assert.equal(on[0].row.smsConsent, true);
});

test("import: a missing or negative consent flag imports as NOT marketable", () => {
  const rows = [
    { name: "A", email: "a@x.co" },
    { name: "B", email: "b@x.co", emailConsent: "no" },
    { name: "C", email: "c@x.co", emailConsent: "maybe" },
    { name: "D", email: "d@x.co", emailConsent: "Evet" },
  ];
  const v = csv.validateImport(rows, [], { confirmConsent: true });
  assert.deepEqual(v.map((r) => r.row.emailConsent), [false, false, false, true]);
});

test("import: validation and de-duplication (in file and against existing clients)", () => {
  const existing = [{ id: "c1", email: "Old@X.co", phone: "" }, { id: "c2", email: "", phone: "+447911000000" }];
  const rows = [
    { name: "Old", email: "old@x.co" },
    { name: "Phone match", phone: "07911 000000" },
    { name: "New", email: "new@x.co", birthday: "31/02/1990" },
    { name: "Dup", email: "NEW@x.co" },
    { name: "Nothing", email: "broken", phone: "12" },
  ];
  const v = csv.validateImport(rows, existing, { confirmConsent: false, defaultCountry: "GB" });
  assert.equal(v[0].existingId, "c1");
  assert.equal(v[1].existingId, "c2");
  assert.deepEqual(v[2].errors, []);
  assert.ok(v[2].warnings.includes("bad_birthday"));
  assert.equal(v[2].row.birthday, "");
  assert.ok(v[3].errors.includes("duplicate_in_file"));
  assert.ok(v[4].errors.includes("no_contact"));
  const s = csv.importSummary(v);
  assert.deepEqual([s.toCreate, s.toMerge, s.skipped], [1, 2, 2]);
});

test("import: birthdays parse in UK and ISO formats; limits are enforced", () => {
  assert.equal(csv.parseBirthday("14/03/1990"), "1990-03-14");
  assert.equal(csv.parseBirthday("1990-3-4"), "1990-03-04");
  assert.equal(csv.parseBirthday("29.02.2001"), "");
  assert.equal(csv.IMPORT_MAX_ROWS, 5000);
  const many = Array.from({ length: 5002 }, (_, i) => ({ email: `p${i}@x.co` }));
  assert.equal(csv.validateImport(many, [], { confirmConsent: false }).length, 5000);
  const route = read("src/app/api/crm/import/route.ts");
  assert.match(route, /IMPORT_MAX_ROWS/);
  assert.match(route, /validateImport\(/, "the server re-validates; it never trusts the browser preview");
  assert.match(route, /suppressions\.has/, "an opted-out address is not re-consented by an import");
});

// ---------------------------------------------------------------------------
// Automations & cron idempotency
// ---------------------------------------------------------------------------
test("automations: birthday is due on the day (and 2 catch-up days), keyed by year", () => {
  assert.equal(automations.birthdayDueYear("1990-11-25", "2026-11-25"), 2026);
  assert.equal(automations.birthdayDueYear("1990-11-23", "2026-11-25"), 2026);
  assert.equal(automations.birthdayDueYear("1990-11-22", "2026-11-25"), null);
  assert.equal(automations.birthdayDueYear("1990-11-26", "2026-11-25"), null);
  assert.equal(automations.birthdayDueYear("1992-02-29", "2027-02-28"), 2027, "leap-day birthdays on 28 Feb");
  assert.equal(automations.birthdayDueYear("1990-12-31", "2027-01-01"), 2026, "year boundary keys to the birthday's year");
  assert.equal(automations.birthdayKey("c1", 2026), "birthday:c1:2026");
});

test("automations: we-miss-you needs a lapse in the window and nothing booked; one key per lapse", () => {
  assert.equal(automations.winbackDue(NOW - 61 * DAY, false, 60, NOW), true);
  assert.equal(automations.winbackDue(NOW - 59 * DAY, false, 60, NOW), false);
  assert.equal(automations.winbackDue(NOW - 61 * DAY, true, 60, NOW), false, "has an upcoming booking");
  assert.equal(automations.winbackDue(NOW - 400 * DAY, false, 60, NOW), false, "too long ago");
  assert.equal(automations.winbackDue(null, false, 60, NOW), false);
  assert.equal(automations.winbackKey("c1", NOW - 61 * DAY), automations.winbackKey("c1", NOW - 61 * DAY));
});

test("automations: review requests go after a completed visit, once per booking", () => {
  assert.equal(automations.reviewDue(NOW - 1.5 * DAY, 1, NOW), true);
  assert.equal(automations.reviewDue(NOW - 0.5 * DAY, 1, NOW), false);
  assert.equal(automations.reviewDue(NOW - 10 * DAY, 1, NOW), false);
  assert.equal(automations.reviewKey("b1"), "review:b1");
});

test("cron idempotency: a unique (business, key) index + ON CONFLICT DO NOTHING; unfunded keys are released", () => {
  const sql = read("supabase/migrations/0038_crm.sql");
  assert.match(sql, /create unique index if not exists crm_messages_idempotency_idx on public\.crm_messages \(business_id, idempotency_key\)/);
  assert.match(sql, /crm_messages_campaign_address_idx on public\.crm_messages \(campaign_id, address\)/, "one message per address per campaign");
  const server = read("src/lib/crm/crmServer.ts");
  assert.match(server, /on conflict \(business_id, idempotency_key\) where idempotency_key is not null do nothing/);
  assert.match(server, /delete from public\.crm_messages where id = \$1::uuid and status = 'pending'/, "a key that could not be paid for is freed for tomorrow");
  assert.match(server, /for update skip locked/, "two workers never claim the same message");
  assert.match(server, /status = 'scheduled' and scheduled_at <= now\(\)/, "a campaign is claimed for sending exactly once");
  assert.match(server, /addNotice\(businessId, "credits_exhausted"/, "running out of credits notifies the owner");
});

test("cron: every 15 minutes (Vercel Pro) so scheduled campaigns go out near their time; fails closed without CRON_SECRET", () => {
  const vercel = JSON.parse(read("vercel.json"));
  const entries = vercel.crons.filter((c) => c.path === "/api/cron/crm");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].schedule, "*/15 * * * *");
  const route = read("src/app/api/cron/crm/route.ts");
  assert.match(route, /if \(!secret\) return false/);
  assert.match(route, /safeEqual/);
  assert.match(route, /getUTCMinutes\(\) < 15/, "automations once an hour, not every run");
  // The stuck-'sending' recovery window must outlive one run, or a live send is re-queued and sent twice.
  const server = read("src/lib/crm/crmServer.ts");
  const minutes = Number(/started_at < now\(\) - interval '(\d+) minutes'/.exec(server)?.[1]);
  const maxDuration = Number(/maxDuration = (\d+)/.exec(route)?.[1]);
  assert.ok(minutes * 60 > maxDuration, "recovery waits longer than a cron run can last");
  for (const locale of ["en", "tr"]) assert.doesNotMatch(read("src/lib/i18n/messages/crm.ts"), /09:00, 13:00/, locale);
});

// ---------------------------------------------------------------------------
// AuthZ
// ---------------------------------------------------------------------------
const crmRoutes = filesUnder("src/app/api/crm").filter((f) => f.endsWith("route.ts") && !f.includes("/unsubscribe/"));

test("authZ: every CRM route (except the signed opt-out link) requires the OWNER role", () => {
  assert.ok(crmRoutes.length >= 9, `found ${crmRoutes.length} routes`);
  for (const file of crmRoutes) {
    const src = read(file);
    for (const method of src.matchAll(/export async function (GET|POST|PUT|DELETE)/g)) {
      const body = src.slice(method.index, src.indexOf("\n}\n", method.index));
      assert.match(body, /requireCrmOwner\(request\)/, `${file} ${method[1]}`);
    }
  }
  assert.match(read("src/lib/crm/crmApi.ts"), /requireServerRole\(request, \["business"\]\)/, "role 'staff' is refused");
  assert.match(read("src/app/api/billing/email-credits/route.ts"), /requireCrmOwner/);
});

test("authZ: queries are scoped to the caller's business - other businesses' clients are never visible", () => {
  const consent = read("src/app/api/crm/consent/route.ts");
  assert.match(consent, /\.eq\("id", body\.clientId\)\s*\.eq\("business_id", user\.uid\)/);
  assert.match(read("src/app/api/crm/campaigns/[id]/route.ts"), /cancelCampaign\(id, user\.uid\)/);
  assert.match(read("src/lib/crm/crmServer.ts"), /where id = \$1::uuid and business_id = \$2::uuid and status = 'scheduled'/);
  assert.match(read("src/app/api/crm/notices/route.ts"), /business_id = \$2::uuid/);
  const server = read("src/lib/crm/crmServer.ts");
  const loader = server.slice(server.indexOf("export async function loadCrmClients"), server.indexOf("export async function loadConsents"));
  assert.equal((loader.match(/\.eq\("business_id", businessId\)/g) || []).length, 3, "clients, bookings and services are all scoped");
  // No route reads a business id from the request body.
  for (const file of crmRoutes) assert.doesNotMatch(read(file), /body\.businessId/, file);
});

test("authZ: CRM tables are server-only (RLS on, no policies, browser grants revoked)", () => {
  const sql = read("supabase/migrations/0038_crm.sql");
  assert.doesNotMatch(sql, /create policy/i);
  assert.match(sql, /enable row level security/);
  for (const t of ["crm_consents", "crm_suppressions", "email_credit_balances", "crm_campaigns", "crm_messages", "crm_automations"]) assert.ok(sql.includes(`'${t}'`), t);
  assert.match(sql, /revoke all on function %s from public/);
});

test("authZ: staff never reach the CRM (dashboard is owner-only; staff are redirected)", () => {
  const page = read("src/app/dashboard/page.tsx");
  assert.match(page, /role === "staff"[\s\S]*router\.push\("\/staff\/dashboard"\)/);
  assert.match(page, /<CrmTab /);
  for (const file of filesUnder("src/app/staff").filter((f) => f.endsWith(".tsx"))) assert.doesNotMatch(read(file), /CrmTab|\/api\/crm/, file);
});

test("admin: /gs can see balances and volumes and pause a business; crm_fund refuses while paused", () => {
  const route = read("src/app/api/admin/crm/route.ts");
  assert.match(route, /requireAdmin\(request\)/);
  assert.match(route, /sending_paused/);
  assert.match(route, /writeAdminAudit/);
  assert.match(read("supabase/migrations/0038_crm.sql"), /sending_paused\) then\s*return jsonb_build_object\('ok', false, 'reason', 'paused'\)/);
});

test("webhooks: Resend signatures (Svix) verify, stale or forged ones are refused", () => {
  const secret = `whsec_${Buffer.from("super-secret-key-bytes").toString("base64")}`;
  const now = 1_800_000_000;
  const body = '{"type":"email.bounced"}';
  const sig = webhook.svixSignature(secret, "msg_1", String(now), body);
  assert.equal(webhook.verifySvix(secret, { id: "msg_1", timestamp: String(now), signature: `v1,${sig}` }, body, now), true);
  assert.equal(webhook.verifySvix(secret, { id: "msg_1", timestamp: String(now), signature: `v1,${sig}` }, `${body} `, now), false);
  assert.equal(webhook.verifySvix(secret, { id: "msg_1", timestamp: String(now - 600), signature: `v1,${sig}` }, body, now), false);
  assert.equal(webhook.verifySvix(undefined, { id: "msg_1", timestamp: String(now), signature: `v1,${sig}` }, body, now), false);
});

test("test-site safety: unconfigured email / SMS test mode mark messages not sent and refund", () => {
  const server = read("src/lib/crm/crmServer.ts");
  assert.match(server, /"email_not_configured"/);
  assert.match(server, /"sms_test_mode"/);
  assert.match(server, /"sms_not_configured"/);
  const finalize = server.slice(server.indexOf("export async function finalizeCampaign"));
  assert.match(finalize, /crm_refund_messages/);
  assert.match(read("src/app/api/billing/email-credits/route.ts"), /err\.checkoutUnavailable/);
});

test("i18n: CRM copy names plans only by token, and the email footer exists in both languages", () => {
  for (const locale of ["en", "tr"]) {
    for (const [key, value] of Object.entries(crmMessages[locale])) {
      const text = typeof value === "string" ? value : `${value.one} ${value.other}`;
      assert.doesNotMatch(text, /\b(Bronze|Silver|Gold|Bronz|Gümüş|Altın)\b/, `${locale}.${key}`);
    }
    assert.ok(crmMessages[locale]["email.footer.unsubscribe"]);
  }
  assert.match(crmMessages.tr["auto.birthday.defaultBody"], /%10/);
});

// ---------------------------------------------------------------------------
// Tester pass (r16): regressions for the bugs found in review.
// ---------------------------------------------------------------------------
test("packs: only real pack ids pass - prototype keys ('constructor', 'toString') are refused", () => {
  for (const bad of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(catalogue.isEmailPackId(bad), false, bad);
    assert.equal(catalogue.isSmsPackId(bad), false, bad);
  }
  assert.equal(catalogue.isEmailPackId("email_1000"), true);
  assert.equal(catalogue.isSmsPackId("sms_500"), true);
});

test("campaigns are created 'preparing' and only become 'scheduled' after funding (cron cannot claim an empty one)", () => {
  const route = read("src/app/api/crm/campaigns/route.ts");
  assert.match(route, /'preparing', \$12::timestamptz/);
  const flip = route.indexOf("set status = 'scheduled'");
  assert.ok(flip > route.indexOf("queueCampaign(campaign, business, admin)"), "flip happens after funding");
  assert.match(read("supabase/migrations/0039_crm_preparing.sql"), /'preparing', 'scheduled', 'sending'/);
  const server = read("src/lib/crm/crmServer.ts");
  assert.match(server, /c\.status = 'preparing' and c\.created_at < now\(\) - interval '15 minutes'/, "stale preparing campaigns are recovered or removed");
  assert.doesNotMatch(server, /runDueCampaigns[\s\S]{0,1500}status = 'preparing' and scheduled_at/, "the cron never sends a preparing campaign");
});

test("import: a merged row never records consent for an address other than the one stored", () => {
  const route = read("src/app/api/crm/import/route.ts");
  assert.match(route, /storedEmail && storedEmail !== v\.row\.email/);
  assert.match(route, /storedPhone && storedPhone !== v\.row\.phone/);
});

test("the older admin-moderated SMS campaign honours CRM opt-outs too", () => {
  const src = read("src/lib/smsCampaignServer.ts");
  assert.match(src, /from public\.crm_suppressions where channel = 'sms'/);
  assert.match(src, /if \(suppressed\.has\(phone\)/);
});

test("automation texts are capped at MAX_SMS_SEGMENTS like campaigns", () => {
  assert.match(read("src/app/api/crm/automations/route.ts"), /info\.segments > MAX_SMS_SEGMENTS/);
  assert.match(read("src/lib/crm/crmServer.ts"), /if \(costUnits > MAX_SMS_SEGMENTS\) continue;/);
});

test("email preview text never cuts an HTML entity in half", () => {
  const { html } = template.renderCrmEmail({
    template: "classic",
    locale: "en",
    subject: "Hello",
    body: `${"x".repeat(138)}&& more`,
    branding: null,
    business: { name: "Glow" },
    recipient: { firstName: "Ay" },
    unsubscribeUrl: "https://turkanabla.com/u",
    copy: { sentVia: "s", reason: "r", unsubscribe: "u", fallbackName: "there", greeting: "Hi {firstName}," },
  });
  const preview = /<div style="display:none;[^"]*">([^<]*)<\/div>/.exec(html)?.[1] ?? "";
  assert.doesNotMatch(preview, /&(?!amp;|lt;|gt;|quot;|#39;)/, preview.slice(-20));
});
