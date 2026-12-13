// Round 7, J1 (and c for customers): a CUSTOMER deleting their account
// settles their upcoming bookings BEFORE the login goes - deleting it removes
// the profile and SET NULLs bookings/waitlist/vouchers.customer_id, so nothing
// left for "after" could be found again.
// The real /api/account/delete handler; fake database, auth, Stripe SDK, Resend
// (tests/helpers/deletion-world.mjs), with the production cascade.
import "./helpers/register-server-hooks-fake-stripe.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { settleCustomerBeforeDeletion } from "../src/lib/customerDeletion.ts";
import { BIZ, CUST, OWN, CONNECT, booking, keysRow, payment, req, seq, world, writes } from "./helpers/deletion-world.mjs";

const mine = (id, extra = {}) => booking(id, { customer_id: CUST, customer_email: "me@example.invalid", customer_name: "Merve Gunes", ...extra });
const OWNER = "owner@example.invalid";
const at = (log, pred) => log.findIndex(pred);

test("J1: upcoming bookings are refunded (Connect / own keys), recorded as owed (keys gone), cancelled, the business told - all BEFORE the login goes", async () => {
  const w = world({
    user: "customer",
    keys: null, // the business removed its own keys: the OWN deposit can only be refunded by the business
    bookings: [
      mine("bk1"), // paid through Connect: the site refunds it
      mine("bk2"), // paid with own keys that are gone: owed by the business
      mine("bk3", { payment_status: "not_required" }), // nothing paid
      mine("bkPast", { status: "completed", start_ms: Date.now() - 864e5 }), // history: kept, contact minimised
      booking("other"), // somebody else's booking: untouched
    ],
    payments: [payment("pay1", "bk1", CONNECT), payment("pay2", "bk2", OWN)],
    waitlist: [{ id: "wl1", customer_id: CUST, business_id: "b", customer_name: "Merve", customer_email: "me@example.invalid", status: "waiting" }],
    vouchers: [{ id: "v1", customer_id: CUST, customer_name: "Merve", customer_email: "me@example.invalid" }],
    reviews: [{ id: "r1", customer_id: CUST, business_id: "b-reviewed" }],
  });
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const res = await POST(req());
  assert.equal(res.status, 200);

  const s = w.state;
  const row = (id) => s.bookings.find((b) => b.id === id);
  for (const id of ["bk1", "bk2", "bk3"]) {
    assert.equal(row(id).status, "cancelled", `${id} cancelled`);
    assert.equal(row(id).cancellation_reason, "Customer deleted their account");
    assert.equal(row(id).customer_id, null, "the cascade ran after");
    assert.equal(row(id).customer_email, null, "contact snapshot cleared");
    assert.equal(row(id).customer_phone, null);
    assert.equal(row(id).customer_name, "Merve Gunes", "the business keeps WHO it was");
  }
  assert.equal(row("bkPast").status, "completed");
  assert.equal(row("bkPast").customer_email, null);
  assert.equal(row("other").status, "confirmed");
  assert.equal(row("other").customer_email, "other@example.invalid");

  // Money: one platform refund (Connect), none for the keys-gone one - recorded as owed.
  const refunds = w.log.filter((e) => e.call === "refund");
  assert.deepEqual(refunds.map((e) => [e.pi, e.key, e.idem]), [["pi_bk1", "platform", "booking-cancel-refund-pay1"]]);
  assert.equal(s.payments.find((p) => p.id === "pay2").metadata.manualRefundDue.amountMinor, 1000);

  // The business is told: the owed refund ("Refund needed", customer deleted account) and each cancellation.
  const ownerMails = w.log.filter((e) => e.call === "email" && e.to === OWNER);
  const refundNeeded = ownerMails.filter((e) => /^Refund needed: £10/.test(e.subject));
  assert.equal(refundNeeded.length, 1);
  assert.match(refundNeeded[0].text, /The customer deleted their Turkan Abla account/);
  assert.doesNotMatch(refundNeeded[0].text, /me@example\.invalid/, "the address being erased is not sent on");
  const cancelled = ownerMails.filter((e) => e.note);
  assert.equal(cancelled.length, 3, "one cancellation email per booking");
  assert.ok(cancelled.every((e) => e.note === "Reason: The customer deleted their account"));
  assert.ok(!w.log.some((e) => e.call === "email" && e.to === "me@example.invalid"), "nothing to the account being deleted");

  // Waitlist / vouchers cleared, reviews gone, rating recomputed target remembered.
  assert.equal(s.waitlist[0].customer_email, null);
  assert.equal(s.waitlist[0].status, "cancelled");
  assert.equal(s.vouchers[0].customer_email, null);
  assert.equal(s.reviews.length, 0);

  // ORDER: every refund, record, cancellation, email and cleanup before the login.
  const userDelete = at(w.log, (e) => e.call === "user.delete");
  assert.ok(userDelete > 0);
  for (const call of ["refund", "manual.record", "booking.cancel", "email", "waitlist.clear", "vouchers.clear"]) {
    const last = w.log.map((e) => e.call).lastIndexOf(call);
    assert.ok(last >= 0 && last < userDelete, `${call} happens before the login is deleted`);
  }
  // Per booking: refund -> cancel -> tell the business.
  assert.ok(at(w.log, (e) => e.call === "refund" && e.pi === "pi_bk1") < at(w.log, (e) => e.call === "booking.cancel" && e.id === "bk1"));
});

test("J1: own keys still connected -> the deposit is refunded with the business's key; a late cancellation keeps the deposit (the business's policy), as an in-app cancel", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  let w = world({ user: "customer", keys: keysRow(), bookings: [mine("bk1")], payments: [payment("pay1", "bk1", OWN)] });
  assert.equal((await POST(req())).status, 200);
  const refund = w.log.find((e) => e.call === "refund");
  assert.match(refund.key, /^rk_test_R/, "the business's own key");
  assert.equal(refund.amount, 1000);
  assert.equal(w.state.bookings[0].status, "cancelled");

  // 48 h notice, appointment tomorrow: too late for a refund - cancelled, deposit kept, nothing owed.
  w = world({
    user: "customer", keys: keysRow(), businessExtra: { policies: { cancellationPreset: "48h" }, noticeDaysSource: "setup" },
    bookings: [mine("bk1", { start_ms: Date.now() + 864e5 })], payments: [payment("pay1", "bk1", OWN)],
  });
  assert.equal((await POST(req())).status, 200);
  assert.ok(!w.log.some((e) => e.call === "refund" || e.call === "manual.record"));
  assert.equal(w.state.bookings[0].status, "cancelled");
  assert.ok(!w.log.some((e) => e.call === "email" && /^Refund needed/.test(e.subject || "")));
});

test("J1: a refund Stripe refuses stops the deletion (EN/TR): login, contact details, waitlist kept; earlier bookings complete; the retry never refunds or emails twice", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  for (const [lang, says] of [["en", /couldn’t refund the online payment for one of your upcoming bookings, so your account has not been deleted/], ["tr", /çevrimiçi ödemesini iade edemedik, bu yüzden hesabınız silinmedi/]]) {
    const w = world({
      user: "customer", keys: null,
      bookings: [mine("bk1"), mine("bk2"), mine("bk3", { payment_status: "not_required" })],
      payments: [payment("pay1", "bk1", CONNECT), payment("pay2", "bk2", CONNECT)],
      waitlist: [{ id: "wl1", customer_id: CUST, customer_email: "me@example.invalid", status: "waiting" }],
      failRefundPI: new Set(["pi_bk2"]),
    });
    const res = await POST(req(lang));
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.code, "customer_refund_failed");
    assert.match(body.error, says);
    assert.deepEqual(seq(w.log), ["refund:pi_bk1", "cancel:bk1", "slot:bk1", `email:${OWNER}`, "refund:pi_bk2"]);
    assert.equal(w.state.bookings.find((b) => b.id === "bk2").status, "confirmed", "not refunded -> not cancelled");
    assert.equal(w.state.bookings.find((b) => b.id === "bk3").status, "confirmed", "nothing after the failure is touched");
    assert.ok(w.state.bookings.every((b) => b.customer_id === CUST && b.customer_email === "me@example.invalid"), "the id link and contact details are kept for the retry");
    assert.equal(w.state.waitlist[0].customer_email, "me@example.invalid");
    assert.ok(!w.log.some((e) => e.call === "user.delete"));

    // Retry once Stripe accepts (the first refund is in the ledger: the webhook wrote it).
    const payments = w.state.payments.map((p) => (p.id === "pay1" ? { ...p, status: "refunded", refunded_minor: 1000 } : p));
    const retry = world({ user: "customer", keys: null, bookings: w.state.bookings, payments, waitlist: w.state.waitlist });
    assert.equal((await POST(req(lang))).status, 200);
    assert.deepEqual(seq(retry.log).filter((c) => !c.startsWith("slot:")).slice(0, 5), ["refund:pi_bk2", "cancel:bk2", `email:${OWNER}`, "cancel:bk3", `email:${OWNER}`]);
    assert.equal(retry.log.filter((e) => e.call === "refund").length, 1, "bk1 is not refunded again");
    assert.equal(retry.log.filter((e) => e.call === "email").length, 2, "bk1's business is not emailed again");
    assert.ok(retry.log.some((e) => e.call === "user.delete"));
  }
});

test("J1: a refund made but not yet in the ledger, retried after a later failure -> Stripe's idempotency key makes it the same refund (and 'already refunded' after 24 h counts as refunded)", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  // The cancel write fails after the refund went through.
  const w = world({ user: "customer", keys: null, bookings: [mine("bk1")], payments: [payment("pay1", "bk1", CONNECT)], failTable: { bookings: "update" } });
  const res = await POST(req());
  assert.equal(res.status, 500);
  assert.equal((await res.json()).code, "settle_failed");
  assert.ok(!w.log.some((e) => e.call === "user.delete" || e.call === "email"));
  // Retry > 24 h later: Stripe answers charge_already_refunded - no new refund, the deletion completes.
  const retry = world({ user: "customer", keys: null, bookings: w.state.bookings, payments: w.state.payments, alreadyRefundedPI: new Set(["pi_bk1"]) });
  assert.equal((await POST(req())).status, 200);
  const calls = retry.log.filter((e) => e.call === "refund");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].idem, "booking-cancel-refund-pay1", "the same idempotency key as the first attempt");
  assert.equal(retry.state.bookings[0].status, "cancelled");
});

test("J1 (c): a payment still processing stops the deletion before anything changes (EN/TR); an unfinished payment hold is released quietly", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  for (const [lang, says] of [["en", /payment for 1 of your upcoming booking\(s\) is still being processed by your bank/], ["tr", /yaklaşan 1 randevunuzun ödemesi bankanızda hâlâ işleniyor/]]) {
    const w = world({ user: "customer", keys: null, bookings: [mine("bk1", { payment_status: "processing" }), mine("bk2", { payment_status: "not_required" })] });
    const res = await POST(req(lang));
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, "payment_in_progress");
    assert.match(body.error, says);
    assert.deepEqual(writes(w.fake), [], "nothing cancelled, nothing deleted");
  }

  // A hold whose payment step was never finished: released as in the app (PaymentIntent cancelled), no emails.
  let w = world({ user: "customer", keys: null, bookings: [mine("bk1", { payment_status: "pending" })], payments: [payment("pay1", "bk1", CONNECT, { status: "requires_payment_method" })] });
  assert.equal((await POST(req())).status, 200);
  assert.ok(w.log.some((e) => e.call === "pi.cancel" && e.id === "pi_bk1"));
  assert.equal(w.state.bookings[0].status, "cancelled");
  assert.ok(!w.log.some((e) => e.call === "email" || e.call === "refund"));

  // ...unless Stripe says the payment is going through after all: wait.
  w = world({ user: "customer", keys: null, bookings: [mine("bk1", { payment_status: "pending" })], payments: [payment("pay1", "bk1", CONNECT, { status: "requires_payment_method" })], processingPI: new Set(["pi_bk1"]) });
  const res = await POST(req());
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, "payment_in_progress");
  assert.ok(!w.log.some((e) => e.call === "user.delete"));
});

test("J1: a cleanup that fails (waitlist) stops the deletion with the login kept - the id link is still there for the retry", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const w = world({ user: "customer", keys: null, bookings: [mine("bkPast", { status: "completed", start_ms: Date.now() - 864e5 })], failTable: { waitlist: "update" } });
  const res = await POST(req());
  assert.equal(res.status, 500);
  assert.ok(!w.log.some((e) => e.call === "user.delete"));
  assert.equal(w.state.bookings[0].customer_id, CUST);
});

test("J1: a staff member's seat is released before the login goes", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const w = world({ user: "staff", keys: null, seats: [{ id: "s1", staff_profile_id: CUST, status: "active" }] });
  assert.equal((await POST(req())).status, 200);
  assert.equal(w.state.seats[0].status, "released");
  const seatWrite = w.fake.queries.findIndex((q) => q.table === "business_seats" && q.op === "update");
  const loginDelete = w.fake.queries.findIndex((q) => q.table === "auth.users");
  assert.ok(seatWrite >= 0 && seatWrite < loginDelete);
});

test("J1 orchestration: hold released / refund refused / cancel failed / email failure never stops it", async () => {
  const base = {
    upcomingBookings: async () => [{ id: "a", businessId: "b", startMs: 1, paid: true, pendingHold: false }, { id: "h", businessId: "b", startMs: 1, paid: false, pendingHold: true }],
    releaseHold: async () => true,
    refundBooking: async () => ({ owed: [{ amountMinor: 500, currency: "gbp" }] }),
    cancelBooking: async () => {},
    notifyBusiness: async () => { throw new Error("mail down"); },
  };
  let r = await settleCustomerBeforeDeletion(base);
  assert.deepEqual(r, { ok: true, cancelledBookingIds: ["a"], releasedHoldIds: ["h"], owedBookingIds: ["a"] });
  r = await settleCustomerBeforeDeletion({ ...base, releaseHold: async () => false });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "payment_in_progress");
  assert.deepEqual(r.cancelledBookingIds, ["a"]);
  let cancelled = 0;
  r = await settleCustomerBeforeDeletion({ ...base, refundBooking: async () => { throw new Error("declined"); }, cancelBooking: async () => { cancelled += 1; } });
  assert.equal(r.reason, "refund_failed");
  assert.equal(cancelled, 0, "never cancelled when the refund failed");
  r = await settleCustomerBeforeDeletion({ ...base, cancelBooking: async () => { throw new Error("db"); } });
  assert.equal(r.reason, "cancel_failed");
});

test("J1: a slot freed by a customer's deletion sends the same waitlist 'slot opened' alert as an in-app cancel - never to the account being deleted", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const w = world({
    user: "customer", keys: null,
    bookings: [mine("bk1", { payment_status: "not_required" })],
    waitlist: [
      // The deleting customer joined first: skipped (and withdrawn).
      { id: "wlMine", customer_id: CUST, business_id: BIZ, date_str: "2026-12-20", customer_name: "Merve", customer_email: "me@example.invalid", status: "waiting", extra: {} },
      { id: "wlNext", customer_id: "cust-next", business_id: BIZ, date_str: "2026-12-20", customer_name: "Ayse", customer_email: "next@example.invalid", status: "waiting", extra: { serviceName: "Cut" } },
    ],
  });
  assert.equal((await POST(req())).status, 200);
  const next = w.state.waitlist.find((e) => e.id === "wlNext");
  assert.equal(next.status, "notified");
  assert.ok(next.extra.notifiedAt > 0);
  const alert = w.log.findIndex((e) => e.call === "email" && e.to === "next@example.invalid");
  assert.ok(alert >= 0, "the next person on the waitlist is emailed");
  assert.ok(alert > w.log.findIndex((e) => e.call === "booking.cancel" && e.id === "bk1"), "after the cancellation");
  assert.ok(alert < w.log.findIndex((e) => e.call === "user.delete"), "before the login goes");
  assert.ok(!w.log.some((e) => e.call === "email" && e.to === "me@example.invalid"), "never to the account being deleted");
  assert.equal(w.state.waitlist.find((e) => e.id === "wlMine").status, "cancelled");
});

test("J1 orchestration: the waitlist hears of a freed slot only after a real cancellation", async () => {
  const alerted = [];
  const base = {
    upcomingBookings: async () => [
      { id: "a", businessId: "b", startMs: 1, paid: true, pendingHold: false },
      { id: "h", businessId: "b", startMs: 1, paid: false, pendingHold: true },
      { id: "gone", businessId: "b", startMs: 1, paid: false, pendingHold: false },
    ],
    releaseHold: async () => true,
    refundBooking: async () => ({ owed: [] }),
    cancelBooking: async (b) => b.id !== "gone",
    notifyBusiness: async () => {},
    notifyWaitlist: async (b) => { alerted.push(b.id); },
  };
  const r = await settleCustomerBeforeDeletion(base);
  assert.equal(r.ok, true);
  assert.deepEqual(alerted, ["a"], "not for a released hold, nor for a booking someone else had already cancelled");
  alerted.length = 0;
  await settleCustomerBeforeDeletion({ ...base, refundBooking: async () => { throw new Error("declined"); } });
  assert.deepEqual(alerted, [], "not when the refund failed (nothing cancelled)");
  alerted.length = 0;
  const r2 = await settleCustomerBeforeDeletion({ ...base, notifyWaitlist: async () => { throw new Error("mail down"); } });
  assert.equal(r2.ok, true, "a waitlist alert failure never stops the deletion");
});
