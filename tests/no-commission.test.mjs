// R38 - no commission, one set of plans everywhere, "How will your customers pay?"
// (owner decision, 5 Dec 2026).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const { ledgerFor, PLATFORM_SHARE_OF_CUSTOMER_PAYMENTS } = await import("../src/lib/onlineCharge.ts");
const { chargeRouting, refundRoutingFor, requestOptionsFor, usesDirectCharges, OWNER_CONTROLLED_ACCOUNT_CONTROLLER } =
  await import("../src/lib/connectRouting.ts");
const {
  choicesForCountry,
  checkPaymentMethodsChoice,
  effectivePaymentMethods,
  backfillPaymentMethods,
  bookingPaymentOptions,
  DEFAULT_PAYMENT_METHODS,
} = await import("../src/lib/paymentMethods.ts");
const { PLANS, PLAN_IDS, priceMinorFor, bookingLimit, staffLimit, canUseStore, PAID_PLAN_TRIAL_MONTHS, trialEndUnix } =
  await import("../src/lib/plans.ts");
const { pricingModelForCountry, pricingModelForMarket } = await import("../src/lib/pricingModel.ts");
const { BUSINESS_STEPS, SKIPPABLE_STEPS, LAST_BUSINESS_STEP } = await import("../src/lib/businessOnboarding.ts");

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------------------
// No application fee anywhere
// ---------------------------------------------------------------------------

test("no source file sets a Stripe application fee", () => {
  const offenders = walk(join(root, "src")).filter((file) =>
    /application_fee_amount\s*:|application_fee_percent\s*:|applicationFeeAmount\s*:/.test(readFileSync(file, "utf8"))
  );
  assert.deepEqual(offenders, []);
});

test("the old commission module is gone", () => {
  assert.throws(() => statSync(join(root, "src/lib/commission.ts")));
});

test("ledgerFor never takes a share, for any tier, channel or plan", () => {
  assert.equal(PLATFORM_SHARE_OF_CUSTOMER_PAYMENTS, 0);
  for (const tier of ["new", "repeat"]) {
    for (const channel of ["marketplace", "widget", "direct"]) {
      for (const plan of PLAN_IDS) {
        for (const gross of [0, 500, 4250, 123456]) {
          const l = ledgerFor(gross, tier, channel, plan);
          assert.equal(l.rate, 0);
          assert.equal(l.commissionMinor, 0);
          assert.equal(l.vendorNetMinor, gross);
        }
      }
    }
  }
});

test("charge routing: owner-controlled accounts take direct charges, legacy Express gets everything transferred", () => {
  const direct = chargeRouting("acct_123456", "standard");
  assert.equal(direct.directAccount, "acct_123456");
  assert.deepEqual(direct.requestOptions, { stripeAccount: "acct_123456" });
  assert.equal(JSON.stringify(direct).includes("application_fee"), false);

  const legacy = chargeRouting("acct_654321", "express");
  assert.equal(legacy.directAccount, null);
  assert.equal(legacy.intentData.transfer_data.destination, "acct_654321");
  assert.equal("amount" in legacy.intentData.transfer_data, false, "the whole charge is transferred");
  assert.equal(JSON.stringify(legacy).includes("application_fee"), false);

  assert.equal(usesDirectCharges("standard"), true);
  assert.equal(usesDirectCharges("express"), false);
  assert.deepEqual(requestOptionsFor(null), {});
  assert.deepEqual(refundRoutingFor("acct_123456"), {});
  assert.deepEqual(refundRoutingFor(null), { reverse_transfer: true, refund_application_fee: true });
});

test("new Connect accounts are owner-controlled: the business pays its own Stripe fees", () => {
  assert.equal(OWNER_CONTROLLED_ACCOUNT_CONTROLLER.fees.payer, "account");
  assert.equal(OWNER_CONTROLLED_ACCOUNT_CONTROLLER.stripe_dashboard.type, "full");
  const route = read("src/app/api/stripe/create-connect-account/route.ts");
  assert.match(route, /OWNER_CONTROLLED_ACCOUNT_CONTROLLER/);
  assert.doesNotMatch(route, /type:\s*["']express["']/);
  assert.match(route, /stripe_connect_account_type/);
});

test("the webhook handles events from connected accounts", () => {
  const hook = read("src/app/api/stripe/webhook/route.ts");
  assert.match(hook, /event\.account/);
  assert.match(hook, /dispatchConnected/);
});

// ---------------------------------------------------------------------------
// Plans identical in every market
// ---------------------------------------------------------------------------

test("plans: Bronze free, Silver £20/£200, Gold £35/£300", () => {
  assert.deepEqual(PLAN_IDS, ["free", "small", "big"]);
  assert.equal(priceMinorFor("free", "monthly"), 0);
  assert.equal(priceMinorFor("small", "monthly"), 2000);
  assert.equal(priceMinorFor("small", "annual"), 20000);
  assert.equal(priceMinorFor("big", "monthly"), 3500);
  assert.equal(priceMinorFor("big", "annual"), 30000);
  assert.equal(bookingLimit("free"), 50);
  assert.equal(staffLimit("free"), 5);
  assert.equal(canUseStore("free"), false);
  for (const plan of PLAN_IDS) assert.equal("commission" in PLANS[plan], false);
});

test("the same plans and GBP prices in the UK, Europe and Turkey", () => {
  const models = ["GB", "EU", "TR"].map((m) => pricingModelForMarket(m));
  for (const model of models) {
    assert.deepEqual([...model.planIds], ["free", "small", "big"]);
    assert.equal(model.billingCurrency, "GBP");
    assert.equal("membership" in model, false);
  }
  for (const country of ["GB", "DE", "FR", "TR"]) {
    assert.deepEqual([...pricingModelForCountry(country).planIds], PLAN_IDS);
  }
  // Turkey keeps its true fact: no Stripe for Turkish businesses.
  assert.equal(pricingModelForCountry("TR").onlinePayments, false);
  assert.equal(pricingModelForCountry("GB").onlinePayments, true);
});

test("the Turkey membership route is gone", () => {
  assert.throws(() => statSync(join(root, "src/app/api/subscription/tr-base/route.ts")));
});

test("Silver and Gold come with a 2-month free trial", () => {
  assert.equal(PAID_PLAN_TRIAL_MONTHS, 2);
  const start = Date.UTC(2026, 11, 5, 12, 0, 0);
  assert.equal(trialEndUnix(start), Math.floor(Date.UTC(2027, 1, 5, 12, 0, 0) / 1000));
  const server = read("src/lib/subscriptionsServer.ts");
  assert.match(server, /trial_end/);
  assert.match(server, /hadPlanSubscriptionBefore/);
});

// ---------------------------------------------------------------------------
// "How will your customers pay?"
// ---------------------------------------------------------------------------

test("payment-method choices by country: Turkey is cash only", () => {
  assert.equal(DEFAULT_PAYMENT_METHODS, "cash");
  assert.deepEqual(choicesForCountry("GB"), ["cash", "card", "both"]);
  assert.deepEqual(choicesForCountry("DE"), ["cash", "card", "both"]);
  assert.deepEqual(choicesForCountry("TR"), ["cash"]);
  assert.deepEqual(checkPaymentMethodsChoice("card", "TR"), { ok: false, code: "card_unavailable" });
  assert.deepEqual(checkPaymentMethodsChoice("both", "TR"), { ok: false, code: "card_unavailable" });
  assert.deepEqual(checkPaymentMethodsChoice("cash", "TR"), { ok: true, value: "cash" });
  assert.deepEqual(checkPaymentMethodsChoice("bitcoin", "GB"), { ok: false, code: "invalid" });
});

test("effective methods: card needs a ready Stripe account; card-only falls back to the salon", () => {
  assert.deepEqual(effectivePaymentMethods({ choice: "both", country: "GB", chargesEnabled: true }), {
    choice: "both", cash: true, card: true, cardPending: false,
  });
  assert.deepEqual(effectivePaymentMethods({ choice: "card", country: "GB", chargesEnabled: true }), {
    choice: "card", cash: false, card: true, cardPending: false,
  });
  assert.deepEqual(effectivePaymentMethods({ choice: "card", country: "GB", chargesEnabled: false }), {
    choice: "card", cash: true, card: false, cardPending: true,
  });
  assert.deepEqual(effectivePaymentMethods({ choice: "both", country: "TR", chargesEnabled: true }), {
    choice: "both", cash: true, card: false, cardPending: false,
  });
  assert.equal(effectivePaymentMethods({ choice: "cash", country: "GB", chargesEnabled: true }).card, false);
});

test("backfill rule matches the migration", () => {
  assert.equal(backfillPaymentMethods({ accountId: "acct_1", chargesEnabled: true }), "both");
  assert.equal(backfillPaymentMethods({ accountId: "acct_1", chargesEnabled: false }), "cash");
  assert.equal(backfillPaymentMethods({ accountId: null, chargesEnabled: true }), "cash");
});

const deposit = { type: "percent", percent: 20, amountMinor: 0, allowCashBalance: true };
const none = { type: "none", percent: 0, amountMinor: 0, allowCashBalance: false };
const opts = (methods, dep, priceMinor = 4000) =>
  bookingPaymentOptions({ methods, deposit: dep, priceMinor, currency: "gbp", cashBalanceAllowedByPlan: true }).paths;

test("booking checkout respects the business's payment methods", () => {
  const cash = { cash: true, card: false };
  const card = { cash: false, card: true };
  const both = { cash: true, card: true };
  // Cash only: pay at the salon; deposits never apply.
  assert.deepEqual(opts(cash, none), ["salon"]);
  assert.deepEqual(opts(cash, deposit), ["salon"]);
  // Card enabled + deposit: the deposit is required.
  assert.deepEqual(opts(card, deposit), ["deposit"]);
  assert.deepEqual(opts(both, deposit), ["deposit"]);
  // No deposit: card only pays in full; both lets the customer choose.
  assert.deepEqual(opts(card, none), ["full"]);
  assert.deepEqual(opts(both, none), ["full", "salon"]);
  // Below the online minimum the card path is not offered.
  assert.deepEqual(opts(both, none, 300), ["salon"]);
});

test("booking routes enforce the payment path on the server", () => {
  const intent = read("src/app/api/payments/booking-intent/route.ts");
  assert.match(intent, /bookingPaymentOptions/);
  const bookings = read("src/app/api/bookings/route.ts");
  assert.match(bookings, /bookingPaymentOptions/);
  assert.match(bookings, /payment\.cardRequired/);
  const settings = read("src/app/api/account/payment-methods/route.ts");
  assert.match(settings, /checkPaymentMethodsChoice/);
});

test("no-show fees and deposits only charge when card is enabled", () => {
  const payments = read("src/lib/paymentsServer.ts");
  assert.match(payments, /effectivePaymentMethods/);
});

test("onboarding ends with the payments question, which cannot be skipped", () => {
  assert.equal(LAST_BUSINESS_STEP, "payments");
  assert.ok(BUSINESS_STEPS.includes("payments"));
  assert.equal(SKIPPABLE_STEPS.includes("payments"), false);
});

// ---------------------------------------------------------------------------
// Migration 0064
// ---------------------------------------------------------------------------

test("migration 0064 is idempotent and backfills as agreed", () => {
  const sql = read("supabase/migrations/0064_payment_methods.sql");
  assert.match(sql, /payment_methods/);
  assert.match(sql, /'cash'/);
  assert.match(sql, /'both'/);
  assert.match(sql, /stripe_connect_charges_enabled/);
  assert.match(sql, /stripe_connect_account_type/);
  assert.match(sql, /stripe_direct_account/);
  assert.match(sql, /tr_monthly/);
  assert.match(sql, /if not exists|information_schema\.columns/i);
  assert.match(sql, /revoke\s+(insert|update)/i);
  assert.match(sql, /token_fresh/);
  assert.doesNotMatch(sql, /\bdrop\s+table\b/i);
  assert.doesNotMatch(sql, /\bdelete\s+from\b/i);
});

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

test("headline: No commission. Ever. / Komisyon yok.", () => {
  const files = readdirSync(join(root, "src/lib/i18n/messages")).map((f) => read(`src/lib/i18n/messages/${f}`)).join("\n");
  assert.match(files, /"No commission\. Ever\."/);
  assert.match(files, /"Komisyon yok\. Hiçbir zaman\."/);
});

test("help links: WhatsApp message in both languages, support email", () => {
  const pm = read("src/lib/i18n/messages/paymentMethods.ts");
  assert.match(pm, /help setting up payments for my business/);
  assert.match(pm, /pm\.help\.waMessage/);
  const lib = read("src/lib/paymentMethods.ts");
  assert.match(lib, /support@turkanabla\.com/);
});
