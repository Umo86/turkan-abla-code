// r28 fix 12e: the sign-in code help names no duration (no expiry changed).
import test from "node:test";
import assert from "node:assert/strict";
import { commonMessages } from "../src/lib/i18n/messages/common.ts";

test("true without a duration, in both languages", () => {
  assert.equal(commonMessages.en["login.code.help"], "Codes expire after a short time. Check your spam folder if it hasn’t arrived.");
  assert.equal(commonMessages.tr["login.code.help"], "Kodlar kısa süre sonra geçersiz olur. Gelmediyse spam klasörünüzü kontrol edin.");
  for (const locale of ["en", "tr"]) assert.doesNotMatch(commonMessages[locale]["login.code.help"], /minute|dakika|\d/);
});
