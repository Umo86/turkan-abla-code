// r56 R2: the "starts fresh" note names the extra onboarding page and the
// exact button that brings the customer back to the chosen time.
import test from "node:test";
import assert from "node:assert/strict";
import { verifyMessages } from "../src/lib/i18n/messages/verify.ts";
import { customerMessages } from "../src/lib/i18n/messages/customer.ts";

test("R2: the note quotes the real 'Save and finish my booking' button, EN and TR", () => {
  for (const locale of ["en", "tr"]) {
    const note = verifyMessages[locale]["gate.wiped.return"];
    const button = customerMessages[locale]["onboarding.finishBookingFirst"];
    assert.ok(note.includes(`"${button}"`), `${locale}: ${note}`);
  }
});
