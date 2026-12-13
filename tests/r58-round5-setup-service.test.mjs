// Round 5, G9: the £9 "We set up Stripe for you" offer is only shown when it
// can be bought, is refused for cash-only countries in the API too, and can
// never be paid twice. Real handlers; fake database, auth and platform Stripe.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const BIZ = "55555555-5555-4555-8555-555555555555";
process.env.BUSINESS_KEYS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.STRIPE_PRICE_STRIPE_SETUP = "price_setup9abc";
delete process.env.VERCEL_ENV;

function platformStripe({ unitAmount = 900 } = {}) {
  const calls = { prices: 0, created: [], listed: 0, refunds: [] };
  const sessions = [];
  const stripe = {
    prices: { async retrieve(id) { calls.prices += 1; return { id, active: true, type: "one_time", currency: "gbp", unit_amount: unitAmount }; } },
    customers: { async update() { return {}; }, async create() { return { id: "cus_vendor1" }; } },
    checkout: {
      sessions: {
        async create(params) {
          const session = { id: `cs_${sessions.length + 1}`, url: `https://checkout.stripe.test/cs_${sessions.length + 1}`, status: "open", metadata: params.metadata, customer: params.customer };
          sessions.push(session);
          calls.created.push(params);
          return session;
        },
        async list({ customer, status }) {
          calls.listed += 1;
          return { data: sessions.filter((s) => s.customer === customer && s.status === status) };
        },
      },
    },
    refunds: { async create(params, options) { calls.refunds.push({ params, options }); return { id: "re_1" }; } },
  };
  return { stripe, calls, sessions };
}

function setup({ country = "GB", stripe, openRequests = [] } = {}) {
  const fake = (globalThis.__fake = { queries: [], user: { uid: BIZ, email: "o@example.invalid", role: "business" }, stripe: stripe.stripe, rpc: () => ({ data: true, error: null }) });
  fake.db = (table, q) => {
    if (table === "businesses") return { data: q.single ? { id: BIZ, matching_profile: { country }, business_phone: null } : [{ id: BIZ }], error: null };
    if (table === "vendor_subscriptions") return { data: q.single ? { business_id: BIZ, stripe_customer_id: "cus_vendor1" } : [{ business_id: BIZ, stripe_customer_id: "cus_vendor1" }], error: null };
    if (table === "stripe_setup_requests") {
      if (q.op === "select") return { data: q.single ? openRequests[0] ?? null : openRequests, error: null };
      return { data: [{ id: "req_new" }], error: null };
    }
    return { data: q.single ? null : [], error: null };
  };
  return fake;
}

const req = (path, init = {}) => new Request(`http://localhost${path}`, { headers: { authorization: "Bearer x", "accept-language": "en" }, ...init });

test("G9: a wrong Price (e.g. £19) hides the banner; the check is cached", async () => {
  const service = await import("../src/lib/stripeSetupServiceServer.ts");
  const ownKeys = await import("../src/app/api/stripe/own-keys/route.ts");
  service.forgetSetupPriceCheck();
  const wrong = platformStripe({ unitAmount: 1900 });
  setup({ stripe: wrong });
  assert.equal((await (await ownKeys.GET(req("/api/stripe/own-keys"))).json()).setupService.offer, false);
  assert.equal((await (await ownKeys.GET(req("/api/stripe/own-keys"))).json()).setupService.offer, false);
  assert.equal(wrong.calls.prices, 1, "asked Stripe once, then cached");

  service.forgetSetupPriceCheck();
  const right = platformStripe();
  setup({ stripe: right });
  assert.equal((await (await ownKeys.GET(req("/api/stripe/own-keys"))).json()).setupService.offer, true);
  assert.equal((await (await ownKeys.GET(req("/api/stripe/own-keys"))).json()).setupService.offer, true);
  assert.equal(right.calls.prices, 1);
});

test("G9: a Turkey business is not offered the service and the API refuses it before Stripe", async () => {
  const service = await import("../src/lib/stripeSetupServiceServer.ts");
  service.forgetSetupPriceCheck();
  const stripe = platformStripe();
  setup({ country: "TR", stripe });
  const ownKeys = await import("../src/app/api/stripe/own-keys/route.ts");
  assert.equal((await (await ownKeys.GET(req("/api/stripe/own-keys"))).json()).setupService.offer, false);
  const route = await import("../src/app/api/stripe/setup-service/route.ts");
  const res = await route.POST(req("/api/stripe/setup-service", { method: "POST", body: "{}" }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, "business_cash_only");
  assert.equal(stripe.calls.created.length, 0);
});

test("G9: a second start while a £9 Checkout is open returns the SAME session (never two to pay)", async () => {
  const stripe = platformStripe();
  setup({ stripe });
  const route = await import("../src/app/api/stripe/setup-service/route.ts");
  const first = await (await route.POST(req("/api/stripe/setup-service", { method: "POST", body: "{}" }))).json();
  const second = await (await route.POST(req("/api/stripe/setup-service", { method: "POST", body: "{}" }))).json();
  assert.equal(first.url, "https://checkout.stripe.test/cs_1");
  assert.equal(second.url, first.url);
  assert.equal(stripe.calls.created.length, 1);
  // Once it expires (or is paid), a new one can be opened.
  stripe.sessions[0].status = "expired";
  const third = await (await route.POST(req("/api/stripe/setup-service", { method: "POST", body: "{}" }))).json();
  assert.equal(third.url, "https://checkout.stripe.test/cs_2");
});

test("G9: a second PAID set-up (two tabs paid) is refunded and not recorded twice", async () => {
  const stripe = platformStripe();
  const fake = setup({ stripe, openRequests: [{ stripe_session_id: "cs_first" }] });
  const service = await import("../src/lib/stripeSetupServiceServer.ts");
  const session = { id: "cs_second", payment_status: "paid", amount_total: 900, currency: "gbp", payment_intent: "pi_second", metadata: { businessId: BIZ, purpose: "stripe_setup_service" }, customer_details: {} };
  assert.equal(await service.recordSetupPayment(session), false);
  assert.equal(stripe.calls.refunds.length, 1);
  assert.equal(stripe.calls.refunds[0].params.payment_intent, "pi_second");
  assert.equal(stripe.calls.refunds[0].options.idempotencyKey, "stripe-setup-duplicate-refund-cs_second");
  assert.ok(!fake.queries.some((q) => q.table === "stripe_setup_requests" && q.op === "upsert"), "no second request row");

  // A redelivery of the FIRST session is not refunded (same session).
  const again = setup({ stripe, openRequests: [{ stripe_session_id: "cs_first" }] });
  await service.recordSetupPayment({ ...session, id: "cs_first", payment_intent: "pi_first" });
  assert.equal(stripe.calls.refunds.length, 1);
  assert.ok(again.queries.some((q) => q.table === "stripe_setup_requests" && q.op === "upsert"));
});
