// Round 5, G1: the r58 code deployed BEFORE migration 0069 behaves like live
// main today. The database below answers every read of the new tables with
// "relation does not exist" and every read naming the new column with
// "column does not exist"; each entry point must still work (no 5xx), offer
// no own keys, and keep Connect / cash exactly as before.
//
// Runs the real route handlers and server modules with in-memory fakes for
// the database, auth and Stripe (tests/helpers/server-hooks.mjs). Own file:
// the "0069 missing" answer is cached per process.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const BIZ = "11111111-1111-4111-8111-111111111111";
const NEW_TABLES = new Set(["business_stripe_keys", "business_stripe_customers", "stripe_setup_requests"]);

function businessRow(extra = {}) {
  return {
    id: BIZ,
    business_name: "Nergis Hair Studio",
    company_name: null,
    slug: "nergis-hair-studio",
    listing_status: "published",
    trust_state: "verified",
    extra: {},
    settings: {},
    hours: [],
    matching_profile: { country: "GB", services: [] },
    payment_methods: "both",
    stripe_connect_account_id: "acct_connect123456",
    stripe_connect_account_type: "standard",
    stripe_connect_charges_enabled: true,
    ...extra,
  };
}

/** A database without migration 0069. */
function pre0069(row = businessRow()) {
  const fake = (globalThis.__fake = { queries: [], user: null, stripe: null, rpc: () => ({ data: true, error: null }) });
  fake.db = (table, q) => {
    if (NEW_TABLES.has(table)) return { data: null, error: { code: "42P01", message: `relation "public.${table}" does not exist` } };
    const text = JSON.stringify([q.columns, q.returning, q.values, q.filters]);
    if (/own_stripe_charges_enabled/.test(text)) {
      return { data: null, error: { code: "42703", message: "column businesses.own_stripe_charges_enabled does not exist" } };
    }
    if (table === "businesses") return { data: q.single ? row : [row], error: null };
    return { data: q.single ? null : [], error: null };
  };
  return fake;
}

const ownColumnOrTableQueries = (fake) =>
  fake.queries.filter((q) => NEW_TABLES.has(q.table) || /own_stripe_charges_enabled/.test(JSON.stringify([q.columns, q.values])));

const req = (path, init = {}) => new Request(`http://localhost${path}`, { headers: { "accept-language": "en", authorization: "Bearer x", ...(init.headers || {}) }, ...init });

process.env.BUSINESS_KEYS_ENCRYPTION_KEY = randomBytes(32).toString("base64");

test("G1 entry points never select the new column (it comes from the keys, via withOwnCardState)", () => {
  for (const file of [
    "src/app/api/businesses/route.ts",
    "src/lib/businessSetupServer.ts",
    "src/app/api/bookings/route.ts",
    "src/app/api/offers/route.ts",
    "src/app/api/stripe/connect-status/route.ts",
    "src/app/api/account/payment-methods/route.ts",
    "src/app/api/payments/booking-intent/route.ts",
    "src/app/api/jobs/route.ts",
    "src/lib/paymentsServer.ts",
  ]) {
    const src = read(file);
    assert.doesNotMatch(src.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ""), /select\([^)]*own_stripe_charges_enabled/, file);
    if (file !== "src/app/api/stripe/connect-status/route.ts") assert.match(src, /withOwnCardState(For)?\(/, file);
  }
});

test("G1 keysStore.read, loadOwnKeys, ownCardStates and getVendorPaymentAccount: no own keys, Connect as before", async () => {
  const fake = pre0069();
  const keys = await import("../src/lib/businessStripeKeysServer.ts");
  assert.equal(await keys.keysStore.read(BIZ), null);
  assert.equal(await keys.loadOwnKeys(BIZ), null);
  assert.equal(await keys.hasOwnKeysRow(BIZ), false);
  assert.equal((await keys.ownCardStates([BIZ])).size, 0);
  assert.deepEqual(await keys.withOwnCardStateFor(BIZ, { a: 1 }), { a: 1, own_stripe_charges_enabled: null });
  assert.equal(await keys.ownKeysSchemaReady(), false);
  assert.equal(await keys.verifyBusinessWebhook(BIZ, "{}", "t=1,v1=x"), null, "business webhook -> 400, not 500");
  const payments = await import("../src/lib/paymentsServer.ts");
  const vendor = await payments.getVendorPaymentAccount(BIZ);
  assert.equal(vendor.route, "connect");
  assert.equal(vendor.accountId, "acct_connect123456");
  assert.equal(vendor.cardEnabled, true);
  assert.ok(fake.queries.length > 0);
});

test("G1 GET /api/businesses (list and one) works: card via Connect, cash business stays cash", async () => {
  const { GET } = await import("../src/app/api/businesses/route.ts");
  let fake = pre0069();
  fake.user = null;
  const list = await GET(new Request("http://localhost/api/businesses"));
  assert.equal(list.status, 200);
  const body = await list.json();
  assert.equal(body.businesses.length, 1);
  assert.deepEqual(body.businesses[0].paymentMethods, { cash: true, card: true });

  fake = pre0069(businessRow({ payment_methods: "cash", stripe_connect_account_id: null, stripe_connect_charges_enabled: false }));
  const one = await GET(new Request(`http://localhost/api/businesses?id=${BIZ}`));
  assert.equal(one.status, 200, "the booking page loads (no 404)");
  const oneBody = await one.json();
  assert.deepEqual((oneBody.business ?? oneBody).paymentMethods, { cash: true, card: false });
  assert.ok(ownColumnOrTableQueries(fake).every((q) => NEW_TABLES.has(q.table)), "only the keys table is asked (and answers 'missing')");
});

test("G1 GET /api/offers works", async () => {
  pre0069();
  const { GET } = await import("../src/app/api/offers/route.ts");
  const res = await GET(new Request("http://localhost/api/offers"));
  assert.equal(res.status, 200);
});

test("G1 owner: business-setup, payment-methods and connect-status work", async () => {
  const fake = pre0069();
  fake.user = { uid: BIZ, email: "o@example.invalid", role: "business" };
  const setup = await import("../src/app/api/account/business-setup/route.ts");
  const setupRes = await setup.GET(req("/api/account/business-setup"));
  assert.ok(setupRes.status < 500, `business-setup ${setupRes.status}`);

  const methods = await import("../src/app/api/account/payment-methods/route.ts");
  const methodsRes = await methods.GET(req("/api/account/payment-methods"));
  assert.equal(methodsRes.status, 200);
  assert.equal((await methodsRes.json()).cardReady, true, "Connect still decides");

  const status = await import("../src/app/api/stripe/connect-status/route.ts");
  const statusRes = await status.GET(req("/api/stripe/connect-status"));
  assert.equal(statusRes.status, 200);
  const statusBody = await statusRes.json();
  assert.equal(statusBody.accountId, "acct_connect123456");
  assert.deepEqual(statusBody.ownKeys, { connected: false, usable: false, chargesEnabled: false });
});

test("G1 Payments tab: 'available soon', no £9 offer; saving is refused before Stripe is called; setup service refused", async () => {
  const fake = pre0069();
  fake.user = { uid: BIZ, email: "o@example.invalid", role: "business" };
  let stripeCalls = 0;
  fake.stripe = new Proxy({}, { get: () => { stripeCalls += 1; throw new Error("platform Stripe must not be called"); } });
  const route = await import("../src/app/api/stripe/own-keys/route.ts");
  const get = await route.GET(req("/api/stripe/own-keys"));
  assert.equal(get.status, 200);
  const body = await get.json();
  assert.equal(body.status.available, false);
  assert.equal(body.status.connected, false);
  assert.equal(body.setupService.offer, false);

  const post = await route.POST(req("/api/stripe/own-keys", { method: "POST", body: JSON.stringify({ secretKey: `rk_test_${"A".repeat(24)}`, publishableKey: `pk_test_${"A".repeat(24)}` }) }));
  assert.equal(post.status, 503);
  assert.equal((await post.json()).code, "not_available");

  const service = await import("../src/app/api/stripe/setup-service/route.ts");
  const svc = await service.POST(req("/api/stripe/setup-service", { method: "POST", body: "{}" }));
  assert.equal(svc.status, 503);
  assert.equal((await svc.json()).code, "unavailable");
  assert.equal(stripeCalls, 0);

  const messages = read("src/lib/i18n/messages/ownStripeKeys.ts");
  assert.match(messages, /"ownKeys\.availableSoon": "Own Stripe keys will be available soon\./);
  assert.match(messages, /"ownKeys\.availableSoon": "Kendi Stripe/);
  assert.match(read("src/components/OwnStripeKeys.tsx"), /!available && <p role="status"[^>]*>\{t\("ownKeys\.availableSoon"\)\}/);
});

test("G1 customer: booking-intent finds the published business (pay in person when cash only) by the missing column", async () => {
  const fake = pre0069(businessRow({ payment_methods: "cash", stripe_connect_account_id: null, stripe_connect_charges_enabled: false }));
  fake.user = { uid: "22222222-2222-4222-8222-222222222222", email: "c@example.invalid", role: "customer" };
  fake.db = ((inner) => (table, q) => (table === "profiles" ? { data: q.single ? { id: fake.user.uid } : [{ id: fake.user.uid }], error: null } : inner(table, q)))(fake.db);
  const { POST } = await import("../src/app/api/payments/booking-intent/route.ts");
  const res = await POST(req("/api/payments/booking-intent", { method: "POST", body: JSON.stringify({ businessId: BIZ, serviceId: "svc", staffId: "staff", dateStr: "2030-01-01", time: "10:00" }) }));
  // A published cash-only business: the business is found (not "not taking
  // bookings") and the customer is sent to pay in person.
  assert.equal(res.status, 409);
  assert.equal((await res.json()).onlinePaymentsUnavailable, true);
});
