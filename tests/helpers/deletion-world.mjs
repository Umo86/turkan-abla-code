// A stateful in-memory world for the REAL /api/account/delete handler (round 7):
// bookings, payments, orders, waitlist, vouchers, clients, reviews, seats and
// own Stripe keys change as the handler writes, and deleting the login
// cascades exactly as production does:
//   - a BUSINESS login: its bookings, payments, orders and keys go;
//   - a CUSTOMER login: the profile goes, and bookings / waitlist / vouchers
//     keep their rows with customer_id SET NULL; reviews go.
// Stripe (the fake SDK, per key) and Resend are fakes; every call is logged.
// Needs ./register-server-hooks-fake-stripe.mjs imported first.
import { randomBytes } from "node:crypto";
import { encryptSecret } from "../../src/lib/businessStripeKeys.ts";

export const BIZ = "99999999-9999-4999-8999-999999999992";
export const CUST = "55555555-5555-4555-8555-555555555555";
export const ACCT = "acct_ownR7R7R7R7R7";
export const OWN = `own:${ACCT}`;
export const CONNECT = "acct_connectR7R7R7";
const KEY = randomBytes(32);
const SECRET = `rk_test_${"R".repeat(24)}`;
process.env.BUSINESS_KEYS_ENCRYPTION_KEY = KEY.toString("base64");
delete process.env.VERCEL_ENV;
delete process.env.STRIPE_SECRET_KEY;

export const keysRow = (mode = "test") => ({
  business_id: BIZ,
  secret_key_encrypted: encryptSecret(SECRET, KEY, BIZ, "secret_key"),
  publishable_key: `pk_test_${"R".repeat(24)}`,
  stripe_account_id: ACCT,
  charges_enabled: true,
  mode,
  key_kind: "restricted",
  secret_key_last4: "RRRR",
  webhook_secret_encrypted: encryptSecret("whsec_r", KEY, BIZ, "webhook_secret"),
  webhook_endpoint_id: "we_ownR",
  last_checked_at: new Date().toISOString(),
});

export const future = (days = 5) => Date.now() + days * 864e5;
export const booking = (id, extra = {}) => ({
  id, business_id: BIZ, start_ms: future(), status: "confirmed", payment_status: "paid", currency: "gbp",
  customer_id: `cust-${id}`, customer_email: `${id}@example.invalid`, customer_phone: "+447700900001", customer_name: `Customer ${id}`,
  business_name: "Ihlamur Hair Lounge", service_name: "Cut", staff_name: "", date_str: "2026-12-20", time_str: "12:00", extra: {}, ...extra,
});
export const payment = (id, bookingId, ledger, extra = {}) => ({
  id, booking_id: bookingId, business_id: BIZ, kind: "deposit", status: "succeeded", currency: "gbp", gross_minor: 1000, refunded_minor: 0,
  stripe_payment_intent_id: `pi_${bookingId}`, stripe_direct_account: ledger, metadata: {}, ...extra,
});
export const order = (id, extra = {}) => ({
  id, business_id: BIZ, customer_id: `cust-${id}`, payment_status: "paid", order_status: "processing", stripe_payment_intent_id: `pi_${id}`,
  stripe_direct_account: OWN, quote: { totalMinor: 2500, currency: "GBP" }, extra: {}, ...extra,
});

const asMatch = (row, q) =>
  q.filters.every(([op, col, val]) => {
    if (col.includes("->")) return true;
    if (op === "eq") return String(row[col]) === String(val);
    if (op === "neq") return String(row[col]) !== String(val);
    if (op === "in") return val.map(String).includes(String(row[col]));
    if (op === "gt") return Number(row[col]) > Number(val);
    if (op === "lt") return Number(row[col]) < Number(val);
    if (op === "is") return val === null ? row[col] == null : row[col] === val;
    return true;
  });

/**
 * options:
 *  user: "business" | "customer"
 *  keys: own keys row or null
 *  failRefundPI: Set of payment intents whose refund Stripe refuses
 *  alreadyRefundedPI: Set of payment intents Stripe says are already refunded (charge_already_refunded)
 *  failWipe: the keys row delete fails
 *  failTable: { [table]: "update" } - that write answers an error
 *  failMailTo: Set of addresses Resend refuses (422 result)
 *  businessExtra / businessSettings / ownerProfileExtra: the business's own rows
 *  rateLimit: true -> increment_rate_limit counts per key and refuses over the limit
 */
export function world(options = {}) {
  const {
    user = "business", keys = keysRow(), bookings = [], payments = [], orders = [], giftCards = [], waitlist = [], vouchers = [], clients = [],
    reviews = [], failRefundPI = new Set(), alreadyRefundedPI = new Set(), processingPI = new Set(), failWipe = false, failTable = {}, failMailTo = new Set(),
    businessExtra = {}, businessSettings = { locale: "en" }, ownerProfileExtra = { locale: "en" }, customerProfileExtra = { locale: "en" }, rateLimit = false,
    rateCounts = new Map(),
  } = options;
  const log = [];
  const clone = (rows) => rows.map((row) => ({ ...row }));
  const state = {
    keys, bookings: clone(bookings), payments: clone(payments), orders: clone(orders), giftCards: clone(giftCards), waitlist: clone(waitlist),
    vouchers: clone(vouchers), clients: clone(clients), reviews: clone(reviews), seats: clone(options.seats ?? []), userDeleted: false, rateCounts,
  };
  const filt = (q, col) => q.filters.find((f) => f[1] === col);
  const refunds = (key) => ({
    async create(params, opts) {
      log.push({ call: "refund", key, pi: params.payment_intent, amount: params.amount ?? null, idem: opts?.idempotencyKey, account: opts?.stripeAccount ?? null });
      if (failRefundPI.has(params.payment_intent)) throw Object.assign(new Error("card_declined"), { type: "StripeCardError" });
      if (alreadyRefundedPI.has(params.payment_intent)) {
        throw Object.assign(new Error("Charge ch_x has already been refunded."), { type: "StripeInvalidRequestError", code: "charge_already_refunded", raw: { code: "charge_already_refunded" } });
      }
      return { id: `re_${params.payment_intent}`, amount: params.amount ?? 2500, currency: "gbp" };
    },
    async list(params) {
      log.push({ call: "refunds.list", key, pi: params.payment_intent });
      return { data: alreadyRefundedPI.has(params.payment_intent) ? [{ id: `re_old_${params.payment_intent}`, amount: 1000, currency: "gbp", status: "succeeded" }] : [], has_more: false };
    },
    async retrieve() { throw new Error("not in this fake"); },
  });
  const paymentIntents = (key) => ({
    async cancel(id) {
      log.push({ call: "pi.cancel", key, id });
      if (processingPI.has(id)) throw Object.assign(new Error("cannot cancel a processing intent"), { code: "payment_intent_unexpected_state" });
      return { id, status: "canceled" };
    },
    async retrieve(id) { return { id, status: processingPI.has(id) ? "processing" : "canceled" }; },
  });
  const fake = (globalThis.__fake = {
    queries: [],
    user: user === "business"
      ? { uid: BIZ, email: "owner@example.invalid", role: "business", profile: {} }
      : { uid: CUST, email: "me@example.invalid", role: user, profile: {} },
  });
  fake.rpc = (name, args) => {
    if (name === "increment_rate_limit") {
      if (!rateLimit) return { data: true, error: null };
      const n = (state.rateCounts.get(args.p_id) ?? 0) + 1;
      state.rateCounts.set(args.p_id, n);
      log.push({ call: "rate", n, limit: args.p_limit, windowMs: args.p_window_ms });
      return { data: n <= args.p_limit, error: null };
    }
    if (name === "set_booking_slot_status") log.push({ call: "slot", id: args.p_booking_id, status: args.p_status });
    return { data: true, error: null };
  };
  fake.stripeByKey = (key) => ({
    refunds: refunds(key),
    paymentIntents: paymentIntents(key),
    webhookEndpoints: { async del(id) { log.push({ call: "webhook.del", key, id }); return { id, deleted: true }; } },
    customers: { async del() { return {}; } },
  });
  fake.stripe = { refunds: refunds("platform"), paymentIntents: paymentIntents("platform"), customers: { async del() { return {}; } }, subscriptions: { async list() { log.push({ call: "subscriptions.list" }); return { data: [], has_more: false }; } } };
  fake.resend = {
    emails: {
      async send(msg) {
        if (failMailTo.has(msg.to[0])) { log.push({ call: "email.failed", to: msg.to[0] }); return { data: null, error: { name: "validation_error", statusCode: 422 } }; }
        log.push({ call: "email", to: msg.to[0], subject: msg.subject, intro: msg.react?.props?.intro ?? null, note: msg.react?.props?.note ?? null, text: msg.text ?? null });
        return { data: { id: "em" }, error: null };
      },
    },
  };
  const tableRows = { business_seats: "seats", bookings: "bookings", booking_payments: "payments", orders: "orders", waitlist: "waitlist", vouchers: "vouchers", clients: "clients", reviews: "reviews" };
  fake.db = (table, q) => {
    if (failTable[table] && failTable[table] === q.op) return { data: null, error: { message: `${table} ${q.op} failed` } };
    if (table === "auth.users") {
      log.push({ call: "user.delete" });
      state.userDeleted = true;
      if (user === "business") {
        state.bookings = []; state.payments = []; state.orders = []; state.keys = null;
      } else {
        // ON DELETE SET NULL / CASCADE from the customer's profile.
        for (const key of ["bookings", "waitlist", "vouchers"]) for (const row of state[key]) if (row.customer_id === CUST) row.customer_id = null;
        state.reviews = state.reviews.filter((row) => row.customer_id !== CUST);
      }
      return { error: null };
    }
    if (table === "business_stripe_keys") {
      if (q.op === "delete") {
        if (failWipe) return { data: null, error: { message: "keys delete failed" } };
        log.push({ call: "keys.wipe" }); state.keys = null; return { data: null, error: null };
      }
      return { data: q.single ? state.keys ?? null : state.keys ? [state.keys] : [], error: null };
    }
    if (table === "profiles") {
      if (q.op !== "select") { log.push({ call: `profiles.${q.op}` }); return { data: [], error: null }; }
      const id = filt(q, "id")?.[2];
      if (id === BIZ) return { data: q.single ? { role: "business", email: "owner@example.invalid", stripe_customer_id: null, extra: ownerProfileExtra } : [], error: null };
      if (id === CUST) return { data: q.single ? (state.userDeleted ? null : { role: user, email: "me@example.invalid", stripe_customer_id: null, extra: customerProfileExtra }) : [], error: null };
      return { data: q.single ? { email: `${id}@example.invalid`, extra: { locale: "en" } } : [], error: null };
    }
    if (table === "businesses") {
      if (q.op !== "select") { log.push({ call: `businesses.${q.op}` }); return { data: [], error: null }; }
      return { data: q.single ? { id: BIZ, owner_id: BIZ, business_name: "Ihlamur Hair Lounge", extra: businessExtra, settings: businessSettings, matching_profile: {} } : [], error: null };
    }
    if (table === "gift_cards") {
      if (q.op === "update") { log.push({ call: "giftcards.suspend", order: filt(q, "order_id")?.[2] }); return { data: [], error: null }; }
      return { data: state.giftCards, error: null };
    }
    const key = tableRows[table];
    if (key) {
      const rows = state[key];
      if (q.op === "update") {
        const hit = rows.filter((r) => asMatch(r, q));
        for (const row of hit) Object.assign(row, q.values);
        if (table === "bookings" && q.values.status === "cancelled") for (const row of hit) log.push({ call: "booking.cancel", id: row.id });
        if (table === "orders" && q.values.order_status === "cancelled") log.push({ call: "order.cancel", id: filt(q, "id")?.[2] });
        if (["waitlist", "vouchers", "clients"].includes(table)) log.push({ call: `${table}.clear`, n: hit.length });
        if (table === "booking_payments" && q.values.metadata?.manualRefundDue) log.push({ call: "manual.record", id: filt(q, "id")?.[2] });
        return { data: q.returning ? hit.map((r) => ({ id: r.id })) : [], error: null };
      }
      if (q.op === "delete") {
        state[key] = rows.filter((r) => !asMatch(r, q));
        return { data: null, error: null };
      }
      const manualQuery = table === "booking_payments" && q.filters.some((f) => f[1] === "metadata->manualRefundDue");
      const found = rows.filter((r) => asMatch(r, q) && (!manualQuery || r.metadata?.manualRefundDue));
      if (q.columns && /count|head/.test(String(q.columns))) return { data: found, count: found.length, error: null };
      return { data: q.single ? found[0] ?? null : found, count: found.length, error: null };
    }
    return { data: q.single ? null : [], error: null };
  };
  return { fake, log, state };
}

export const req = (lang = "en") =>
  new Request("http://localhost/api/account/delete", { method: "POST", headers: { "accept-language": lang, authorization: "Bearer x" }, body: JSON.stringify({ confirmText: "delete" }) });

/** Everything written (not the request's own rate-limit counter). */
export const writes = (fake) =>
  fake.queries.filter((q) => q.table !== "rpc:increment_rate_limit" && (["update", "delete", "insert", "upsert"].includes(q.op) || q.table === "auth.users" || q.op === "rpc"));

/** Compact call sequence for assertions. */
export const seq = (log, skip = ["subscriptions.list", "rate", "refunds.list"]) =>
  log.filter((e) => !skip.includes(e.call)).map((e) =>
    e.call === "refund" ? `refund:${e.pi}` : e.call === "booking.cancel" ? `cancel:${e.id}` : e.call === "email" ? `email:${e.to}` : e.call === "order.cancel" ? `order:${e.id}` : e.call === "slot" ? `slot:${e.id}` : e.call);
