// r58: a business's OWN Stripe keys - encryption, key checks with a fake
// Stripe, connect/replace/disconnect, precedence, what the browser may see,
// and per-business webhook signatures.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import Stripe from "stripe";

import {
  BUSINESS_WEBHOOK_EVENTS,
  OwnKeysError,
  PROBE_PARAM,
  REQUIRED_PERMISSIONS,
  SecretDecryptError,
  accountFragment,
  checkPastedKeys,
  choosePaymentRoute,
  classifyStripeError,
  connectOwnKeys,
  decryptSecret,
  disconnectOwnKeys,
  encryptSecret,
  evaluateAccount,
  keyRingFromEnv,
  looksEncrypted,
  parseEncryptionKey,
  permissionLabel,
  publicKeysStatus,
  redactSecrets,
  siteStripeMode,
} from "../src/lib/businessStripeKeys.ts";
import {
  isOwnKeysLedger,
  ownKeysAccountOf,
  ownKeysChargeRouting,
  ownKeysLedger,
  refundRoutingFor,
  requestOptionsFor,
} from "../src/lib/connectRouting.ts";
import { cardChargesEnabledForRow, effectivePaymentMethodsForRow } from "../src/lib/paymentMethods.ts";

const BIZ = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const KEY = randomBytes(32);
const RING = { current: KEY, previous: null };

// Realistic shapes (not real keys): same account fragment for the pair.
const FRAG = "1AbCdEfGhIjKlMnO";
const SK_LIVE = `sk_live_5${FRAG}secretpartXYZ0123456789abcdefghijklmnop`;
const RK_LIVE = `rk_live_5${FRAG}restrictedpartXYZ0123456789abcdefghijkl`;
const PK_LIVE = `pk_live_5${FRAG}publishablepartXYZ0123456789abcdefghijk`;
const RK_TEST = `rk_test_5${FRAG}restrictedpartXYZ0123456789abcdefghijkl`;
const PK_TEST = `pk_test_5${FRAG}publishablepartXYZ0123456789abcdefghijk`;
const PK_LIVE_OTHER = `pk_live_51ZzZzZzZzZzZzZzZzpublishablepartXYZ0123456789abcd`;
const SECRET_SHAPES = /\b(sk|rk)_(live|test)_|whsec_|v1:[A-Za-z0-9_-]{16}:/;

// ---------------------------------------------------------------------------
// Encryption
// ---------------------------------------------------------------------------

test("encryption: round trip, random IV each time, versioned format", () => {
  const a = encryptSecret(RK_LIVE, KEY, BIZ, "secret_key");
  const b = encryptSecret(RK_LIVE, KEY, BIZ, "secret_key");
  assert.notEqual(a, b, "a fresh IV per value");
  assert.match(a, /^v1:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]+$/);
  assert.ok(looksEncrypted(a));
  assert.ok(!a.includes(RK_LIVE) && !a.includes("rk_live"), "no plaintext in the stored value");
  assert.equal(decryptSecret(a, RING, BIZ, "secret_key"), RK_LIVE);
});

test("encryption: tampering, the wrong business, field or key are all refused", () => {
  const stored = encryptSecret(RK_LIVE, KEY, BIZ, "secret_key");
  const [v, iv, tag, ct] = stored.split(":");
  const flip = (text) => {
    const bytes = Buffer.from(text, "base64url");
    bytes[0] ^= 1;
    return bytes.toString("base64url");
  };
  for (const bad of [
    `${v}:${iv}:${tag}:${flip(ct)}`,
    `${v}:${iv}:${flip(tag)}:${ct}`,
    `${v}:${flip(iv)}:${tag}:${ct}`,
    `v2:${iv}:${tag}:${ct}`,
    RK_LIVE,
    "",
    null,
  ]) {
    assert.throws(() => decryptSecret(bad, RING, BIZ, "secret_key"), SecretDecryptError);
  }
  assert.throws(() => decryptSecret(stored, RING, OTHER, "secret_key"), SecretDecryptError, "bound to the business");
  assert.throws(() => decryptSecret(stored, RING, BIZ, "webhook_secret"), SecretDecryptError, "bound to the column");
  assert.throws(() => decryptSecret(stored, { current: randomBytes(32), previous: null }, BIZ, "secret_key"), SecretDecryptError);
  // The error says nothing about the value.
  try {
    decryptSecret(`${v}:${iv}:${tag}:${flip(ct)}`, RING, BIZ, "secret_key");
  } catch (error) {
    assert.ok(!SECRET_SHAPES.test(error.message));
  }
});

test("encryption: rotation - the previous key still opens old values", () => {
  const old = randomBytes(32);
  const stored = encryptSecret(RK_LIVE, old, BIZ, "secret_key");
  assert.equal(decryptSecret(stored, { current: randomBytes(32), previous: old }, BIZ, "secret_key"), RK_LIVE);
});

test("encryption key: exactly 32 bytes of base64, else the feature is off", () => {
  assert.equal(parseEncryptionKey(randomBytes(32).toString("base64"))?.length, 32);
  assert.equal(parseEncryptionKey(randomBytes(16).toString("base64")), null);
  assert.equal(parseEncryptionKey(""), null);
  assert.equal(parseEncryptionKey(undefined), null);
  assert.equal(parseEncryptionKey("REPLACE_WITH_SOMETHING"), null);
  assert.equal(keyRingFromEnv({}), null);
  assert.ok(keyRingFromEnv({ BUSINESS_KEYS_ENCRYPTION_KEY: randomBytes(32).toString("base64") }));
});

// ---------------------------------------------------------------------------
// Pasted keys and the site's mode
// ---------------------------------------------------------------------------

test("site mode: production is live, previews and local are test", () => {
  assert.equal(siteStripeMode({ VERCEL_ENV: "production" }), "live");
  assert.equal(siteStripeMode({ VERCEL_ENV: "preview", STRIPE_SECRET_KEY: "sk_live_x" }), "test");
  assert.equal(siteStripeMode({ STRIPE_SECRET_KEY: "sk_test_x" }), "test");
  assert.equal(siteStripeMode({ STRIPE_SECRET_KEY: "sk_live_x" }), "live");
  assert.equal(siteStripeMode({}), "test");
});

test("key validation: every refusal has its own code", () => {
  const live = (secretKey, publishableKey) => checkPastedKeys({ secretKey, publishableKey, siteMode: "live" });
  assert.deepEqual(live("", PK_LIVE), { ok: false, code: "secret_missing" });
  assert.deepEqual(live(PK_LIVE, PK_LIVE), { ok: false, code: "secret_is_publishable" });
  assert.deepEqual(live("hello", PK_LIVE), { ok: false, code: "secret_format" });
  assert.deepEqual(live("whsec_abcdefghijklmnopqrstuvwxyz", PK_LIVE), { ok: false, code: "secret_format" });
  assert.deepEqual(live(RK_LIVE, ""), { ok: false, code: "publishable_missing" });
  assert.deepEqual(live(RK_LIVE, SK_LIVE), { ok: false, code: "publishable_is_secret" });
  assert.deepEqual(live(RK_LIVE, "pk_nope"), { ok: false, code: "publishable_format" });
  assert.deepEqual(live(RK_LIVE, PK_TEST), { ok: false, code: "mode_mismatch" });
  assert.deepEqual(live(RK_TEST, PK_TEST), { ok: false, code: "test_key_on_live_site" });
  assert.deepEqual(checkPastedKeys({ secretKey: RK_LIVE, publishableKey: PK_LIVE, siteMode: "test" }), { ok: false, code: "live_key_on_test_site" });
  assert.deepEqual(live(RK_LIVE, PK_LIVE_OTHER), { ok: false, code: "keys_different_accounts" });
  const ok = live(`  ${RK_LIVE}  `, PK_LIVE);
  assert.equal(ok.ok, true);
  assert.equal(ok.kind, "restricted");
  assert.equal(ok.mode, "live");
  assert.equal(ok.secretKey, RK_LIVE, "trimmed");
  assert.equal(live(SK_LIVE, PK_LIVE).kind, "secret");
  assert.equal(checkPastedKeys({ secretKey: RK_TEST, publishableKey: PK_TEST, siteMode: "test" }).ok, true);
  assert.equal(accountFragment(RK_LIVE), accountFragment(PK_LIVE));
  assert.equal(accountFragment("sk_live_abc"), null, "old-format keys are not judged");
});

test("account checks: charges, country, currency, cash-only business", () => {
  const good = { id: "acct_1AbC", charges_enabled: true, country: "GB", default_currency: "gbp" };
  assert.equal(evaluateAccount(good, "GB"), null);
  assert.equal(evaluateAccount({ ...good, charges_enabled: false }, "GB"), "charges_disabled");
  assert.equal(evaluateAccount({ ...good, country: "US", default_currency: "usd" }, "GB"), "country_not_supported");
  assert.equal(evaluateAccount({ ...good, default_currency: "eur" }, "GB"), "currency_mismatch");
  assert.equal(evaluateAccount({ ...good, country: "DE", default_currency: "eur" }, "DE"), null);
  assert.equal(evaluateAccount(good, "TR"), "business_cash_only", "Turkey stays cash only");
});

test("Stripe errors become codes - never Stripe's text", () => {
  const perm = classifyStripeError(
    { type: "StripePermissionError", statusCode: 403, message: "The provided key 'rk_live_***1234' does not have the required permissions. Having the 'rak_refund_write' permission would allow this request to continue." },
    "Refunds: Write"
  );
  assert.ok(perm instanceof OwnKeysError);
  assert.equal(perm.code, "missing_permission");
  assert.equal(perm.permission, "Charges: Write");
  assert.equal(classifyStripeError({ statusCode: 403, message: "no detail" }, "Refunds: Write").permission, "Refunds: Write");
  assert.equal(classifyStripeError({ type: "StripeAuthenticationError", statusCode: 401 }, "x").code, "key_invalid");
  assert.equal(classifyStripeError({ type: "StripeInvalidRequestError", statusCode: 400 }, "x"), "permitted");
  // A 404 on a probe is never a pass (the endpoint was not found).
  assert.equal(classifyStripeError({ type: "StripeInvalidRequestError", statusCode: 404 }, "x").code, "stripe_unreachable");
  assert.equal(classifyStripeError({ type: "StripeConnectionError" }, "x").code, "stripe_unreachable");
  assert.equal(classifyStripeError(new Error("ECONNRESET"), "x").code, "stripe_unreachable");
  assert.equal(permissionLabel("rak_payment_intent_write"), "Payment Intent: Write");
  assert.ok(!SECRET_SHAPES.test(perm.message));
});

// ---------------------------------------------------------------------------
// A fake Stripe for the key checks and the webhook endpoint
// ---------------------------------------------------------------------------

const stripeError = (type, statusCode, message = "") => Object.assign(new Error(message), { type, statusCode });

function fakeStripe({ account = {}, missing = new Set(), auth = false, down = false, webhookFails = false, delFails = false } = {}) {
  const state = { created: [], deleted: [], probes: [], endpoints: 0 };
  const guard = (label) => {
    state.probes.push(label);
    if (down) throw stripeError("StripeConnectionError", 0, "socket hang up");
    if (auth) throw stripeError("StripeAuthenticationError", 401, "Invalid API Key provided: rk_live_****abcd");
    if (missing.has(label)) throw stripeError("StripePermissionError", 403, `Having the '${label}' permission would allow this request to continue.`);
  };
  const probeCreate = (label) => async (params) => {
    guard(label);
    assert.ok(PROBE_PARAM in params, `${label}: a write check only ever sends the probe parameter`);
    throw stripeError("StripeInvalidRequestError", 400, `Received unknown parameter: ${PROBE_PARAM}`);
  };
  const probeList = (label) => async () => {
    guard(label);
    return { data: [] };
  };
  const stripe = {
    accounts: {
      async retrieve() {
        guard("rak_account_read");
        return { id: "acct_1AbCdEfGhIjKlMnO", charges_enabled: true, country: "GB", default_currency: "gbp", settings: { dashboard: { display_name: "Ayşe's Salon" } }, ...account };
      },
    },
    paymentIntents: { create: probeCreate("rak_payment_intent_write") },
    setupIntents: { create: probeCreate("rak_setup_intent_write") },
    customers: { create: probeCreate("rak_customer_write") },
    paymentMethods: { list: probeList("rak_payment_method_read") },
    charges: { list: probeList("rak_charge_read") },
    refunds: { create: probeCreate("rak_refund_write") },
    checkout: { sessions: { create: probeCreate("rak_checkout_session_write") } },
    coupons: { create: probeCreate("rak_coupon_write") },
    events: { list: probeList("rak_event_read") },
    webhookEndpoints: {
      async create(params) {
        guard("rak_webhook_write");
        if (webhookFails) throw stripeError("StripeInvalidRequestError", 400, "Invalid URL: must be publicly accessible");
        state.endpoints += 1;
        const endpoint = { id: `we_${state.endpoints}`, secret: `whsec_secret${state.endpoints}abcdef`, params };
        state.created.push(endpoint);
        return endpoint;
      },
      async del(id) {
        if (delFails) throw stripeError("StripeConnectionError", 0, "down");
        state.deleted.push(id);
        return { id, deleted: true };
      },
    },
  };
  return { stripe, state };
}

function memoryStore(initial = null) {
  const rows = new Map();
  if (initial) rows.set(initial.business_id, initial);
  return {
    rows,
    async read(id) { return rows.get(id) ?? null; },
    async write(row) { rows.set(row.business_id, { ...row }); },
    async remove(id) { rows.delete(id); },
  };
}

function deps({ fake, store, siteMode = "live", ring = RING, byKey } = {}) {
  return {
    ring,
    siteMode,
    store,
    webhookUrl: `https://turkanabla.com/api/stripe/business-webhook/${BIZ}`,
    makeStripe: (secret) => (byKey ? byKey(secret) : fake.stripe),
  };
}

const input = (over = {}) => ({ businessId: BIZ, businessCountry: "GB", secretKey: RK_LIVE, publishableKey: PK_LIVE, actorId: BIZ, ...over });

test("connect: checks with Stripe, creates the webhook, stores only ciphertext, returns only public status", async () => {
  const fake = fakeStripe();
  const store = memoryStore();
  const status = await connectOwnKeys(deps({ fake, store }), input());
  const row = store.rows.get(BIZ);

  // Stored: encrypted secrets, nothing in plain text.
  assert.ok(looksEncrypted(row.secret_key_encrypted));
  assert.ok(looksEncrypted(row.webhook_secret_encrypted));
  assert.ok(!JSON.stringify(row).includes(RK_LIVE), "no plaintext secret key at rest");
  assert.ok(!JSON.stringify(row).includes("whsec_"), "no plaintext webhook secret at rest");
  assert.equal(decryptSecret(row.secret_key_encrypted, RING, BIZ, "secret_key"), RK_LIVE);
  assert.equal(decryptSecret(row.webhook_secret_encrypted, RING, BIZ, "webhook_secret"), "whsec_secret1abcdef");
  assert.equal(row.secret_key_last4, RK_LIVE.slice(-4));
  assert.equal(row.mode, "live");
  assert.equal(row.key_kind, "restricted");
  assert.equal(row.stripe_account_id, "acct_1AbCdEfGhIjKlMnO");
  assert.equal(row.publishable_key, PK_LIVE);

  // The webhook: our per-business URL, exactly the events the payment code handles.
  const endpoint = fake.state.created[0];
  assert.equal(endpoint.params.url, `https://turkanabla.com/api/stripe/business-webhook/${BIZ}`);
  assert.deepEqual(endpoint.params.enabled_events, [...BUSINESS_WEBHOOK_EVENTS]);

  // Every permission was checked, nothing was created (probes are refused).
  for (const rak of ["rak_payment_intent_write", "rak_setup_intent_write", "rak_customer_write", "rak_refund_write", "rak_checkout_session_write", "rak_coupon_write", "rak_event_read", "rak_charge_read", "rak_payment_method_read"]) {
    assert.ok(fake.state.probes.includes(rak), rak);
  }

  assert.deepEqual(status, {
    connected: true, featureOn: true, mode: "live", keyKind: "restricted", last4: RK_LIVE.slice(-4),
    accountId: "acct_1AbCdEfGhIjKlMnO", accountName: "Ayşe's Salon", chargesEnabled: true, webhookOk: true, modeMismatch: false, needsReentry: false, usable: true, available: true, siteMode: "live",
  });
  assert.ok(!SECRET_SHAPES.test(JSON.stringify(status)), "the answer carries no secret");
});

test("connect: refusals - feature off, missing permission (named), wrong account, unreachable", async () => {
  const store = memoryStore();
  await assert.rejects(connectOwnKeys(deps({ fake: fakeStripe(), store, ring: null }), input()), (e) => e.code === "feature_off");
  await assert.rejects(
    connectOwnKeys(deps({ fake: fakeStripe({ missing: new Set(["rak_refund_write"]) }), store }), input()),
    (e) => e.code === "missing_permission" && e.permission === "Charges: Write"
  );
  await assert.rejects(
    connectOwnKeys(deps({ fake: fakeStripe({ missing: new Set(["rak_webhook_write"]) }), store }), input()),
    (e) => e.code === "missing_permission" && /Webhook/.test(e.permission)
  );
  await assert.rejects(connectOwnKeys(deps({ fake: fakeStripe({ auth: true }), store }), input()), (e) => e.code === "key_invalid");
  await assert.rejects(connectOwnKeys(deps({ fake: fakeStripe({ down: true }), store }), input()), (e) => e.code === "stripe_unreachable");
  await assert.rejects(connectOwnKeys(deps({ fake: fakeStripe({ account: { country: "US", default_currency: "usd" } }), store }), input()), (e) => e.code === "country_not_supported");
  await assert.rejects(connectOwnKeys(deps({ fake: fakeStripe({ account: { charges_enabled: false } }), store }), input()), (e) => e.code === "charges_disabled");
  await assert.rejects(connectOwnKeys(deps({ fake: fakeStripe({ webhookFails: true }), store }), input()), (e) => e.code === "webhook_failed");
  await assert.rejects(connectOwnKeys(deps({ fake: fakeStripe(), store }), input({ secretKey: RK_TEST, publishableKey: PK_TEST })), (e) => e.code === "test_key_on_live_site");
  await assert.rejects(connectOwnKeys(deps({ fake: fakeStripe(), store }), input({ businessCountry: "TR" })), (e) => e.code === "business_cash_only");
  assert.equal(store.rows.size, 0, "nothing stored on any refusal");
});

test("connect: a failed save leaves no endpoint behind", async () => {
  const fake = fakeStripe();
  const store = memoryStore();
  store.write = async () => { throw new Error("db down"); };
  await assert.rejects(connectOwnKeys(deps({ fake, store }), input()));
  assert.deepEqual(fake.state.deleted, ["we_1"]);
});

test("replace: the old endpoint is deleted with the OLD key, the new values replace the old", async () => {
  const oldFake = fakeStripe();
  const store = memoryStore();
  await connectOwnKeys(deps({ fake: oldFake, store }), input());
  const newFake = fakeStripe();
  newFake.state.endpoints = 5;
  const NEW_RK = RK_LIVE.replace(/l$/, "Q");
  const byKey = (secret) => (secret === RK_LIVE ? oldFake.stripe : newFake.stripe);
  await connectOwnKeys(deps({ store, byKey }), input({ secretKey: NEW_RK }));
  assert.deepEqual(oldFake.state.deleted, ["we_1"], "old endpoint removed via the old key");
  const row = store.rows.get(BIZ);
  assert.equal(row.webhook_endpoint_id, "we_6");
  assert.equal(decryptSecret(row.secret_key_encrypted, RING, BIZ, "secret_key"), NEW_RK);
});

test("disconnect wipes every stored value and deletes the endpoint (best effort)", async () => {
  const fake = fakeStripe();
  const store = memoryStore();
  await connectOwnKeys(deps({ fake, store }), input());
  const result = await disconnectOwnKeys({ ring: RING, makeStripe: () => fake.stripe, store }, BIZ);
  assert.deepEqual(result, { removed: true, webhookDeleted: true });
  assert.equal(store.rows.size, 0);
  assert.deepEqual(fake.state.deleted, ["we_1"]);

  // Stripe down, key revoked or the encryption key gone: the values are wiped anyway.
  for (const variant of [{ ring: RING, fake: fakeStripe({ delFails: true }) }, { ring: null, fake: fakeStripe() }]) {
    const again = memoryStore();
    await connectOwnKeys(deps({ fake: fakeStripe(), store: again }), input());
    const outcome = await disconnectOwnKeys({ ring: variant.ring, makeStripe: () => variant.fake.stripe, store: again }, BIZ);
    assert.deepEqual(outcome, { removed: true, webhookDeleted: false });
    assert.equal(again.rows.size, 0);
  }
  assert.deepEqual(await disconnectOwnKeys({ ring: RING, makeStripe: () => fake.stripe, store: memoryStore() }, BIZ), { removed: false, webhookDeleted: false });
});

test("public status is an allow-list: no secret can leave, even from a polluted row", () => {
  const polluted = {
    business_id: BIZ,
    secret_key_encrypted: encryptSecret(RK_LIVE, KEY, BIZ, "secret_key"),
    publishable_key: PK_LIVE,
    stripe_account_id: "acct_1AbCdEfGhIjKlMnO",
    account_name: "Salon",
    account_country: "GB",
    default_currency: "gbp",
    charges_enabled: true,
    mode: "live",
    key_kind: "restricted",
    secret_key_last4: "sk_l", // anything 4 long - never more
    webhook_secret_encrypted: encryptSecret("whsec_x123", KEY, BIZ, "webhook_secret"),
    webhook_endpoint_id: "we_1",
    last_checked_at: new Date().toISOString(),
    updated_by: BIZ,
    extra_secret: RK_LIVE,
  };
  const status = publicKeysStatus(polluted, "live", true);
  const text = JSON.stringify(status);
  assert.ok(!SECRET_SHAPES.test(text), text);
  assert.ok(!text.includes(PK_LIVE), "not even the publishable key is needed in the panel");
  assert.equal(status.last4, null, "a last4 that is not 4 alphanumerics is dropped");
  assert.deepEqual(Object.keys(status).sort(), ["accountId", "accountName", "available", "chargesEnabled", "connected", "featureOn", "keyKind", "last4", "mode", "modeMismatch", "needsReentry", "siteMode", "usable", "webhookOk"]);
  assert.equal(publicKeysStatus({ ...polluted, mode: "test" }, "live", true).modeMismatch, true);
  assert.equal(publicKeysStatus(null, "live", false).connected, false);
});

test("redaction masks anything shaped like a secret", () => {
  const text = redactSecrets(`key ${RK_LIVE} hook whsec_abc123 stored ${encryptSecret("x", KEY, BIZ, "secret_key")}`);
  assert.ok(!text.includes(RK_LIVE) && !text.includes("whsec_abc123"));
});

// ---------------------------------------------------------------------------
// Precedence: own keys > Connect > cash
// ---------------------------------------------------------------------------

test("precedence: own keys > Connect > cash only", () => {
  const own = { present: true, featureOn: true, mode: "live", siteMode: "live" };
  assert.equal(choosePaymentRoute({ ownKeys: own, connect: { accountId: "acct_x" } }), "own_keys");
  assert.equal(choosePaymentRoute({ ownKeys: own, connect: null }), "own_keys");
  assert.equal(choosePaymentRoute({ ownKeys: null, connect: { accountId: "acct_x" } }), "connect");
  assert.equal(choosePaymentRoute({ ownKeys: null, connect: { accountId: null } }), "cash");
  // Saved keys that cannot be used here fall back - never a half-working own route.
  assert.equal(choosePaymentRoute({ ownKeys: { ...own, featureOn: false }, connect: { accountId: "acct_x" } }), "connect");
  assert.equal(choosePaymentRoute({ ownKeys: { ...own, mode: "test" }, connect: { accountId: "acct_x" } }), "connect", "test keys on the live site are ignored");
  assert.equal(choosePaymentRoute({ ownKeys: { ...own, featureOn: false }, connect: null }), "cash");
});

test("precedence on the business row: own_stripe_charges_enabled wins over Connect when set", () => {
  const base = { payment_methods: "both", matching_profile: { country: "GB" } };
  assert.equal(cardChargesEnabledForRow({ stripe_connect_charges_enabled: true, own_stripe_charges_enabled: null }), true);
  assert.equal(cardChargesEnabledForRow({ stripe_connect_charges_enabled: true, own_stripe_charges_enabled: false }), false);
  assert.equal(cardChargesEnabledForRow({ stripe_connect_charges_enabled: false, own_stripe_charges_enabled: true }), true);
  assert.equal(effectivePaymentMethodsForRow({ ...base, own_stripe_charges_enabled: true }).card, true);
  assert.equal(effectivePaymentMethodsForRow({ ...base, matching_profile: { country: "TR" }, own_stripe_charges_enabled: true }).card, false, "Turkey stays cash only");
});

test("ledger: own-keys charges are recorded as own:acct_ and never routed through Connect", () => {
  const routing = ownKeysChargeRouting("acct_1AbC");
  assert.deepEqual(routing, { directAccount: "own:acct_1AbC", intentData: {}, requestOptions: {} });
  assert.equal(ownKeysLedger("acct_1AbC"), "own:acct_1AbC");
  assert.ok(isOwnKeysLedger("own:acct_1AbC"));
  assert.ok(!isOwnKeysLedger("acct_1AbC"));
  assert.ok(!isOwnKeysLedger("own:acct_1AbC;drop"));
  assert.equal(ownKeysAccountOf("own:acct_1AbC"), "acct_1AbC");
  assert.deepEqual(requestOptionsFor("own:acct_1AbC"), {}, "no Stripe-Account header for an own-keys charge");
  assert.deepEqual(refundRoutingFor("own:acct_1AbC"), {}, "a plain refund, no transfer reversal");
  assert.deepEqual(requestOptionsFor("acct_1AbC"), { stripeAccount: "acct_1AbC" }, "Connect unchanged");
  assert.deepEqual(refundRoutingFor(null), { reverse_transfer: true, refund_application_fee: true }, "legacy unchanged");
});

test("the restricted-key list covers every call the payment code makes", () => {
  const names = REQUIRED_PERMISSIONS.map((p) => `${p.resource}:${p.access}`);
  for (const needed of [
    "PaymentIntents:Write", "SetupIntents:Write", "Customers:Write", "PaymentMethods:Read", "Charges:Write",
    "Checkout Sessions:Write", "Coupons:Write", "Events:Read", "Webhook Endpoints:Write", "Account:Read",
  ]) {
    assert.ok(names.includes(needed), needed);
  }
  // And the webhook asks for exactly what the shared handler acts on.
  assert.deepEqual([...BUSINESS_WEBHOOK_EVENTS].sort(), [
    "account.updated", "charge.refund.updated", "charge.refunded",
    "checkout.session.async_payment_failed", "checkout.session.async_payment_succeeded", "checkout.session.completed", "checkout.session.expired",
    "payment_intent.canceled", "payment_intent.payment_failed", "payment_intent.processing", "payment_intent.succeeded",
  ]);
});

// ---------------------------------------------------------------------------
// Per-business webhook signatures
// ---------------------------------------------------------------------------

test("webhook signatures: verified with THAT business's (decrypted) secret only", () => {
  const secretA = "whsec_businessAsecret0123456789";
  const secretB = "whsec_businessBsecret0123456789";
  const storedA = encryptSecret(secretA, KEY, BIZ, "webhook_secret");
  const storedB = encryptSecret(secretB, KEY, OTHER, "webhook_secret");
  const payload = JSON.stringify({ id: "evt_1", object: "event", type: "payment_intent.succeeded", data: { object: { id: "pi_1" } } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: secretA });

  const event = Stripe.webhooks.constructEvent(payload, header, decryptSecret(storedA, RING, BIZ, "webhook_secret"));
  assert.equal(event.id, "evt_1");
  assert.throws(() => Stripe.webhooks.constructEvent(payload, header, decryptSecret(storedB, RING, OTHER, "webhook_secret")), "another business's secret fails");
  assert.throws(() => decryptSecret(storedB, RING, BIZ, "webhook_secret"), SecretDecryptError, "a secret cannot be read under another business");
  assert.throws(() => Stripe.webhooks.constructEvent(payload.replace("pi_1", "pi_2"), header, secretA), "a changed body fails");
});

test("round 5 G7: a save that fails after the endpoint is created deletes that endpoint; a read failure creates nothing", async () => {
  // The database write fails after the endpoint exists.
  let fake = fakeStripe();
  const failingWrite = { ...memoryStore(), async write() { throw new Error("Could not save the payment keys."); } };
  await assert.rejects(connectOwnKeys(deps({ fake, store: failingWrite }), input()), /Could not save/);
  assert.equal(fake.state.created.length, 1);
  assert.deepEqual(fake.state.deleted, [fake.state.created[0].id], "the new endpoint is removed again");

  // Reading the keys it replaces fails (e.g. migration 0069 missing): nothing is created in Stripe.
  fake = fakeStripe();
  const failingRead = { ...memoryStore(), async read() { throw new Error("Could not read the saved payment keys."); } };
  await assert.rejects(connectOwnKeys(deps({ fake, store: failingRead }), input()), /Could not read/);
  assert.equal(fake.state.created.length, 0);

  // Encryption itself fails after the endpoint exists: removed too.
  fake = fakeStripe();
  const badRing = { current: Buffer.alloc(16), previous: null };
  await assert.rejects(connectOwnKeys(deps({ fake, store: memoryStore(), ring: badRing }), input()));
  assert.deepEqual(fake.state.deleted, fake.state.created.map((endpoint) => endpoint.id));
});
