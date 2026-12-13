// r28 fix 6: limits named in copy come from the constant in code, in both
// languages, with the same token names - never typed into the string.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { makeT } from "../src/lib/i18n/t.ts";
import { crmMessages } from "../src/lib/i18n/messages/crm.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";
import { adminStatsMessages } from "../src/lib/i18n/messages/adminStats.ts";
import { quietDealsMessages } from "../src/lib/i18n/messages/quietDeals.ts";
import { EMAIL_PER_MONTH, PLANS } from "../src/lib/plans.ts";
import { MAX_FUTURE_BOOKINGS_PER_CUSTOMER } from "../src/lib/bookingRules.ts";
import { LEGACY_TR_MEMBERSHIP_MONTHLY_MINOR } from "../src/lib/billingCatalogue.ts";
import { MAX_OFF_PEAK_RULES } from "../src/lib/offPeakDiscounts.ts";
import { mergeQuietRules } from "../src/lib/quietHours.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, "utf8");

const CASES = [
  { messages: crmMessages, key: "credits.noAllowance", tokens: ["smallEmails", "bigEmails"] },
  { messages: apiMessages, key: "offers.notOnThisPlan", tokens: ["smallOffers"] },
  { messages: apiMessages, key: "bookings.tooManyFutureBookings", tokens: ["max"] },
  { messages: adminStatsMessages, key: "stats.mrr.trMembers", tokens: ["price"] },
  { messages: quietDealsMessages, key: "insight.tooMany", tokens: ["max"] },
];

test("each string carries its tokens in EN and TR, and no digit of its own", () => {
  for (const { messages, key, tokens } of CASES) {
    for (const locale of ["en", "tr"]) {
      const text = messages[locale][key];
      assert.equal(typeof text, "string", `${locale} ${key}`);
      for (const token of tokens) assert.ok(text.includes(`{${token}}`), `${locale} ${key} {${token}}`);
      assert.ok(!/\d/.test(text.replace(/\{\w+\}/g, "")), `${locale} ${key} still types a number: ${text}`);
    }
  }
});

test("filled from the real constants (and the values the copy used to type)", () => {
  assert.deepEqual([EMAIL_PER_MONTH.small, EMAIL_PER_MONTH.big], [500, 2000]);
  assert.equal(PLANS.small.offersPerMonth, 5);
  assert.equal(MAX_FUTURE_BOOKINGS_PER_CUSTOMER, 3);
  assert.equal(LEGACY_TR_MEMBERSHIP_MONTHLY_MINOR / 100, 40);
  assert.equal(MAX_OFF_PEAK_RULES, 10);
  const en = makeT(crmMessages, "en");
  const tr = makeT(crmMessages, "tr");
  assert.match(en("credits.noAllowance", { smallEmails: "500", bigEmails: "2,000" }), /includes 500 a month and Gold 2,000\.$/);
  assert.match(tr("credits.noAllowance", { smallEmails: "500", bigEmails: "2.000" }), /ayda 500, Altın planında 2\.000 e-posta dahildir\.$/);
  assert.match(makeT(apiMessages, "tr")("bookings.tooManyFutureBookings", { max: 3 }), /^Bu işletmede zaten 3 yaklaşan randevunuz var\./);
  assert.match(makeT(quietDealsMessages, "tr")("insight.tooMany", { max: 10 }), /^Zaten 10 sakin saat indiriminiz var\./);
  assert.match(makeT(adminStatsMessages, "tr")("stats.mrr.trMembers", { count: 2, price: "40" }), /aylık 40 GBP/);
  assert.match(makeT(apiMessages, "en")("offers.notOnThisPlan", { smallOffers: 5 }), /up to 5 offers a month/);
});

test("the call sites pass the constants", () => {
  assert.match(read("src/components/crm/CreditsPanel.tsx"), /"credits\.noAllowance", \{ smallEmails: n\(EMAIL_PER_MONTH\.small\), bigEmails: n\(EMAIL_PER_MONTH\.big\) \}/);
  const offers = read("src/lib/offersServer.ts");
  assert.equal(offers.match(/"offers\.notOnThisPlan", \{ smallOffers: PLANS\.small\.offersPerMonth \?\? 0 \}/g)?.length, 2);
  for (const file of ["src/app/api/bookings/route.ts", "src/app/api/payments/booking-intent/route.ts"]) {
    assert.match(read(file), /t\("bookings\.tooManyFutureBookings", \{ max: MAX_FUTURE_BOOKINGS_PER_CUSTOMER \}\)/, file);
  }
  assert.match(read("src/app/gs/components/OverviewTab.tsx"), /price: formatNumber\(locale, LEGACY_TR_MEMBERSHIP_MONTHLY_MINOR \/ 100\)/);
  assert.match(read("src/components/QuietHoursInsight.tsx"), /t\("insight\.tooMany", \{ max: MAX_OFF_PEAK_RULES \}\)/);
  // The 10 itself now has one home: the merge and the API both read it.
  assert.match(read("src/lib/quietHours.ts"), /maxRules = MAX_OFF_PEAK_RULES/);
  assert.match(read("src/app/api/account/business-profile/route.ts"), /value\.slice\(0, MAX_OFF_PEAK_RULES\)/);
  const rule = (index) => ({ id: `r${index}`, label: "x", discountPercent: 10, days: ["Monday"], startTime: "09:00", endTime: "10:00" });
  const full = Array.from({ length: MAX_OFF_PEAK_RULES }, (_, index) => rule(index));
  assert.equal(mergeQuietRules(full, [{ day: "Tuesday", startMinutes: 600, endMinutes: 660 }], 10, "Quiet"), null);
});
