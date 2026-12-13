import test from "node:test";
import assert from "node:assert/strict";

function quote({ lines, shipping = 0, benefit = 0 }) {
  const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const eligible = lines.filter((line) => line.kind !== "gift_card").reduce((sum, line) => sum + line.price * line.quantity, 0);
  const discount = Math.min(eligible, benefit);
  return { subtotal, discount, shipping, total: subtotal - discount + shipping, points: Math.floor(Math.max(0, lines.filter((line) => line.kind === "physical").reduce((sum, line) => sum + line.price * line.quantity, 0) - discount) / 100) };
}

test("benefits never discount gift cards or shipping", () => {
  assert.deepEqual(quote({ lines: [{ kind: "physical", price: 2000, quantity: 1 }, { kind: "gift_card", price: 5000, quantity: 1 }], shipping: 500, benefit: 9000 }), { subtotal: 7000, discount: 2000, shipping: 500, total: 5500, points: 0 });
});

test("gift-card purchases do not earn points", () => {
  assert.equal(quote({ lines: [{ kind: "gift_card", price: 10000, quantity: 1 }] }).points, 0);
});

test("loyalty earns one point per full local currency unit", () => {
  assert.equal(quote({ lines: [{ kind: "physical", price: 1099, quantity: 1 }] }).points, 10);
});
