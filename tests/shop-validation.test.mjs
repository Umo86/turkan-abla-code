import { test } from "node:test";
import assert from "node:assert/strict";
import { basketQuantities, validStock, validPriceMinor } from "../src/lib/shopValidation.ts";
test("stock includes reserved units", () => {
  for(const n of [null, "", -1, 0.1, NaN, 1000001]) assert.equal(validStock(n),false);
  assert.ok(validStock(0) && validStock(1000000) && validStock(5,5));
  assert.equal(validStock(4,5),false);
});
test("price in minor units", () => {
  for(const n of [0, -1, 1.5, 100000001, Infinity, "1"]) assert.equal(validPriceMinor(n),false);
  assert.ok(validPriceMinor(1) && validPriceMinor(100000000));
});
test("validate individual lines and combined quantities", () => {
  const line = quantity => ({ productId: "item", quantity });
  for(const n of [0,-1,0.5,98,"2",null]) assert.throws(()=>basketQuantities([line(2),line(n)]));
  assert.equal(basketQuantities([line(2),line(97)]).get("item"),99);
});
