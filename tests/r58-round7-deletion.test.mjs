// Round 7: account deletion (the real /api/account/delete handler; fake
// database, auth, Stripe SDK and Resend - tests/helpers/deletion-world.mjs).
import "./helpers/register-server-hooks-fake-stripe.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { withManualRefundDue } from "../src/lib/manualRefund.ts";
import { owedRefusalMessageKey } from "../src/lib/ownKeysDeletion.ts";
import { OWN, CONNECT, booking, keysRow, payment, req, world, writes } from "./helpers/deletion-world.mjs";

const owedMeta = withManualRefundDue({}, { amountMinor: 1000, currency: "gbp", at: "x", cancelledBy: "business" });
const pastCancelled = (id) => booking(id, { status: "cancelled", start_ms: Date.now() - 864e5 });

test("J5: keys back + a refund recorded as owed -> the text says refund it and 'Mark as refunded'; never 'enter your keys again' (EN/TR)", async () => {
  for (const [lang, says, never] of [
    ["en", /1 customer\(s\) are still owed a refund that you need to make yourself.*entering your Stripe keys again does not refund it.*Mark as refunded/, /enter your Stripe keys again in Payments so we can refund/],
    ["tr", /1 müşteriniz hâlâ sizin yapmanız gereken bir iadeyi bekliyor.*yeniden girmeniz bu iadeyi yapmaz.*İade edildi olarak işaretle/, /iadeleri bizim yapabilmemiz için/],
  ]) {
    const { fake } = world({ keys: keysRow(), bookings: [pastCancelled("bk9")], payments: [payment("pay9", "bk9", OWN, { metadata: owedMeta })] });
    const { POST } = await import("../src/app/api/account/delete/route.ts");
    const res = await POST(req(lang));
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, "refunds_owed");
    assert.equal(body.owedCustomers, 1);
    assert.match(body.error, says);
    assert.doesNotMatch(body.error, never);
    assert.deepEqual(writes(fake), []);
  }
});

test("J5: keys gone + a paid upcoming deposit -> the keys text (enter them again or refund); both kinds -> the text names both", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  world({ keys: null, bookings: [booking("bk1")], payments: [payment("pay1", "bk1", OWN)] });
  let body = await (await POST(req())).json();
  assert.match(body.error, /because your own Stripe keys are no longer connected.*enter your Stripe keys again in Payments/);

  world({ keys: null, bookings: [booking("bk1"), pastCancelled("bk9")], payments: [payment("pay1", "bk1", OWN), payment("pay9", "bk9", OWN, { metadata: owedMeta })] });
  body = await (await POST(req("tr"))).json();
  assert.equal(body.owedCustomers, 2);
  assert.match(body.error, /anahtarlarınızı Ödemeler bölümünde yeniden girin.*önceden kaydedilen iadeler ise anahtarları yeniden girmekle yapılmaz/);
});

test("J5: owedRefusalMessageKey", () => {
  const item = (reason) => ({ kind: "booking", id: reason, customerKey: reason, amountMinor: 1, currency: "gbp", reason });
  assert.equal(owedRefusalMessageKey([item("keys_unavailable")]), "account.refundsOwed");
  assert.equal(owedRefusalMessageKey([item("recorded")]), "account.refundsOwedRecorded");
  assert.equal(owedRefusalMessageKey([item("recorded"), item("keys_unavailable")]), "account.refundsOwedMixed");
});

test("J6: 20 attempts an hour (refuse -> fix -> retry fits); the 21st gets 429 saying up to an hour (EN/TR)", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const rateCounts = new Map();
  const blocked = () => world({ keys: null, bookings: [booking("bk1")], payments: [payment("pay1", "bk1", OWN)], rateLimit: true, rateCounts });
  for (let i = 1; i <= 20; i += 1) {
    blocked();
    assert.equal((await POST(req())).status, 409, `attempt ${i} reaches the real check`);
  }
  for (const [lang, pattern] of [["en", /up to an hour/], ["tr", /en fazla bir saat/]]) {
    const { log } = blocked();
    const res = await POST(req(lang));
    assert.equal(res.status, 429);
    const body = await res.json();
    assert.equal(body.code, "too_many_attempts");
    assert.match(body.error, pattern);
    assert.doesNotMatch(body.error, /a moment|biraz bekleyip/);
    assert.equal(log.find((e) => e.call === "rate").limit, 20);
    assert.equal(log.find((e) => e.call === "rate").windowMs, 3600000);
  }
});


test("(a): an order refunded >24 h ago but never marked cancelled no longer blocks the deletion - counted as refunded, cancelled, told, deleted", async () => {
  const { order: makeOrder } = await import("./helpers/deletion-world.mjs");
  const w = world({ orders: [makeOrder("ord1")], alreadyRefundedPI: new Set(["pi_ord1"]) });
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  const res = await POST(req());
  assert.equal(res.status, 200);
  const refunds = w.log.filter((e) => e.call === "refund");
  assert.equal(refunds.length, 1, "one refund call (answered 'already refunded'); never a second refund");
  assert.ok(w.log.some((e) => e.call === "refunds.list" && e.pi === "pi_ord1"), "the existing refund is looked up");
  assert.ok(w.log.some((e) => e.call === "order.cancel" && e.id === "ord1"));
  const mail = w.log.find((e) => e.call === "email" && e.to === "cust-ord1@example.invalid");
  assert.match(mail.text, /has been refunded to your card/);
  assert.ok(w.log.some((e) => e.call === "user.delete"));
});

test("(a): a booking deposit Stripe says is already refunded counts as refunded (no second refund); other Stripe errors still stop", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  let w = world({ bookings: [booking("bk1")], payments: [payment("pay1", "bk1", OWN)], alreadyRefundedPI: new Set(["pi_bk1"]) });
  assert.equal((await POST(req())).status, 200);
  assert.equal(w.log.filter((e) => e.call === "refund").length, 1);
  assert.match(w.log.find((e) => e.call === "email" && e.to === "bk1@example.invalid").intro, /£10 you paid online has been refunded/);

  w = world({ bookings: [booking("bk1")], payments: [payment("pay1", "bk1", OWN)], failRefundPI: new Set(["pi_bk1"]) });
  assert.equal((await POST(req())).status, 502, "a real refusal still stops the deletion");
  assert.ok(!w.log.some((e) => e.call === "user.delete"));
});

test("(a): isAlreadyRefundedError", async () => {
  const { isAlreadyRefundedError } = await import("../src/lib/stripeRefundErrors.ts");
  assert.equal(isAlreadyRefundedError({ code: "charge_already_refunded" }), true);
  assert.equal(isAlreadyRefundedError({ raw: { code: "charge_already_refunded" } }), true);
  assert.equal(isAlreadyRefundedError({ code: "card_declined" }), false);
  assert.equal(isAlreadyRefundedError(new Error("x")), false);
  assert.equal(isAlreadyRefundedError(null), false);
});

test("(b): a Connect-only business whose refund fails is never told about 'your Stripe keys' (EN/TR)", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  for (const [lang, says] of [["en", /couldn’t refund all of your customers’ card payments, so/], ["tr", /hepsini iade edemedik, bu yüzden/]]) {
    world({ keys: null, bookings: [booking("bk1")], payments: [payment("pay1", "bk1", CONNECT)], failRefundPI: new Set(["pi_bk1"]) });
    const res = await POST(req(lang));
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.code, "customer_refund_failed");
    assert.match(body.error, says);
    assert.doesNotMatch(body.error, /Stripe keys|Stripe anahtar/);
  }
  // Own keys saved, but the refused refund was an older Connect payment: still not a keys problem.
  world({ keys: keysRow(), bookings: [booking("bk1")], payments: [payment("pay1", "bk1", CONNECT)], failRefundPI: new Set(["pi_bk1"]) });
  assert.equal((await (await POST(req())).json()).code, "customer_refund_failed");
  // An own-keys payment refused: the keys message.
  world({ keys: keysRow(), bookings: [booking("bk1")], payments: [payment("pay1", "bk1", OWN)], failRefundPI: new Set(["pi_bk1"]) });
  assert.equal((await (await POST(req())).json()).code, "own_keys_refund_failed");
});

test("(b): only the key removal failed -> 'customers refunded and told; keys not disconnected', and the retry finishes", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  for (const [lang, says] of [["en", /All your customers have been refunded and told, but we couldn’t disconnect your Stripe keys/], ["tr", /Tüm müşterilerinize iade yapıldı ve bildirildi, ancak Stripe anahtarlarınızın/]]) {
    const w = world({ bookings: [booking("bk1")], payments: [payment("pay1", "bk1", OWN)], failWipe: true });
    const res = await POST(req(lang));
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.code, "own_keys_wipe_failed");
    assert.match(body.error, says);
    assert.doesNotMatch(body.error, /couldn’t refund|iade edemedik/);
    assert.equal(w.state.bookings[0].status, "cancelled");
    assert.ok(!w.log.some((e) => e.call === "user.delete"));
    // Retry: nothing left to settle, the keys go, then the login.
    const retry = world({ bookings: w.state.bookings, payments: w.state.payments });
    assert.equal((await POST(req(lang))).status, 200);
    assert.ok(!retry.log.some((e) => e.call === "refund" || e.call === "email"), "no second refund or email");
    assert.ok(retry.log.findIndex((e) => e.call === "keys.wipe") < retry.log.findIndex((e) => e.call === "user.delete"));
  }
});

test("(b): a booking that cannot be marked cancelled -> the neutral 'something went wrong' text, not a refund/keys text", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  world({ keys: null, bookings: [booking("bk1", { payment_status: "not_required" })], failTable: { bookings: "update" } });
  const res = await POST(req());
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.code, "settle_failed");
  assert.match(body.error, /Something went wrong while cancelling your customers’ bookings and orders/);
});

test("(c): a business booking whose payment is still processing stops the deletion before anything changes (EN/TR)", async () => {
  const { POST } = await import("../src/app/api/account/delete/route.ts");
  for (const [lang, says] of [["en", /1 booking payment\(s\) are still being processed/], ["tr", /1 randevu ödemesi müşterinin bankasında hâlâ işleniyor/]]) {
    const w = world({ keys: null, bookings: [booking("bk1", { payment_status: "processing" }), booking("bk2", { payment_status: "not_required" })] });
    const res = await POST(req(lang));
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, "payment_in_progress");
    assert.equal(body.paymentsInProgress, 1);
    assert.match(body.error, says);
    assert.deepEqual(writes(w.fake), [], "nothing cancelled, no billing stop, no login deleted");
    assert.deepEqual(w.log, []);
  }
  // Once it has gone through (paid), the deletion refunds and settles it.
  const w = world({ keys: null, bookings: [booking("bk1")], payments: [payment("pay1", "bk1", CONNECT)] });
  assert.equal((await POST(req())).status, 200);
  assert.ok(w.log.some((e) => e.call === "refund" && e.pi === "pi_bk1"));
});
