// r28 fix 5: "Post a job" is offered only where customer jobs exist. One rule
// (src/lib/jobs.ts: jobsEnabledIn + isJobsDisabledCity, combined by
// jobsOfferedTo) decides every customer entry point.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { JOBS_ENABLED_COUNTRIES, jobsEnabledIn, jobsOfferedTo } from "../src/lib/jobs.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, "utf8");

test("jobsOfferedTo is the existing rule, nothing more", () => {
  // 5 Dec 2026: job requests are open in every country, Turkey included.
  assert.ok(JOBS_ENABLED_COUNTRIES.includes("TR"));
  assert.equal(jobsOfferedTo({ country: "TR" }), true);
  assert.equal(jobsOfferedTo({ country: "tr " }), true);
  assert.equal(jobsOfferedTo({ country: "GB", city: "Istanbul" }), true, "a Turkish city");
  assert.equal(jobsOfferedTo({ country: "XX" }), false, "not a country");
  assert.equal(jobsOfferedTo({ country: "GB", city: "London" }), true);
  assert.equal(jobsOfferedTo({ country: "DE" }), jobsEnabledIn("DE"));
  for (const code of JOBS_ENABLED_COUNTRIES) assert.equal(jobsOfferedTo({ country: code }), true, code);
  assert.equal(jobsOfferedTo({}), true, "unknown country: offered (the form lists open markets only)");
});

test("onboarding finish: no 'Post a job' for Turkey; 'Find an appointment' stays the action", () => {
  const finish = read("src/components/onboarding/OnboardingFinish.tsx");
  assert.match(finish, /const showPostJob = Boolean\(country\) && jobsOfferedTo\(\{ country, city \}\) && !jobReturn;/);
  assert.match(finish, /\{showPostJob && \(\s*<Link\s+href="\/customer\/jobs\/new"/);
  assert.match(finish, /t\("finish\.cta\.find"\)/);
  assert.ok(!/jobsEnabledIn\(/.test(finish), "only the shared rule");
});

test("dashboard card, discover empty state and My jobs read the same rule", () => {
  const cta = read("src/components/jobs/PostJobCta.tsx");
  assert.match(cta, /if \(!jobsOfferedTo\(\{ country \}\)\) return null;/);
  assert.match(cta, /if \(!jobsOfferedTo\(\{ city \}\)\) return null;/);
  const list = read("src/components/jobs/CustomerJobs.tsx");
  assert.match(list, /const canPost = jobsOfferedTo\(\{ country: country \?\? savedCountry \}\);/);
  assert.match(list, /\{canPost \? \([\s\S]*?t\("jobs\.cta\.post"\)[\s\S]*?\) : \(\s*<BrowseLink small \/>/);
  assert.match(list, /t\(canPost \? "jobs\.list\.empty\.body" : "jobs\.list\.empty\.bodyUnavailable"\)/);
  assert.match(read("src/app/customer/dashboard/page.tsx"), /<CustomerJobsList country=\{profile\.recommendation_preferences\?\.country \?\? null\} \/>/);
});

test("the new strings exist in both languages", async () => {
  const { jobsMessages } = await import("../src/lib/i18n/messages/jobs.ts");
  for (const key of ["jobs.list.empty.bodyUnavailable", "jobs.cta.browse"]) {
    assert.ok(jobsMessages.en[key], `en ${key}`);
    assert.ok(jobsMessages.tr[key], `tr ${key}`);
    assert.notEqual(jobsMessages.en[key], jobsMessages.tr[key]);
  }
});
