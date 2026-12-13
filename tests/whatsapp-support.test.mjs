import test from "node:test";
import assert from "node:assert/strict";
import { supportWhatsappUrl } from "../src/lib/whatsapp.ts";

test("supportWhatsappUrl builds a digits-only wa.me link", () => {
  assert.equal(supportWhatsappUrl("Hi there", "+44 7438 082696"), "https://wa.me/447438082696?text=Hi%20there");
});
test("supportWhatsappUrl is empty when unset", () => {
  assert.equal(supportWhatsappUrl("Hi", ""), "");
  assert.equal(supportWhatsappUrl("Hi", undefined), "");
});
