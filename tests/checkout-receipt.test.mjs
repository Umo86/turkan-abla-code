import test from "node:test";
import assert from "node:assert/strict";
import { completedCreditOrder } from "../src/lib/checkoutReceipt.ts";

const receipt = {
  id: "mine", quote: { totalMinor: 0 }, paymentStatus: "paid",
  reservationStatus: "fulfilled", orderStatus: "processing"
};
test("fully covered checkout accepts only a matching, fulfilled, zero-total order", () => {
  assert.equal(completedCreditOrder([receipt], "mine"), receipt);
  assert.equal(completedCreditOrder([receipt], "other"), null);
  for (const change of [{reservationStatus:"reserved"}, {paymentStatus:"failed"}, {orderStatus:"cancelled"}, {quote:{totalMinor:1}}]) {
    assert.equal(completedCreditOrder([{...receipt, ...change}], "mine"), null);
  }
});
