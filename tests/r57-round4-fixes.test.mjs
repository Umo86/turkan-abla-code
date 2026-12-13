// Round-4 findings F1-F4 on r57.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function unsafeFrom(path) {
  const m = read(path).match(/\/<\\s\*script\|javascript:\|(.+?)\|<\\s\*iframe\/i/);
  assert.ok(m, `pattern found in ${path}`);
  return new RegExp(`<\\s*script|javascript:|${m[1]}|<\\s*iframe`, "i");
}

for (const path of ["src/lib/reviewReplies.ts", "src/lib/validation.ts"]) {
  test(`F1 ${path}: ordinary text with '=' passes, tag handlers still refused`, () => {
    const unsafe = unsafeFrom(path);
    for (const ok of ["Mondays = half price", "condition=excellent", "BONUS=10", "Teşekkürler, onlar = harika"]) {
      assert.equal(unsafe.test(ok), false, ok);
    }
    for (const bad of ['<img src=x onerror=alert(1)>', "<div onclick = 'x'>", "<script>x</script>", "javascript:alert(1)", "<iframe src=x>"]) {
      assert.equal(unsafe.test(bad), true, bad);
    }
  });
}

test("F2: a partial Stripe stop marks the items that did stop, then still fails", () => {
  const src = read("src/lib/accountBillingStopServer.ts");
  assert.match(src, /if \(error instanceof BillingStopError\) await markStoppedItems\(admin, businessId, sources, error\.partial\);\s*\n\s*throw error;/);
  assert.match(src, /\.eq\("stripe_subscription_id", planId\)/);
  const api = read("src/lib/i18n/messages/api.ts");
  assert.match(api, /so your account has not been deleted/);
  assert.match(api, /bu yüzden hesabınız silinmedi/);
});

test("F3: rate-limit message is translated", () => {
  assert.match(read("src/lib/publicError.ts"), /common\.tooManyRequests/);
  assert.equal((read("src/lib/i18n/messages/api.ts").match(/"common\.tooManyRequests":/g) || []).length, 2);
});

test("F4: the reply box does not cut emoji at half the limit", () => {
  assert.match(read("src/components/ReviewsManager.tsx"), /maxLength=\{REVIEW_REPLY_MAX \* 2\}/);
});
