// Round 5, G3: saved own keys that this server cannot use - keys of the other
// mode, an encryption key that was lost / rotated without _PREVIOUS, or the
// feature switched off - never advertise card payments. The customer falls
// back to Connect when the business has it, else pays in person, and never
// gets a 500. The owner's Payments tab says when the keys must be entered
// again. Real route handlers, fake database / auth / Stripe.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { encryptSecret, ownCardChargesFromRow, ownKeysUsability, publicKeysStatus } from "../src/lib/businessStripeKeys.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const BIZ = "33333333-3333-4333-8333-333333333333";
const CUSTOMER = "44444444-4444-4444-8444-444444444444";
const KEY = randomBytes(32);
const OTHER_KEY = randomBytes(32);
const RING = { current: KEY, previous: null };

function keysRow({ mode = "test", key = KEY, charges = true } = {}) {
  return {
    business_id: BIZ,
    secret_key_encrypted: encryptSecret(`rk_${mode}_${"B".repeat(24)}`, key, BIZ, "secret_key"),
    publishable_key: `pk_${mode}_${"B".repeat(24)}`,
    stripe_account_id: "acct_ownBBBBBBBBBB",
    account_name: "Lale Nails Ltd",
    account_country: "GB",
    default_currency: "gbp",
    charges_enabled: charges,
    mode,
    key_kind: "restricted",
    secret_key_last4: "BBBB",
    webhook_secret_encrypted: encryptSecret("whsec_abc", key, BIZ, "webhook_secret"),
    webhook_endpoint_id: "we_1",
    last_checked_at: new Date().toISOString(),
    updated_by: BIZ,
  };
}

function businessRow(connect) {
  return {
    id: BIZ,
    business_name: "Lale Nail Bar",
    slug: "lale-nail-bar",
    listing_status: "published",
    trust_state: "verified",
    extra: {},
    settings: {},
    hours: [],
    matching_profile: { country: "GB", services: [] },
    payment_methods: "both",
    stripe_connect_account_id: connect ? "acct_connect999999" : null,
    stripe_connect_account_type: "standard",
    stripe_connect_charges_enabled: connect,
  };
}

function database({ keys, connect }) {
  const fake = (globalThis.__fake = { queries: [], user: null, stripe: null, rpc: () => ({ data: true, error: null }) });
  fake.db = (table, q) => {
    if (table === "business_stripe_keys") return { data: q.single ? keys : keys ? [keys] : [], error: null };
    if (table === "businesses") return { data: q.single ? businessRow(connect) : [businessRow(connect)], error: null };
    if (table === "profiles") return { data: q.single ? { id: CUSTOMER } : [], error: null };
    return { data: q.single ? null : [], error: null };
  };
  return fake;
}

const req = (path, init = {}) => new Request(`http://localhost${path}`, { headers: { "accept-language": "tr", authorization: "Bearer x" }, ...init });

const CASES = [
  { name: "(a) keys of the other mode", keys: () => keysRow({ mode: "live" }), env: () => (process.env.BUSINESS_KEYS_ENCRYPTION_KEY = KEY.toString("base64")) },
  { name: "(b) encryption key lost", keys: () => keysRow({ key: OTHER_KEY }), env: () => (process.env.BUSINESS_KEYS_ENCRYPTION_KEY = KEY.toString("base64")) },
  { name: "(c) feature off with a saved row", keys: () => keysRow(), env: () => delete process.env.BUSINESS_KEYS_ENCRYPTION_KEY },
];

delete process.env.VERCEL_ENV;
delete process.env.STRIPE_SECRET_KEY; // a test site

test("G3 pure: usability is computed (mode, decryptability, feature), not read from the stored flag", () => {
  assert.equal(ownKeysUsability(keysRow(), RING, "test"), "usable");
  assert.equal(ownKeysUsability(keysRow({ mode: "live" }), RING, "test"), "mode_mismatch");
  assert.equal(ownKeysUsability(keysRow({ key: OTHER_KEY }), RING, "test"), "undecryptable");
  assert.equal(ownKeysUsability(keysRow({ key: OTHER_KEY }), { current: KEY, previous: OTHER_KEY }, "test"), "usable", "rotation with _PREVIOUS still works");
  assert.equal(ownKeysUsability(keysRow(), null, "test"), "feature_off");
  assert.equal(ownCardChargesFromRow(keysRow({ key: OTHER_KEY }), RING, "test"), null, "unusable -> Connect decides");
  assert.equal(ownCardChargesFromRow(keysRow({ charges: false }), RING, "test"), false);
  assert.equal(ownCardChargesFromRow(keysRow(), RING, "test"), true);
  const status = publicKeysStatus(keysRow({ key: OTHER_KEY }), "test", true, { usability: "undecryptable" });
  assert.equal(status.needsReentry, true);
  assert.equal(status.usable, false);
});

for (const c of CASES) {
  test(`G3 ${c.name}: no Connect -> the public page shows cash only, the card route answers 409 (never 500)`, async () => {
    c.env();
    const fake = database({ keys: c.keys(), connect: false });
    const { GET } = await import("../src/app/api/businesses/route.ts");
    const page = await (await GET(new Request(`http://localhost/api/businesses?id=${BIZ}`))).json();
    assert.deepEqual((page.business ?? page).paymentMethods, { cash: true, card: false });

    fake.user = { uid: CUSTOMER, email: "c@example.invalid", role: "customer" };
    const { POST } = await import("../src/app/api/payments/booking-intent/route.ts");
    const res = await POST(req("/api/payments/booking-intent", { method: "POST", body: JSON.stringify({ businessId: BIZ, serviceId: "svc", staffId: "s", dateStr: "2030-01-01", time: "10:00" }) }));
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.onlinePaymentsUnavailable, true);
    assert.doesNotMatch(body.error, /owner|enter the keys|Stripe Dashboard/i, "customer wording only");

    const payments = await import("../src/lib/paymentsServer.ts");
    assert.equal(await payments.getVendorPaymentAccount(BIZ), null);
  });

  test(`G3 ${c.name}: with Connect -> card stays on through Connect`, async () => {
    c.env();
    database({ keys: c.keys(), connect: true });
    const { GET } = await import("../src/app/api/businesses/route.ts");
    const page = await (await GET(new Request(`http://localhost/api/businesses?id=${BIZ}`))).json();
    assert.deepEqual((page.business ?? page).paymentMethods, { cash: true, card: true });
    const payments = await import("../src/lib/paymentsServer.ts");
    const vendor = await payments.getVendorPaymentAccount(BIZ);
    assert.equal(vendor.route, "connect");
    assert.equal(vendor.accountId, "acct_connect999999");
  });
}

test("G3 usable keys still win over Connect (control)", async () => {
  process.env.BUSINESS_KEYS_ENCRYPTION_KEY = KEY.toString("base64");
  database({ keys: keysRow(), connect: true });
  const payments = await import("../src/lib/paymentsServer.ts");
  const vendor = await payments.getVendorPaymentAccount(BIZ);
  assert.equal(vendor.route, "own_keys");
  assert.equal(vendor.own.publishableKey, `pk_test_${"B".repeat(24)}`);
});

test("G3 (b) owner: Payments tab says the keys must be entered again; connect-status says not usable", async () => {
  process.env.BUSINESS_KEYS_ENCRYPTION_KEY = KEY.toString("base64");
  const fake = database({ keys: keysRow({ key: OTHER_KEY }), connect: false });
  fake.user = { uid: BIZ, email: "o@example.invalid", role: "business" };
  const ownKeys = await import("../src/app/api/stripe/own-keys/route.ts");
  const body = await (await ownKeys.GET(req("/api/stripe/own-keys"))).json();
  assert.equal(body.status.connected, true);
  assert.equal(body.status.needsReentry, true);
  assert.equal(body.status.usable, false);
  assert.equal(body.status.available, true);
  const status = await import("../src/app/api/stripe/connect-status/route.ts");
  const connect = await (await status.GET(req("/api/stripe/connect-status"))).json();
  assert.deepEqual(connect.ownKeys, { connected: true, usable: false, chargesEnabled: false });

  const ui = read("src/components/OwnStripeKeys.tsx");
  assert.match(ui, /status\.needsReentry && <p role="alert"[^>]*>\{t\("ownKeys\.status\.needsReentry"\)\}/);
  // Round 6 (H4): the line comes from ownKeysChargesLabelKey (status.usable first).
  assert.match(ui, /t\(ownKeysChargesLabelKey\(status\)\)/, "never 'On' for unreadable keys");
  assert.match(read("src/lib/ownKeysChargesLabel.ts"), /if \(status\.needsReentry\) return "ownKeys\.status\.chargesReentry";/);
  assert.match(ui, /!status\.connected \|\| replacing \|\| status\.needsReentry === true/, "the form is shown to paste them again");
  const messages = read("src/lib/i18n/messages/ownStripeKeys.ts");
  assert.match(messages, /"ownKeys\.status\.needsReentry": "Your keys need to be entered again\./);
  assert.match(messages, /"ownKeys\.status\.needsReentry": "Anahtarlarınızı yeniden girmeniz gerekiyor\./);
});
