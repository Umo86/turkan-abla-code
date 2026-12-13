import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { translate } from "../src/lib/i18n/t.ts";

const { jobPagesMessages } = await import("../src/lib/i18n/messages/jobPages.ts");
const { PLANS } = await import("../src/lib/plans.ts");
const { JOB_ROUTES, JOB_PAGE_PATHS, JOB_VARS, JOB_BID_LIMITS } = await import("../src/lib/marketing/jobPagesCopy.ts");

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const CUSTOMER_PAGE = read("src/app/post-a-job/page.tsx");
const BUSINESS_PAGE = read("src/app/business/features/customer-jobs/page.tsx");
const DICT_SOURCE = read("src/lib/i18n/messages/jobPages.ts");

const tokensOf = (value) => {
  const parts = typeof value === "string" ? [value] : [value.one, value.other];
  return [...new Set(parts.flatMap((part) => [...part.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();
};

test("job pages: English and Turkish have the same keys and placeholders", () => {
  const en = Object.keys(jobPagesMessages.en).sort();
  const tr = Object.keys(jobPagesMessages.tr).sort();
  assert.deepEqual(tr, en);
  for (const key of en) {
    assert.ok(String(jobPagesMessages.tr[key]).trim(), `tr.${key} is empty`);
    assert.deepEqual(tokensOf(jobPagesMessages.tr[key]), tokensOf(jobPagesMessages.en[key]), `placeholders differ for ${key}`);
  }
});

test("job pages: the footer labels exist in both languages", async () => {
  const { commonMessages } = await import("../src/lib/i18n/messages/common.ts");
  for (const key of ["footer.postJob", "footer.customerJobs"]) {
    assert.ok(commonMessages.en[key], `en ${key}`);
    assert.ok(commonMessages.tr[key], `tr ${key}`);
  }
});

test("job pages: prices come from plans.ts, never typed into the copy, and there is no rate", () => {
  assert.equal("smallRate" in JOB_VARS, false, "no commission rate to quote");
  assert.equal("bigRate" in JOB_VARS, false, "no commission rate to quote");
  // Plan NAMES are not in the bag: the translation runtime fills
  // {smallPlan}/{bigPlan} in the reader's language (PLAN_NAMES in plans.ts).
  assert.equal("smallPlan" in JOB_VARS, false);
  assert.equal("bigPlan" in JOB_VARS, false);
  assert.equal(translate(jobPagesMessages, "en", "biz.badge"), "Included in Silver and Gold");
  assert.equal(translate(jobPagesMessages, "tr", "biz.badge"), "Gümüş ve Altın planlarına dahil");
  assert.equal(JOB_VARS.smallMonthly, `£${PLANS.small.monthlyMinor / 100}`);
  assert.equal(JOB_VARS.bigAnnual, `£${PLANS.big.annualMinor / 100}`);

  // No literal percentage or pound amount anywhere in the dictionary.
  assert.doesNotMatch(DICT_SOURCE, /\d+\s?%|%\d|£\d/, "a rate or price is hard-coded in jobPages.ts");

  const commissionEn = translate(jobPagesMessages, "en", "biz.plan.commission", JOB_VARS);
  const commissionTr = translate(jobPagesMessages, "tr", "biz.plan.commission", JOB_VARS);
  assert.match(commissionEn, /no commission/i);
  assert.match(commissionTr, /komisyon alınmaz/i);
  assert.doesNotMatch(commissionEn + commissionTr, /\{\w+\}/, "an unfilled placeholder");

  // The pages pass the computed bag and never import a rate themselves.
  assert.match(BUSINESS_PAGE, /biz\.plan\.commission", JOB_VARS/);
});

test("job pages: limits come from plans.ts and jobs.ts, not a local copy", async () => {
  const { JOB_BIDS_PER_MONTH } = await import("../src/lib/plans.ts");
  const jobs = await import("../src/lib/jobs.ts");
  const { JOB_OPEN_DAYS, JOB_MAX_PHOTOS, JOB_COUNTRIES } = await import("../src/lib/marketing/jobPagesCopy.ts");
  assert.equal(JOB_BID_LIMITS.free, JOB_BIDS_PER_MONTH.free);
  assert.equal(JOB_BID_LIMITS.small, JOB_BIDS_PER_MONTH.small);
  assert.equal(JOB_BID_LIMITS.big, JOB_BIDS_PER_MONTH.big);
  assert.equal(JOB_VARS.smallBids, JOB_BIDS_PER_MONTH.small);
  assert.equal(JOB_OPEN_DAYS, jobs.JOB_LIFETIME_DAYS);
  assert.equal(JOB_MAX_PHOTOS, jobs.JOB_MAX_PHOTOS);
  assert.deepEqual(JOB_COUNTRIES, jobs.JOBS_ENABLED_COUNTRIES);
  // Not a typed copy of the numbers.
  assert.doesNotMatch(read("src/lib/marketing/jobPagesCopy.ts"), /small:\s*\d|JOB_OPEN_DAYS = \d|JOB_MAX_PHOTOS = \d/);
  // Turkey: the customer page says jobs are not available there yet.
  if (!JOB_COUNTRIES.includes("TR")) {
    assert.match(jobPagesMessages.en["customer.faq6.a"], /isn’t available in Turkey/);
    assert.match(jobPagesMessages.tr["customer.faq6.a"], /Türkiye’de henüz kullanılamıyor/);
    assert.match(CUSTOMER_PAGE, /\[1, 2, 3, 4, 5, 6\]/);
  }
});

test("job pages: only Silver (small) and Gold (big) can see jobs (owner rule 2026-11)", () => {
  assert.equal(JOB_BID_LIMITS.free, 0);
  assert.equal(JOB_BID_LIMITS.big, null);
  assert.ok(JOB_BID_LIMITS.small > 0);
  assert.equal("trMembership" in JOB_BID_LIMITS, false);
  assert.doesNotMatch(Object.values(jobPagesMessages.en).join(" "), /Turkey membership/);
});

test("job pages: CTAs point at the feature's fixed routes", () => {
  assert.deepEqual(JOB_ROUTES, {
    customerPost: "/customer/jobs/new",
    customerJobs: "/customer/jobs",
    businessJobs: "/dashboard?tab=jobs",
    pricing: "/pricing",
    businessSignUp: "/business/start",
  });
  assert.equal(JOB_PAGE_PATHS.customer, "/post-a-job");
  assert.equal(JOB_PAGE_PATHS.business, "/business/features/customer-jobs");

  for (const route of ["customerPost", "customerJobs"]) {
    assert.match(CUSTOMER_PAGE, new RegExp(`JOB_ROUTES\\.${route}`), `customer page links ${route}`);
  }
  for (const route of ["businessSignUp", "pricing", "businessJobs"]) {
    assert.match(BUSINESS_PAGE, new RegExp(`JOB_ROUTES\\.${route}`), `business page links ${route}`);
  }
  // Every Link on the pages goes through JOB_ROUTES, never a typed path.
  for (const source of [CUSTOMER_PAGE, BUSINESS_PAGE]) {
    assert.doesNotMatch(source, /href="\//, "a hard-coded href");
  }
});

test("job pages: linked from the footer, sitemap and how-it-works", () => {
  const footer = read("src/components/Footer.tsx");
  assert.match(footer, /href="\/post-a-job"/);
  assert.match(footer, /href="\/business\/features\/customer-jobs"/);
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /"\/post-a-job"/);
  assert.match(sitemap, /"\/business\/features\/customer-jobs"/);
  assert.match(read("src/app/how-it-works/page.tsx"), /href="\/post-a-job"/);
});
