import test from "node:test";
import assert from "node:assert/strict";

const { isAllowedSmsDestination, isAllowedContactPhone } = await import("../src/lib/smsDestinations.ts");

test("UK and Turkish mobiles are textable", () => {
  assert.equal(isAllowedSmsDestination("+447911123456"), true);
  assert.equal(isAllowedSmsDestination("+905321234567"), true);
});

test("UK premium, personal and pager ranges and landlines are not textable", () => {
  assert.equal(isAllowedSmsDestination("+449098790000"), false);
  assert.equal(isAllowedSmsDestination("+447011234567"), false);
  assert.equal(isAllowedSmsDestination("+447611234567"), false);
  assert.equal(isAllowedSmsDestination("+442071234567"), false);
  assert.equal(isAllowedSmsDestination("+902121234567"), false);
});

test("EU/EEA numbers are allowed, everything else refused", () => {
  assert.equal(isAllowedSmsDestination("+33612345678"), true); // FR
  assert.equal(isAllowedSmsDestination("+4915112345678"), true); // DE
  assert.equal(isAllowedSmsDestination("+421912345678"), true); // SK
  assert.equal(isAllowedSmsDestination("+14155550100"), false); // US
  assert.equal(isAllowedSmsDestination("+79161234567"), false); // RU
  assert.equal(isAllowedSmsDestination("+2348031234567"), false); // NG
  assert.equal(isAllowedSmsDestination("+882123456789"), false); // intl networks
  assert.equal(isAllowedSmsDestination("07911123456"), false);
  assert.equal(isAllowedSmsDestination(""), false);
});

test("contact numbers allow any country's number (5 Dec 2026), but not UK/TR premium ranges", () => {
  assert.equal(isAllowedContactPhone("+442071234567"), true);
  assert.equal(isAllowedContactPhone("+902121234567"), true);
  assert.equal(isAllowedContactPhone("+449098790000"), false);
  assert.equal(isAllowedContactPhone("+448712345678"), false);
  assert.equal(isAllowedContactPhone("+909001234567"), false);
  // Anyone in any country may sign up: a US, UAE or Australian number is fine.
  assert.equal(isAllowedContactPhone("+14155550100"), true);
  assert.equal(isAllowedContactPhone("+971501234567"), true);
  assert.equal(isAllowedContactPhone("+61412345678"), true);
  // Not a real calling code / not a number.
  assert.equal(isAllowedContactPhone("+999123456789"), false);
  assert.equal(isAllowedContactPhone("07700900123"), false);
  // Texts still go only to the destinations isAllowedSmsDestination allows.
  assert.equal(isAllowedSmsDestination("+14155550100"), false);
});
