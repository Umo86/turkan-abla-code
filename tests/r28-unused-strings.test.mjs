// r28 fix 7: strings orphaned this week are gone from both languages.
// 5 Dec 2026: the owner decided - no commission at all - so the three
// commission-split strings that were kept for that decision are gone too.
import test from "node:test";
import assert from "node:assert/strict";

import { peopleMessages } from "../src/lib/i18n/messages/people.ts";
import { verifyMessages } from "../src/lib/i18n/messages/verify.ts";
import { marketingMessages } from "../src/lib/i18n/messages/marketing.ts";
import { payoutsMessages } from "../src/lib/i18n/messages/payouts.ts";

test("removed from en and tr", () => {
  for (const key of ["location.oddPostcodeGb", "location.oddPostcodeTr"]) {
    assert.equal(key in peopleMessages.en, false, `en ${key}`);
    assert.equal(key in peopleMessages.tr, false, `tr ${key}`);
  }
  for (const key of ["jobs.held.badge", "jobs.held.body", "jobs.savedHeld"]) {
    assert.equal(key in verifyMessages.en, false, `en ${key}`);
    assert.equal(key in verifyMessages.tr, false, `tr ${key}`);
  }
});

test("the commission-split strings are gone (no commission, owner decision 5 Dec 2026)", () => {
  for (const locale of ["en", "tr"]) {
    assert.equal("pricing.value.commissionSplit" in marketingMessages[locale], false, `${locale} pricing.value.commissionSplit`);
    assert.equal("payouts.commission.split" in peopleMessages[locale], false, `${locale} payouts.commission.split`);
    assert.equal("payoutsTab.how.step2.split" in payoutsMessages[locale], false, `${locale} payoutsTab.how.step2.split`);
  }
});
