// r56 R10: the /<slug> booking link page shows the same cancellation policy
// line as /business/<id>, from one shared function.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cancellationPolicyText } from "../src/lib/bookingRules.ts";
import { bookingMessages } from "../src/lib/i18n/messages/booking.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const tFor = (locale) => (key, vars) => {
  const entry = bookingMessages[locale][key];
  const text = typeof entry === "string" ? entry : (vars?.count === 1 ? entry.one : entry.other);
  return text.replace("{count}", String(vars?.count ?? ""));
};

test("R10: the shared text matches the policy line (EN and TR)", () => {
  assert.equal(cancellationPolicyText("", 1, "24h", tFor("en")), "Free cancellation up to 24 hours before your appointment.");
  assert.equal(cancellationPolicyText("", 1, "24h", tFor("tr")), "Randevunuzdan 24 saat öncesine kadar ücretsiz iptal.");
  assert.equal(cancellationPolicyText("", 5, "", tFor("en")), "Free cancellation up to 5 days before your appointment.");
  assert.equal(cancellationPolicyText("Call us.", 2, "48h", tFor("en")), "Call us.\nFree cancellation up to 48 hours before your appointment.");
  assert.equal(cancellationPolicyText("Call us.", 0, "free", tFor("en")), "Call us.");
  assert.equal(cancellationPolicyText("", 0, "", tFor("en")), "");
});

test("R10: both pages use the shared function", () => {
  const direct = read("src/app/book/[businessId]/page.tsx");
  assert.match(direct, /cancellationPolicyText\(/);
  assert.match(direct, /t\("profile\.cancellationPolicy"\)/);
  const profile = read("src/app/business/[id]/BusinessProfileClient.tsx");
  assert.match(profile, /import \{ cancellationPolicyText \} from "@\/lib\/bookingRules";/);
  assert.ok(!/function cancellationPolicyText\(/.test(profile), "no second copy");
});
