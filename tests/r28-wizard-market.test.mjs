// r28 fix 12d: the business wizard pre-selects no market in either language;
// "Create account" asks for it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { businessOnboardingMessages } from "../src/lib/i18n/messages/businessOnboarding.ts";

const wizard = readFileSync(fileURLToPath(new URL("../src/components/business-onboarding/BusinessStartWizard.tsx", import.meta.url)), "utf8");

test("no language-based default, and a missing market is a field error", () => {
  assert.doesNotMatch(wizard, /locale === "en" \? \{ \.\.\.current, market: "GB"/);
  assert.match(wizard, /market: "",/);
  assert.match(wizard, /if \(!accountCountry\(account\)\) out\.country = "required";/);
  assert.ok(businessOnboardingMessages.en["fe.country"] && businessOnboardingMessages.tr["fe.country"]);
});
