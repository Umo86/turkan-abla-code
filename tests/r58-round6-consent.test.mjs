// Round 6: the deposit consent line under "Confirm" says only what happens -
// the deposit is paid with the booking and kept for a no-show or a late
// cancellation. No more "may be charged to your saved card" (the no-show fee
// is never taken on top of a paid deposit). EN and TR.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingMessages } from "../src/lib/i18n/messages/booking.ts";

test("deposit consent line: deposit kept on a no-show or late cancel; no saved-card charge (EN/TR)", () => {
  const en = bookingMessages.en["modal.policyConsentDeposit"];
  const tr = bookingMessages.tr["modal.policyConsentDeposit"];
  assert.match(en, /keeps your deposit/);
  assert.match(en, /cancel too late/);
  assert.doesNotMatch(en, /saved card|charged/i);
  assert.match(tr, /kapora işletmede kalır/);
  assert.match(tr, /geç iptal/);
  assert.doesNotMatch(tr, /kayıtlı kart|tahsil/i);
});
