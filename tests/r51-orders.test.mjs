// Audit 2026-12-06, M3 / M4 / L7: cancelling shop orders.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("M3: cancelling an unpaid order expires the Stripe page before releasing", () => {
  const route = read("src/app/api/orders/route.ts");
  const reserved = route.slice(route.indexOf('if (existing.reservationStatus === "reserved")'), route.indexOf("const paidOrder ="));
  const expire = reserved.indexOf("checkout.sessions.expire(");
  const release = reserved.indexOf("await releaseOrderReservation(id)");
  assert.ok(expire > 0 && release > expire, "expire first, then release");
  assert.match(reserved, /session\?\.status === "complete"[\s\S]{0,120}orders\.justPaid/, "an order paid meanwhile is not released");
});

test("M3: a payment that lands on a released order is refunded, not retried for ever", () => {
  const commerce = read("src/lib/commerceServer.ts");
  assert.match(commerce, /export async function settlePaidOrder/);
  assert.match(commerce, /idempotencyKey: `order-released-refund-\$\{orderId\}`/);
  assert.match(commerce, /row\.reservation_status !== "released"/, "only a released order is refunded");
  const webhook = read("src/app/api/stripe/webhook/route.ts");
  assert.ok(!/\bfulfillOrder\(/.test(webhook), "the webhook always goes through settlePaidOrder");
  // r58: connected-account sessions are handled by the code shared with the
  // own-keys webhook (src/lib/stripeAccountEvents.ts).
  const shared = read("src/lib/stripeAccountEvents.ts");
  assert.ok(!/\bfulfillOrder\(/.test(shared), "the shared handler always goes through settlePaidOrder");
  assert.equal((webhook.match(/settlePaidOrder\(/g) || []).length + (shared.match(/settlePaidOrder\(/g) || []).length, 2, "platform and connected-account sessions");
  assert.match(read("src/app/api/checkout/confirm/route.ts"), /settled\.refunded[\s\S]{0,120}checkout\.orderReleasedRefunded/);
});

test("M4 + L7: a paid order is cancelled by ONE database function, after the refund", () => {
  const route = read("src/app/api/orders/route.ts");
  const refund = route.indexOf("refunds.create(");
  const rpc = route.indexOf('admin.rpc("cancel_paid_order"');
  assert.ok(refund > 0 && rpc > refund, "refund first, then the atomic cancel");
  assert.match(route, /order_already_cancelled[\s\S]{0,120}orders\.alreadyCancelled/);
  assert.match(route, /cancelError\.code !== "PGRST202"/, "falls back only when the function is not there yet");
  assert.match(route, /\.neq\("order_status", "cancelled"\)/, "the fallback cannot cancel (and restock) twice either");
});

test("order strings in both languages", () => {
  for (const key of ["orders.justPaid", "checkout.orderReleasedRefunded"]) {
    assert.ok(apiMessages.en[key] && apiMessages.tr[key], key);
  }
});
