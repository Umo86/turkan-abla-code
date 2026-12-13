// Round 6, H1 / H2 / N3 / N5: deleting a business account.
// - H1: a customer owed money the site cannot refund (paid with the
//   business's own Stripe keys that are gone or unusable, or a refund already
//   recorded as owed) STOPS the deletion before anything changes, with an
//   EN/TR message giving how many customers are owed.
// - H2: each upcoming booking / open order is settled fully (refund ->
//   cancel -> email) before the next; a failure leaves no half-done state and
//   the retry continues with the rest.
// - N3: customers with upcoming bookings are emailed BEFORE the login (and
//   the cascade) goes, with refund wording when they were refunded.
// - N5: the unused-sales warning leaves out gift cards whose order the
//   deletion refunds.
// The real /api/account/delete handler; fake database, auth, Stripe SDK, Resend.
import "./helpers/register-server-hooks-fake-stripe.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { encryptSecret } from "../src/lib/businessStripeKeys.ts";
import { owedCustomerCount, settleBusinessBeforeDeletion } from "../src/lib/ownKeysDeletion.ts";
import { withManualRefundDue, withManualRefundResolved } from "../src/lib/manualRefund.ts";

const BIZ = "99999999-9999-4999-8999-999999999991";
const KEY = randomBytes(32);
const SECRET_B = `rk_test_${"B".repeat(24)}`;
const ACCT = "acct_ownBBBBBBBBBB";
process.env.BUSINESS_KEYS_ENCRYPTION_KEY = KEY.toString("base64");
delete process.env.VERCEL_ENV;
delete process.env.STRIPE_SECRET_KEY;

const keysRow = (mode = "test") => ({
  business_id: BIZ,
  secret_key_encrypted: encryptSecret(SECRET_B, KEY, BIZ, "secret_key"),
  publishable_key: `pk_test_${"B".repeat(24)}`,
  stripe_account_id: ACCT,
  charges_enabled: true,
  mode,
  key_kind: "restricted",
  secret_key_last4: "BBBB",
  webhook_secret_encrypted: encryptSecret("whsec_b", KEY, BIZ, "webhook_secret"),
  webhook_endpoint_id: "we_ownB",
  last_checked_at: new Date().toISOString(),
});

const future = Date.now() + 5 * 864e5;
const booking = (id, extra = {}) => ({
  id, business_id: BIZ, start_ms: future, status: "confirmed", payment_status: "paid", currency: "gbp",
  customer_id: `cust-${id}`, customer_email: `${id}@example.invalid`, customer_name: `Customer ${id}`,
  business_name: "Menekse Nail Bar", service_name: "Gel nails", staff_name: "", date_str: "2026-12-20", time_str: "12:00", ...extra,
});
const payment = (id, bookingId, ledger, extra = {}) => ({
  id, booking_id: bookingId, business_id: BIZ, kind: "deposit", status: "succeeded", currency: "gbp", gross_minor: 1000, refunded_minor: 0,
  stripe_payment_intent_id: `pi_${bookingId}`, stripe_direct_account: ledger, metadata: {}, ...extra,
});

/**
 * A stateful world. Bookings, payments and orders change as the handler
 * writes; deleting the login cascades everything away (as in production).
 */
function world({ keys = keysRow(), bookings = [], payments = [], orders = [], giftCards = [], failRefundPI = new Set() } = {}) {
  const log = [];
  const state = { keys, bookings: bookings.map((b) => ({ ...b })), payments: payments.map((p) => ({ ...p })), orders: orders.map((o) => ({ ...o })), giftCards, userDeleted: false };
  const filt = (q, col) => q.filters.find((f) => f[1] === col);
  const matches = (row, q) =>
    q.filters.every(([op, col, val]) => {
      if (col.includes("->")) return true;
      if (op === "eq") return String(row[col]) === String(val);
      if (op === "in") return val.map(String).includes(String(row[col]));
      if (op === "gt") return Number(row[col]) > Number(val);
      return true;
    });
  const refund = (key) => ({
    async create(params, options) {
      log.push({ call: "refund", key, pi: params.payment_intent, amount: params.amount ?? null, idem: options?.idempotencyKey });
      if (failRefundPI.has(params.payment_intent)) throw Object.assign(new Error("card_declined"), { type: "StripeCardError" });
      return { id: `re_${params.payment_intent}`, amount: params.amount ?? 2500, currency: "gbp" };
    },
    async retrieve() { throw new Error("not in this fake"); },
  });
  const fake = (globalThis.__fake = { queries: [], user: { uid: BIZ, email: "o@example.invalid", role: "business", profile: {} }, rpc: () => ({ data: true, error: null }) });
  fake.stripeByKey = (key) => ({ refunds: refund(key), webhookEndpoints: { async del(id) { log.push({ call: "webhook.del", key, id }); return { id, deleted: true }; } }, customers: { async del() { return {}; } } });
  fake.stripe = { refunds: refund("platform"), customers: { async del() { return {}; } }, subscriptions: { async list() { log.push({ call: "subscriptions.list" }); return { data: [], has_more: false }; } } };
  fake.resend = { emails: { async send(msg) { log.push({ call: "email", to: msg.to[0], intro: msg.react?.props?.intro ?? null, text: msg.text ?? null }); return { id: "em" }; } } };
  fake.db = (table, q) => {
    if (table === "auth.users") {
      log.push({ call: "user.delete" });
      state.userDeleted = true;
      state.bookings = []; state.payments = []; state.orders = []; state.keys = null; // the cascade
      return { error: null };
    }
    const one = (row) => ({ data: q.single ? row ?? null : row ? [row] : [], error: null });
    if (table === "business_stripe_keys") {
      if (q.op === "delete") { log.push({ call: "keys.wipe" }); state.keys = null; return { data: null, error: null }; }
      return one(state.keys);
    }
    if (table === "profiles" && q.op === "select") {
      const id = filt(q, "id")?.[2];
      if (id === BIZ) return { data: q.single ? { role: "business", email: "o@example.invalid", stripe_customer_id: null, extra: { locale: "en" } } : [], error: null };
      return { data: q.single ? { email: `${id}@example.invalid`, extra: { locale: "en" } } : [], error: null };
    }
    if (table === "businesses" && q.op === "select") return { data: q.single ? { business_name: "Menekse Nail Bar", extra: {}, settings: { locale: "en" }, matching_profile: {} } : [], error: null };
    if (table === "bookings") {
      if (q.op === "update") {
        for (const row of state.bookings.filter((r) => matches(r, q))) Object.assign(row, q.values);
        if (q.values.status === "cancelled") log.push({ call: "booking.cancel", id: filt(q, "id")?.[2] });
        return { data: [], error: null };
      }
      const rows = state.bookings.filter((r) => matches(r, q));
      return { data: q.single ? rows[0] ?? null : rows, error: null };
    }
    if (table === "booking_payments") {
      if (q.op === "update") { for (const row of state.payments.filter((r) => matches(r, q))) Object.assign(row, q.values); return { data: [], error: null }; }
      const manualQuery = q.filters.some((f) => f[1] === "metadata->manualRefundDue");
      const rows = state.payments.filter((r) => matches(r, q) && (!manualQuery || r.metadata?.manualRefundDue));
      return { data: rows, error: null };
    }
    if (table === "orders") {
      if (q.op === "update") {
        for (const row of state.orders.filter((r) => matches(r, q))) Object.assign(row, q.values);
        log.push({ call: "order.cancel", id: filt(q, "id")?.[2] });
        return { data: [], error: null };
      }
      return { data: state.orders.filter((r) => matches(r, q)), error: null };
    }
    if (table === "gift_cards") {
      if (q.op === "update") { log.push({ call: "giftcards.suspend", order: filt(q, "order_id")?.[2] }); return { data: [], error: null }; }
      return { data: state.giftCards, error: null };
    }
    return { data: q.single ? null : [], error: null };
  };
  return { fake, log, state };
}

const req = (lang = "en") => new Request("http://localhost/api/account/delete", { method: "POST", headers: { "accept-language": lang, authorization: "Bearer x" }, body: JSON.stringify({ confirmText: "delete" }) });
const OWN = `own:${ACCT}`;
// Everything but the request's own rate-limit counter.
const writes = (fake) => fake.queries.filter((q) => q.table !== "rpc:increment_rate_limit" && (["update", "delete", "insert", "upsert"].includes(q.op) || q.table === "auth.users" || q.op === "rpc"));

test("H1: keys removed + a paid upcoming deposit -> 409 refunds_owed (EN/TR), nothing changed anywhere", async () => {
  for (const [lang, pattern] of [["en", /has not been deleted: 1 customer\(s\) paid you online.*Mark as refunded.*enter your Stripe keys again/], ["tr", /Hesabınız silinmedi: çevrimiçi ödeme yapan 1 müşteriniz iade bekliyor.*İade edildi olarak işaretle.*yeniden girin/]]) {
    const { fake, log, state } = world({ keys: null, bookings: [booking("bk1")], payments: [payment("pay1", "bk1", OWN)] });
    const { POST } = await import("../src/app/api/account/delete/route.ts");
    const res = await POST(req(lang));
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, "refunds_owed");
    assert.equal(body.owedCustomers, 1);
    assert.match(body.error, pattern);
    assert.deepEqual(writes(fake), [], "nothing written, no login deleted");
    assert.deepEqual(log, [], "no Stripe call (not even the billing stop), no email");
    assert.equal(state.payments.length, 1, "the payment row that needs the refund is still there");
  }
});

test("H1: keys present but not usable here (other mode) also stop it; customers are counted once each", async () => {
  const { fake } = world({
    keys: keysRow("live"),
    bookings: [booking("bk1"), booking("bk2", { customer_id: "cust-bk1" })],
    payments: [payment("pay1", "bk1", OWN), payment("pay2", "bk2", OWN)],
    orders: [{ id: "ord1", business_id: BIZ, customer_id: "cust-x", payment_status: "paid", order_status: "processing", stripe_payment_intent_id: "pi_ord1", stripe_direct_account: OWN, quote: { totalMinor: 2500, currency: "GBP" }, extra: {} }],
  });
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const res = await POST(req());
  assert.equal(res.status, 409);
  assert.equal((await res.json()).owedCustomers, 2, "bk1 and bk2 are one customer; the order another");
  assert.deepEqual(writes(fake), []);
});

test("H1: a refund already recorded as owed stops the deletion until it is marked refunded", async () => {
  const owedMeta = withManualRefundDue({}, { amountMinor: 1000, currency: "gbp", at: "x", cancelledBy: "business" });
  const cancelled = booking("bk9", { status: "cancelled", start_ms: Date.now() - 864e5 });
  let { fake } = world({ keys: null, bookings: [cancelled], payments: [payment("pay9", "bk9", OWN, { metadata: owedMeta })] });
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  let res = await POST(req());
  assert.equal(res.status, 409);
  assert.equal((await res.json()).owedCustomers, 1);
  assert.deepEqual(writes(fake), []);

  ({ fake } = world({ keys: null, bookings: [cancelled], payments: [payment("pay9", "bk9", OWN, { metadata: withManualRefundResolved(owedMeta, BIZ) })] }));
  res = await POST(req());
  assert.equal(res.status, 200, "marked refunded: the deletion goes ahead");
});

test("H1 control: a Connect deposit with no own keys is refunded by the site, cancelled and the customer told - then deletion", async () => {
  const { log } = world({ keys: null, bookings: [booking("bk1")], payments: [payment("pay1", "bk1", "acct_connect123456")] });
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const res = await POST(req());
  assert.equal(res.status, 200);
  const calls = log.map((e) => e.call);
  assert.deepEqual(calls.filter((c) => c !== "subscriptions.list"), ["refund", "booking.cancel", "email", "user.delete"]);
  assert.equal(log.find((e) => e.call === "refund").key, "platform");
  assert.match(log.find((e) => e.call === "email").intro, /£10 you paid online has been refunded to your card/);
});

test("H2: a failed refund stops at that booking - the one before is refunded, cancelled AND told; nothing after is touched; the retry finishes", async () => {
  const order = { id: "ord1", business_id: BIZ, customer_id: "cust-o", payment_status: "paid", order_status: "processing", stripe_payment_intent_id: "pi_ord1", stripe_direct_account: OWN, quote: {}, extra: {} };
  const w = world({ bookings: [booking("bk1"), booking("bk2")], payments: [payment("pay1", "bk1", OWN), payment("pay2", "bk2", OWN)], orders: [order], failRefundPI: new Set(["pi_bk2"]) });
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const res = await POST(req());
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.code, "own_keys_refund_failed");
  assert.match(body.error, /Customers we did refund have had their booking or order cancelled and have been told/);
  const seq = w.log.filter((e) => e.call !== "subscriptions.list").map((e) => (e.call === "refund" ? `refund:${e.pi}` : e.call === "booking.cancel" ? `cancel:${e.id}` : e.call === "email" ? `email:${e.to}` : e.call));
  assert.deepEqual(seq, ["refund:pi_bk1", "cancel:bk1", "email:bk1@example.invalid", "refund:pi_bk2"]);
  assert.match(w.log.find((e) => e.call === "email").intro, /refunded to your card/);
  assert.equal(w.state.bookings.find((b) => b.id === "bk1").status, "cancelled");
  assert.equal(w.state.bookings.find((b) => b.id === "bk2").status, "confirmed", "not refunded -> not cancelled");
  assert.equal(w.state.orders[0].order_status, "processing", "the order is not touched");
  assert.ok(!w.log.some((e) => ["webhook.del", "keys.wipe", "user.delete"].includes(e.call)), "keys, endpoint and login kept");

  // Retry once Stripe accepts: bk1 is no longer upcoming; bk2 and the order are settled, then the deletion.
  const failSet = new Set();
  const retry = world({ bookings: w.state.bookings, payments: w.state.payments, orders: w.state.orders, failRefundPI: failSet });
  const res2 = await POST(req());
  assert.equal(res2.status, 200);
  const seq2 = retry.log.filter((e) => e.call !== "subscriptions.list").map((e) => (e.call === "refund" ? `refund:${e.pi}` : e.call === "booking.cancel" ? `cancel:${e.id}` : e.call === "email" ? `email:${e.to}` : e.call === "order.cancel" ? `order:${e.id}` : e.call));
  assert.deepEqual(seq2, ["refund:pi_bk2", "cancel:bk2", "email:bk2@example.invalid", "refund:pi_ord1", "order:ord1", "giftcards.suspend", "email:cust-o@example.invalid", "webhook.del", "keys.wipe", "user.delete"]);
  const orderMail = retry.log.filter((e) => e.call === "email")[1];
  assert.match(orderMail.text, /Your order has been cancelled because Menekse Nail Bar has closed its account\.\nThe £25(\.00)? you paid has been refunded to your card/);
});

test("H2: a failed ORDER refund leaves that order live and uncancelled (bookings before it are complete)", async () => {
  const order = { id: "ord1", business_id: BIZ, customer_id: "cust-o", payment_status: "paid", order_status: "ready", stripe_payment_intent_id: "pi_ord1", stripe_direct_account: OWN, quote: {}, extra: {} };
  const w = world({ bookings: [booking("bk1")], payments: [payment("pay1", "bk1", OWN)], orders: [order], failRefundPI: new Set(["pi_ord1"]) });
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  assert.equal((await POST(req("tr"))).status, 502);
  assert.equal(w.state.orders[0].order_status, "ready");
  assert.ok(!w.log.some((e) => e.call === "order.cancel" || e.call === "giftcards.suspend"));
  assert.equal(w.state.bookings[0].status, "cancelled");
});

test("N3: every upcoming booking (paid or not) is cancelled and its customer emailed BEFORE the login goes", async () => {
  const unpaid = booking("bk2", { payment_status: "not_required" });
  const typedIn = booking("bk3", { payment_status: "not_required", customer_id: null });
  const w = world({ keys: null, bookings: [booking("bk1"), unpaid, typedIn], payments: [payment("pay1", "bk1", "acct_connect123456")] });
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  assert.equal((await POST(req())).status, 200);
  const userDelete = w.log.findIndex((e) => e.call === "user.delete");
  const mails = w.log.map((e, i) => [e, i]).filter(([e]) => e.call === "email");
  assert.deepEqual(mails.map(([e]) => e.to), ["bk1@example.invalid", "bk2@example.invalid"], "never to a typed-in address");
  assert.ok(mails.every(([, i]) => i < userDelete), "emails go out before the cascade");
  assert.match(mails[0][0].intro, /has been refunded to your card/);
  assert.doesNotMatch(mails[1][0].intro, /refund/, "nothing paid -> the standard wording");
  const cancels = w.log.filter((e) => e.call === "booking.cancel").map((e) => e.id);
  assert.deepEqual(cancels, ["bk1", "bk2", "bk3"]);
});

test("N5: the unused-sales warning leaves out gift cards from paid open orders (the deletion refunds them)", async () => {
  const w = world({
    orders: [
      { id: "o_open", business_id: BIZ, payment_status: "paid", order_status: "processing", stripe_payment_intent_id: "pi_o", stripe_direct_account: OWN },
      { id: "o_done", business_id: BIZ, payment_status: "paid", order_status: "completed", stripe_payment_intent_id: "pi_d", stripe_direct_account: OWN },
    ],
    giftCards: [{ id: "g1", order_id: "o_open" }, { id: "g2", order_id: "o_done" }],
  });
  w.fake.db = ((inner) => (table, q) => (table === "vouchers" ? { count: 0, data: null, error: null } : inner(table, q)))(w.fake.db);
  const { GET } = await import("../src/app/api/account/delete/route.ts");
  const res = await GET(new Request("http://localhost/api/account/delete", { headers: { authorization: "Bearer x" } }));
  assert.deepEqual(await res.json(), { unusedVouchers: 0, giftCardsWithBalance: 1 }, "only the completed order's card");
});

test("orchestration: owedCustomerCount counts distinct customers; notification failure never stops the settlement", async () => {
  assert.equal(owedCustomerCount([
    { kind: "booking", id: "a", customerKey: "c1", amountMinor: 1, currency: "gbp" },
    { kind: "order", id: "b", customerKey: "c1", amountMinor: 1, currency: "gbp" },
    { kind: "booking", id: "c", customerKey: "", amountMinor: 1, currency: "gbp" },
  ]), 2);
  const result = await settleBusinessBeforeDeletion({
    hasOwnKeys: async () => false,
    upcomingBookings: async () => [{ id: "b1", startMs: 1, paid: false }],
    refundBooking: async () => { throw new Error("never called for unpaid"); },
    cancelBooking: async () => {},
    notifyBookingCustomer: async () => { throw new Error("mail down"); },
    paidOpenOrders: async () => [],
    refundOrder: async () => ({ refundId: "r", amountMinor: 0, currency: "gbp" }),
    cancelOrder: async () => {},
    notifyOrderCustomer: async () => {},
    wipeKeys: async () => { throw new Error("no keys to wipe"); },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.cancelledBookingIds, ["b1"]);
});
