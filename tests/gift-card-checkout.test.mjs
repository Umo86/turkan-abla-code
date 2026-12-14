import test from "node:test";
import assert from "node:assert/strict";
import { giftCardCredit, giftRecipientEmail } from "../src/lib/giftCards.ts";
import { hasRefundHold } from "../src/lib/giftCardRefund.ts";

const card = { businessId: "shop", currency: "GBP", balanceMinor: 5000, reservedMinor: 1000, expiresAt: null, status: "active" };

test("shop credit never includes reserved funds, shipping or the cost of a new card", () => {
  assert.equal(giftCardCredit(card, "shop", "GBP", 5500), 4000);
  assert.equal(giftCardCredit(card, "shop", "GBP", 1500), 1500);
  assert.equal(giftCardCredit(card, "shop", "GBP", 0), 0);
  assert.equal(giftCardCredit(card, "shop", "GBP", 1500, 200), 200);
  for (const value of [0, -1, NaN, Infinity, 1.5, "500", null]) {
    assert.equal(giftCardCredit(card, "shop", "GBP", 4000, value), 0);
  }
});

test("online redemption checks currency, business, status and expiry", () => {
  assert.equal(giftCardCredit(card, "shop", "EUR", 500), 0);
  assert.equal(giftCardCredit(card, "another", "GBP", 500), 0);
  for (const state of [{ status: "suspended" }, { status: "redeemed" }, { expiresAt: 1 }, { reservedMinor: 5000 }]) {
    assert.equal(giftCardCredit({...card, ...state}, "shop", "GBP", 500), 0);
  }
});

test("recipient email is either omitted for the buyer or a single address", () => {
  assert.equal(giftRecipientEmail(undefined), "");
  assert.equal(giftRecipientEmail(""), "");
  assert.equal(giftRecipientEmail(" sam+gift@example.test "), "sam+gift@example.test");
  for (const invalid of ["invalid@", "x@example.test,y@example.test", "x@example.test\ny@example.test", ["x@example.test"], 1]) {
    assert.equal(giftRecipientEmail(invalid), null);
  }
});

test("refund suspensions are distinct from a routine suspension", () => {
  assert.equal(hasRefundHold([{ type: "suspended" }]), false);
  for (const reason of ["order_refunded", "order_refund_hold", "order_disputed"]) {
    assert.equal(hasRefundHold([{ type: "suspended", reason }, {type: "other"}]), true);
  }
});
