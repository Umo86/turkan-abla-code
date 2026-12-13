import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeAndFormatPhone } from "../src/lib/validation.ts";

test("sanitizeAndFormatPhone - valid E.164 formats", () => {
  assert.equal(sanitizeAndFormatPhone("+447123456789"), "+447123456789");
  assert.equal(sanitizeAndFormatPhone("+44 7123 456-789"), "+447123456789");
  assert.equal(sanitizeAndFormatPhone("+44 (0) 7123 456789"), "+447123456789");
  assert.equal(sanitizeAndFormatPhone("00447123456789"), "+447123456789");
  assert.equal(sanitizeAndFormatPhone("447123456789"), "+447123456789");
  assert.equal(sanitizeAndFormatPhone("07123456789"), "+447123456789");
});

test("sanitizeAndFormatPhone - invalid formats", () => {
  assert.equal(sanitizeAndFormatPhone(""), null);
  assert.equal(sanitizeAndFormatPhone(null), null);
  assert.equal(sanitizeAndFormatPhone(undefined), null);
  assert.equal(sanitizeAndFormatPhone("12345"), null);
  assert.equal(sanitizeAndFormatPhone("invalid"), null);
});
