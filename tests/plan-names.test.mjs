import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

import { translate } from "../src/lib/i18n/t.ts";
import { PLANS, PLAN_IDS, PLAN_NAMES, planName, planNameVars } from "../src/lib/plans.ts";

// Owner decision 2026-11: the business plans were renamed for DISPLAY only.
//   free  -> Bronze (still free, 15%)   / Bronz
//   small -> Silver (£20/£200, 10%)     / Gümüş
//   big   -> Gold   (£35/£300, 7%)      / Altın
// Ids, database values, Stripe env names, prices, rates and limits are unchanged.

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const MESSAGES_DIR = fileURLToPath(new URL("../src/lib/i18n/messages/", import.meta.url));

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx|mjs|js)$/.test(name) ? [path] : [];
  });
}

/** Source text with comments removed, so a historical note is not a "display string". */
function codeOnly(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|[^:"'`])\/\/.*$/, "$1"))
    .join("\n");
}

async function loadAllDictionaries() {
  const loaded = [];
  for (const file of readdirSync(MESSAGES_DIR).filter((name) => name.endsWith(".ts"))) {
    const mod = await import(new URL(`../src/lib/i18n/messages/${file}`, import.meta.url).href);
    for (const [exportName, value] of Object.entries(mod)) {
      if (value && typeof value === "object" && "en" in value && "tr" in value) loaded.push({ file, exportName, messages: value });
    }
  }
  return loaded;
}
const dictionaries = await loadAllDictionaries();
const textOf = (msg) => (typeof msg === "string" ? msg : `${msg.one} ${msg.other}`);

test("plan names: Bronze / Silver / Gold in English, Bronz / Gümüş / Altın in Turkish", () => {
  assert.deepEqual(PLAN_NAMES.en, { free: "Bronze", small: "Silver", big: "Gold" });
  assert.deepEqual(PLAN_NAMES.tr, { free: "Bronz", small: "Gümüş", big: "Altın" });
  for (const id of PLAN_IDS) assert.equal(PLANS[id].name, PLAN_NAMES.en[id], `PLANS.${id}.name reads PLAN_NAMES`);
  assert.equal(planName("big", "tr"), "Altın");
  assert.equal(planName("small"), "Silver");
  assert.equal(planName("nonsense", "tr"), "Bronz", "unknown ids read as the free plan");
  assert.deepEqual(planNameVars("tr"), { freePlan: "Bronz", smallPlan: "Gümüş", bigPlan: "Altın" });
});

test("plan names: Turkish names capitalise as Turkish (dotless ı), never as English", () => {
  assert.equal(PLAN_NAMES.tr.big.toLocaleUpperCase("tr-TR"), "ALTIN");
  assert.equal(PLAN_NAMES.tr.small.toLocaleUpperCase("tr-TR"), "GÜMÜŞ");
  assert.equal(PLAN_NAMES.tr.free.toLocaleUpperCase("tr-TR"), "BRONZ");
  // Uppercased plan names must carry lang={locale}, not a hard-coded lang="en".
  const pricing = readFileSync(join(SRC, "app/pricing/page.tsx"), "utf8");
  assert.doesNotMatch(pricing, /lang="en"[^>]*uppercase[^>]*>\{?PLANS/);
  // The pricing page no longer uppercases a plan name (the worked example went
  // with commission); where one is uppercased, it carries the reader's lang.
  const jobsPage = readFileSync(join(SRC, "app/business/features/customer-jobs/page.tsx"), "utf8");
  assert.match(jobsPage, /lang=\{locale\}[^>]*uppercase[^>]*><PlanTierMark plan="free" \/>\{planName\("free", locale\)\}/);
});

test("plan names: only the LABEL changed - ids, prices, rates and Stripe env names are untouched", () => {
  assert.deepEqual(PLAN_IDS, ["free", "small", "big"]);
  assert.equal(PLANS.free.monthlyMinor, 0);
  assert.equal(PLANS.free.monthlyMinor, 0);
  assert.deepEqual([PLANS.small.monthlyMinor, PLANS.small.annualMinor], [2000, 20000]);
  assert.deepEqual([PLANS.big.monthlyMinor, PLANS.big.annualMinor], [3500, 30000]);
  const subs = readFileSync(join(SRC, "lib/subscriptionsServer.ts"), "utf8");
  for (const name of ["STRIPE_PRICE_SMALL_MONTHLY", "STRIPE_PRICE_SMALL_ANNUAL", "STRIPE_PRICE_BIG_MONTHLY", "STRIPE_PRICE_BIG_ANNUAL"]) {
    assert.match(subs, new RegExp(name), `${name} still read`);
  }
});

test("plan names: the runtime fills {freePlan}/{smallPlan}/{bigPlan} per locale, and caller vars still win", () => {
  const dict = { en: { k: "{freePlan}, {smallPlan}, {bigPlan}", p: "{plan}" }, tr: { k: "{freePlan}, {smallPlan}, {bigPlan}", p: "{plan}" } };
  assert.equal(translate(dict, "en", "k"), "Bronze, Silver, Gold");
  assert.equal(translate(dict, "tr", "k"), "Bronz, Gümüş, Altın");
  assert.equal(translate(dict, "en", "k", { smallPlan: "X" }), "Bronze, X, Gold");
  assert.equal(translate(dict, "tr", "p", { plan: planName("small", "tr") }), "Gümüş");
});

test("plan names: no old display names remain in src (outside ids, env names and comments)", () => {
  const banned = [
    /Small business/,
    /Big business/,
    /Small plan/,
    /Big plan/,
    /Small (?:&|and|ve|or|veya) Big/,
    /Küçük işletme/,
    /Büyük işletme/,
    /Ücretsiz plana geçiş/,
    /\bFree plan(?:ı|ında|ına|ındaki)\b/,
    /SMALL_NAME = PLANS|BIG_NAME = PLANS/,
  ];
  const offenders = [];
  for (const file of walk(SRC)) {
    const code = codeOnly(readFileSync(file, "utf8"));
    for (const pattern of banned) if (pattern.test(code)) offenders.push(`${file.slice(SRC.length)}: ${pattern}`);
  }
  assert.deepEqual(offenders, []);
});

test("plan names: no dictionary types a plan name - it uses a token (EN and TR)", () => {
  // Generic uses of "free" are fine ("Free to start", "Free shipping"); naming
  // the PLAN is not. "Small"/"Big"/"Bronze"/"Silver"/"Gold"/Turkish names
  // must never be typed into copy - they come from PLAN_NAMES via tokens.
  const typedName = /\b(?:Small|Big|Bronze|Silver)\b|\bGold\b(?! ?(?:-|en)\b)|\bBronz\b|Gümüş|Altın\b|\bon Free\b|\bto Free\b|\bin Free\b|\bthe Free plan\b|Free (?:and|ve) \{smallPlan\}/;
  // customer.ts tier.bronze/silver/gold are the CUSTOMER loyalty tiers - a
  // different thing that happens to share the metals - not business plans.
  const notAPlan = (file, key) => file === "customer.ts" && /^tier\.(bronze|silver|gold)$/.test(key);
  const offenders = [];
  for (const { file, messages } of dictionaries) {
    for (const locale of ["en", "tr"]) {
      for (const [key, msg] of Object.entries(messages[locale])) {
        if (notAPlan(file, key)) continue;
        if (typedName.test(textOf(msg))) offenders.push(`${file} ${locale}.${key}: ${textOf(msg).slice(0, 80)}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("plan names: every plan token an English message uses, its Turkish twin uses too", () => {
  const tokens = (msg) => [...textOf(msg).matchAll(/\{(freePlan|smallPlan|bigPlan)\}/g)].map((m) => m[1]);
  let seen = 0;
  for (const { file, messages } of dictionaries) {
    for (const [key, en] of Object.entries(messages.en)) {
      const expected = [...new Set(tokens(en))].sort();
      const actual = [...new Set(tokens(messages.tr[key]))].sort();
      seen += expected.length;
      assert.deepEqual(actual, expected, `${file} ${key}: plan tokens differ between EN and TR`);
    }
  }
  assert.ok(seen > 40, `expected plan tokens across the copy, saw ${seen}`);
});

test("plan names: rendered copy reads Silver & Gold, and the jobs badge stays on the paid plans", async () => {
  const { jobPagesMessages } = await import("../src/lib/i18n/messages/jobPages.ts");
  const { jobsMessages } = await import("../src/lib/i18n/messages/jobs.ts");
  const { marketingMessages } = await import("../src/lib/i18n/messages/marketing.ts");
  assert.equal(translate(jobPagesMessages, "en", "biz.badge"), "Included in Silver and Gold");
  assert.equal(translate(jobsMessages, "en", "jobs.biz.upgrade.title"), "Customer job requests: available on Silver and Gold");
  assert.equal(translate(jobsMessages, "tr", "jobs.biz.upgrade.title"), "Müşteri talepleri – Gümüş ve Altın planlarında");
  assert.equal(translate(marketingMessages, "en", "pricing.card.small.h7"), "Everything in Bronze");
  assert.equal(translate(marketingMessages, "tr", "pricing.card.small.h7"), "Bronz planındaki her şey");
  assert.equal(translate(marketingMessages, "en", "pricing.card.free.nameNote"), "Free");
  assert.equal(translate(marketingMessages, "tr", "pricing.card.free.nameNote"), "Ücretsiz");
});

test("plan names: Turkish copy puts the case suffix on \"plan\" (\"Bronz planına\"), never a bare \"Bronz plana\"", () => {
  // The name itself never takes a suffix (vowel harmony differs per name); the
  // fixed word "plan" does, in the izafet form: planı / planına / planında /
  // planındaki. "{freePlan} plana" / "{freePlan} plandaki" read as broken Turkish.
  const bare = /\{(?:freePlan|smallPlan|bigPlan|plan)\} plan(?:a|da|daki|dan)\b/;
  const offenders = [];
  for (const { file, messages } of dictionaries) {
    for (const [key, msg] of Object.entries(messages.tr)) {
      if (bare.test(textOf(msg))) offenders.push(`${file} tr.${key}: ${textOf(msg).slice(0, 80)}`);
    }
  }
  assert.deepEqual(offenders, []);
});
