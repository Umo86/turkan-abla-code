// Checker (r22 business sign-up): gaps found in review.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextOnboardingState, resumeStep } from "../src/lib/businessOnboarding.ts";
import { decideCountry } from "../src/lib/countryLock.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = 1_764_000_000_000;
const v2 = (done) => ({ schemaVersion: 2, completedStepNames: done, skippedStepNames: [] });

test("posting the last step before 'what you offer' does not finish sign-up; it sends the owner back to it", () => {
  const state = nextOnboardingState(v2(["account", "business"]), "payments", false, NOW);
  assert.equal(state.completed, false);
  assert.equal(state.stepName, "offer");
  assert.equal(resumeStep({ onboarding: state, hasBusinessRow: true }), "offer");
  // Straight to the last step from nothing (no business step) is not a finish either.
  assert.equal(nextOnboardingState(v2(["account"]), "payments", false, NOW).completed, false);
  // Hours is no longer the finish: how customers pay comes after it.
  assert.equal(nextOnboardingState(v2(["account", "business", "offer"]), "hours", true, NOW).completed, false);
});

test("the normal order (where and hours skipped or saved, then payments) still finishes", () => {
  assert.equal(nextOnboardingState(v2(["account", "business", "offer", "hours"]), "payments", false, NOW).completed, true);
  assert.equal(nextOnboardingState(v2(["account", "business", "offer", "where", "hours"]), "payments", false, NOW).completed, true);
  // An old six-step account resumed at hours (its categories came from v1 step 4) goes on to payments.
  const old = nextOnboardingState({ schemaVersion: 1, currentStep: 5 }, "hours", false, NOW);
  assert.equal(old.completed, false);
  assert.equal(nextOnboardingState(old, "payments", false, NOW).completed, true);
});

test("the wizard leaves step 5 only when the server says sign-up is complete", () => {
  const wizard = read("src/components/business-onboarding/BusinessStartWizard.tsx");
  assert.match(wizard, /if \(result\.completed === true\) \{/);
  assert.doesNotMatch(wizard, /result\.completed === true \|\| name === "hours"/);
});

test("a lapsing (retired) Türkiye membership no longer hides or publishes the page", () => {
  const source = read("src/lib/subscriptionsServer.ts");
  assert.doesNotMatch(source, /listing_status/);
});

test("a business account cannot change its country through Settings once one is on record", () => {
  assert.equal(decideCountry("TR", "GB").refused, true);
  assert.equal(decideCountry("GB", "TR").refused, true);
  assert.equal(decideCountry("", "TR").country, "TR");
  const route = read("src/app/api/account/profile/route.ts");
  assert.match(route, /user\.role === "business" \? decideCountry\(user\.profile\.country, body\.country\)/);
  assert.match(route, /if \(!decision\.refused\) patch\.country = decision\.country;/);
});

test("Go live: trust moves to evidence_pending (never verified), and the answer matches what was written", () => {
  const route = read("src/app/api/account/go-live/route.ts");
  assert.match(route, /const nextTrust = trust === "contact_pending" \|\| trust === "pending" \|\| !trust \? "evidence_pending" : trust;/);
  assert.match(route, /trust_state: nextTrust \};/);
  assert.doesNotMatch(route, /trust_state: "verified"/);
});
