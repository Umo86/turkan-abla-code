// Round 5, G2: deleting a business with its OWN Stripe keys refunds its
// customers' paid upcoming deposits and open orders with ITS key and deletes
// the webhook endpoint in its Stripe account BEFORE the login (and with it
// the keys) is deleted. A refund that fails stops the deletion with a clear
// EN/TR message, leaving the keys and the endpoint in place for a retry.
// The real /api/account/delete handler; fake database, auth and Stripe SDK.
import "./helpers/register-server-hooks-fake-stripe.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { encryptSecret } from "../src/lib/businessStripeKeys.ts";
import { settleBusinessBeforeDeletion } from "../src/lib/ownKeysDeletion.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const BIZ = "77777777-7777-4777-8777-777777777777";
const KEY = randomBytes(32);
const SECRET_A = `rk_test_${"A".repeat(24)}`;
process.env.BUSINESS_KEYS_ENCRYPTION_KEY = KEY.toString("base64");
delete process.env.VERCEL_ENV;
delete process.env.STRIPE_SECRET_KEY;

const keysRow = {
  business_id: BIZ,
  secret_key_encrypted: encryptSecret(SECRET_A, KEY, BIZ, "secret_key"),
  publishable_key: `pk_test_${"A".repeat(24)}`,
  stripe_account_id: "acct_ownAAAAAAAAAA",
  charges_enabled: true,
  mode: "test",
  key_kind: "restricted",
  secret_key_last4: "AAAA",
  webhook_secret_encrypted: encryptSecret("whsec_a", KEY, BIZ, "webhook_secret"),
  webhook_endpoint_id: "we_ownA",
  last_checked_at: new Date().toISOString(),
};

/** A world: the business's own Stripe account A, its DB rows, and an event log in order. */
function world({ refundFails = false } = {}) {
  const log = [];
  const state = { keys: { ...keysRow }, userDeleted: false };
  const ownStripe = (key) => ({
    refunds: {
      async create(params, options) {
        log.push({ call: "refund", key, pi: params.payment_intent, amount: params.amount ?? null, idem: options?.idempotencyKey });
        if (refundFails) throw Object.assign(new Error("Stripe is down"), { type: "StripeConnectionError" });
        return { id: `re_${params.payment_intent}`, amount: params.amount ?? 0 };
      },
    },
    webhookEndpoints: { async del(id) { log.push({ call: "webhook.del", key, id }); return { id, deleted: true }; } },
    customers: { async del() { return {}; } },
  });
  const fake = (globalThis.__fake = { queries: [], user: { uid: BIZ, email: "o@example.invalid", role: "business", profile: {} }, rpc: () => ({ data: true, error: null }) });
  fake.stripeByKey = (key) => ownStripe(key);
  fake.stripe = { refunds: { async create() { log.push({ call: "platform-refund" }); return { id: "re_p", amount: 0 }; } }, customers: { async del() { return {}; } } };
  fake.db = (table, q) => {
    if (table === "auth.users") return { error: null };
    if (table === "business_stripe_keys") {
      if (state.userDeleted) return { data: q.single ? null : [], error: null }; // cascaded away
      if (q.op === "delete") {
        log.push({ call: "keys.wipe" });
        state.keys = null;
        return { data: null, error: null };
      }
      return { data: q.single ? state.keys : state.keys ? [state.keys] : [], error: null };
    }
    if (table === "profiles" && q.op === "select") return { data: q.single ? { role: "business", email: "o@example.invalid", stripe_customer_id: null } : [], error: null };
    if (table === "bookings" && q.op === "select" && !state.userDeleted) {
      // Round 7 (c): the payment-in-progress check - this booking is paid, not processing.
      if (q.filters.some(([op, col, val]) => op === "eq" && col === "payment_status" && val === "processing")) return { data: [], error: null };
      return { data: [{ id: "bk1", business_id: BIZ, start_ms: Date.now() + 5 * 864e5, status: "confirmed", payment_status: "paid" }], error: null };
    }
    if (table === "booking_payments" && q.op === "select" && !state.userDeleted) {
      return { data: [{ id: "pay1", business_id: BIZ, kind: "deposit", status: "succeeded", currency: "gbp", gross_minor: 1000, refunded_minor: 0, stripe_payment_intent_id: "pi_dep", stripe_direct_account: "own:acct_ownAAAAAAAAAA", metadata: {} }], error: null };
    }
    if (table === "orders" && q.op === "select" && !state.userDeleted) {
      const row = { id: "ord1", business_id: BIZ, stripe_payment_intent_id: "pi_ord", stripe_direct_account: "own:acct_ownAAAAAAAAAA", extra: {} };
      return { data: q.single ? row : [row], error: null };
    }
    return { data: q.single ? null : [], error: null };
  };
  // Deleting the login cascades the business's rows (keys included).
  const originalDb = fake.db;
  fake.db = (table, q) => {
    if (table === "auth.users") {
      log.push({ call: "user.delete" });
      state.userDeleted = true;
    }
    return originalDb(table, q);
  };
  return { fake, log, state };
}

const req = (lang = "en") => new Request("http://localhost/api/account/delete", { method: "POST", headers: { "accept-language": lang, authorization: "Bearer x" }, body: JSON.stringify({ confirmText: "delete" }) });

test("G2: deposits and open orders are refunded with the business's key, the endpoint deleted, THEN the login", async () => {
  const { log, fake } = world();
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const res = await POST(req());
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  const userDeletedAt = fake.queries.findIndex((q) => q.table === "auth.users");
  assert.ok(userDeletedAt >= 0, "the login was deleted");

  const refunds = log.filter((e) => e.call === "refund");
  assert.deepEqual(refunds.map((e) => [e.key, e.pi]), [[SECRET_A, "pi_dep"], [SECRET_A, "pi_ord"]], "both with key A");
  assert.equal(refunds[0].amount, 1000, "the deposit in full");
  assert.equal(refunds[1].idem, "order-cancel-refund-ord1");
  const wipe = log.findIndex((e) => e.call === "webhook.del");
  assert.deepEqual(log[wipe], { call: "webhook.del", key: SECRET_A, id: "we_ownA" }, "endpoint deleted with key A");
  assert.ok(log.findIndex((e) => e.call === "keys.wipe") > wipe);
  // Everything happened before the login (and the cascade) went.
  const keysQueriesBeforeDelete = fake.queries.slice(0, userDeletedAt).filter((q) => q.table === "business_stripe_keys" && q.op === "delete");
  assert.equal(keysQueriesBeforeDelete.length, 1);
  assert.ok(!log.some((e) => e.call === "platform-refund"), "never the platform key");
});

test("G2: a refund that fails stops the deletion (EN/TR); keys, endpoint and login are kept", async () => {
  for (const [lang, pattern] of [["en", /has not been deleted/], ["tr", /hesabınız silinmedi/]]) {
    const { log, fake } = world({ refundFails: true });
    const { POST } = await import("../src/app/api/account/delete/route.ts");
    const res = await POST(req(lang));
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.code, "own_keys_refund_failed");
    assert.match(body.error, pattern);
    assert.ok(!fake.queries.some((q) => q.table === "auth.users"), "login kept, so the owner can retry");
    assert.ok(!log.some((e) => e.call === "webhook.del" || e.call === "keys.wipe"), "keys and endpoint kept for the retry");
  }
});

test("G2 orchestration: a refund the site cannot make also stops it; no own keys = no wipe", async () => {
  const calls = [];
  const base = {
    hasOwnKeys: async () => true,
    upcomingBookings: async () => [{ id: "b1", startMs: 1, paid: true }, { id: "b2", startMs: 2, paid: true }],
    refundBooking: async (b) => (calls.push(`refund:${b.id}`), { notRefundable: b.id === "b2" ? 1 : 0, refunded: { amountMinor: 1000, currency: "gbp" } }),
    cancelBooking: async (b) => { calls.push(`cancel:${b.id}`); },
    notifyBookingCustomer: async (b) => { calls.push(`mail:${b.id}`); },
    paidOpenOrders: async () => [],
    refundOrder: async () => ({ refundId: "re", amountMinor: 0, currency: "gbp" }),
    cancelOrder: async () => {},
    notifyOrderCustomer: async () => {},
    wipeKeys: async () => (calls.push("wipe"), { removed: true, webhookDeleted: true }),
  };
  const stopped = await settleBusinessBeforeDeletion(base);
  assert.equal(stopped.ok, false);
  assert.deepEqual(stopped.failedBookingIds, ["b2"]);
  assert.deepEqual(calls, ["refund:b1", "cancel:b1", "mail:b1", "refund:b2"], "b2 is never cancelled; nothing wiped");

  calls.length = 0;
  const none = await settleBusinessBeforeDeletion({ ...base, hasOwnKeys: async () => false, upcomingBookings: async () => [] });
  assert.deepEqual(none, { ok: true, cancelledBookingIds: [], refundedBookingIds: [], refundedOrderIds: [], webhookDeleted: false, hadOwnKeys: false });
  assert.ok(!calls.includes("wipe"));
});

test("G2: the route runs the owed check, the billing stop, then the settlement, all before deleteUser", () => {
  const route = read("src/app/api/account/delete/route.ts");
  const owed = route.indexOf("await owedCustomers(user.uid)");
  const billing = route.indexOf("businessBillingStopped(admin, user.uid");
  const settle = route.indexOf("await businessSettled(user.uid)");
  const deleteUser = route.indexOf("admin.auth.admin.deleteUser(user.uid)");
  assert.ok(owed > 0 && owed < billing && billing < settle && settle < deleteUser);
  assert.doesNotMatch(route, /wipeOwnStripeKeys\(/, "no wipe after the cascade any more");
  assert.doesNotMatch(route, /cancelBusinessUpcomingBookings|notifyCancelledCustomers/, "nothing about customers is left for after the cascade");
  const api = read("src/lib/i18n/messages/api.ts");
  assert.equal((api.match(/"account\.ownKeysRefundFailed":/g) || []).length, 2);
});
