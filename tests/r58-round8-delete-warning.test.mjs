// Round 8 K2: the customer's delete screen says upcoming bookings are cancelled and late payments (deposit or full) kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
test("customer delete warning exists in EN and TR and is shown to customers only", () => {
  const msgs = read("src/lib/i18n/messages/customer.ts");
  assert.equal((msgs.match(/"profile\.danger\.customerBookings":/g) || []).length, 2);
  assert.match(msgs, /Anything you paid online for them will be refunded[^"]*those payments are kept/);
  assert.doesNotMatch(msgs, /those deposits are kept/);
  assert.match(msgs, /çevrimiçi yaptığınız ödemeler iade edilir[^"]*randevuların ödemesi iade edilmez/);
  assert.match(read("src/components/ProfilePage.tsx"), /role !== "business" && role !== "staff" && \(\s*<p[^>]*>\{t\("profile\.danger\.customerBookings"\)\}/);
});
