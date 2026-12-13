// Round 6, H4: the owner's "Card payments" line says "On" only for keys that
// really take card payments on this server (status.usable), and says why it
// is off otherwise (feature off, other Stripe mode, keys to re-enter, Stripe
// not ready). EN and TR copy for every reason.
import "./helpers/register-server-hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ownKeysChargesLabelKey } from "../src/lib/ownKeysChargesLabel.ts";
import { ownStripeKeysMessages } from "../src/lib/i18n/messages/ownStripeKeys.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const base = { featureOn: true, chargesEnabled: true, modeMismatch: false, needsReentry: false, usable: true };

test("H4: On only when usable; each unusable case names its reason", () => {
  assert.equal(ownKeysChargesLabelKey(base), "ownKeys.status.chargesOn");
  // The round-6 cases: the stored Stripe flag is true, but the keys are not usable here.
  assert.equal(ownKeysChargesLabelKey({ ...base, featureOn: false, usable: false }), "ownKeys.status.chargesOffFeature");
  assert.equal(ownKeysChargesLabelKey({ ...base, modeMismatch: true, usable: false }), "ownKeys.status.chargesOffMode");
  assert.equal(ownKeysChargesLabelKey({ ...base, needsReentry: true, usable: false }), "ownKeys.status.chargesReentry");
  assert.equal(ownKeysChargesLabelKey({ ...base, chargesEnabled: false, usable: false }), "ownKeys.status.chargesOff");
  assert.equal(ownKeysChargesLabelKey({ ...base, usable: false }), "ownKeys.status.chargesOffUnusable");
  assert.equal(ownKeysChargesLabelKey({ ...base, usable: undefined }), "ownKeys.status.chargesOffUnusable", "missing usable is never On");
});

test("H4: every label exists in EN and TR, and the off ones say Off / Kapalı", () => {
  for (const key of ["ownKeys.status.chargesOffFeature", "ownKeys.status.chargesOffMode", "ownKeys.status.chargesOffUnusable", "ownKeys.status.chargesReentry"]) {
    assert.match(ownStripeKeysMessages.en[key], /^Off — /, key);
    assert.match(ownStripeKeysMessages.tr[key], /^Kapalı — /, key);
  }
});

test("H4: the owner card uses the helper, never the raw chargesEnabled flag; precedence line only when usable", () => {
  const src = read("src/components/OwnStripeKeys.tsx");
  assert.match(src, /t\(ownKeysChargesLabelKey\(status\)\)/);
  assert.doesNotMatch(src, /status\.chargesEnabled \? t\("ownKeys\.status\.chargesOn"\)/);
  assert.match(src, /status\.usable === true && <p[^>]*>\{t\("ownKeys\.status\.precedence"\)\}/);
});
