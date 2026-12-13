// Round-5 findings G1-G10 on r58 (own Stripe keys, the £9 set-up service).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8");

function walk(dir) {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) return walk(rel);
    return /\.(ts|tsx)$/.test(name) ? [rel] : [];
  });
}

/** Every call `name(...)` in a source, with its top-level argument count. */
function calls(source, name) {
  const found = [];
  let i = 0;
  while ((i = source.indexOf(`${name}(`, i)) !== -1) {
    const before = source.slice(Math.max(0, i - 16), i);
    const lineStart = source.lastIndexOf("\n", i);
    if (/function\s*$/.test(before) || /[\w.]$/.test(before) || /import/.test(source.slice(lineStart, i))) {
      i += 1;
      continue;
    }
    let j = i + name.length + 1;
    let depth = 1;
    let args = 1;
    let quote = null;
    for (; j < source.length && depth > 0; j++) {
      const c = source[j];
      if (quote) {
        if (c === "\\") j++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      else if (c === "," && depth === 1) args++;
    }
    found.push({ line: source.slice(0, i).split("\n").length, args, text: source.slice(i, j) });
    i = j;
  }
  return found;
}

// ---------------------------------------------------------------------------
// G6: every publicErrorMessage call passes the reader's locale
// ---------------------------------------------------------------------------

test("G6: every publicErrorMessage call passes a locale (rate-limit and infra text translated)", () => {
  const missing = [];
  for (const file of walk("src")) {
    if (file === "src/lib/publicError.ts") continue;
    for (const call of calls(read(file), "publicErrorMessage")) {
      if (call.args < 3) missing.push(`${file}:${call.line}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("G6: review replies answer in the request's language", () => {
  const src = read("src/app/api/business/reviews/route.ts");
  assert.match(src, /function failure\(error: unknown, t: T, fallback: string, locale: Locale\)/);
  assert.match(src, /publicErrorMessage\(error, fallback, locale\)/);
  assert.equal((src.match(/return failure\(error, t, t\("[^"]+"\), locale\);/g) || []).length, 3);
  const crm = read("src/lib/crm/crmApi.ts");
  assert.match(crm, /publicErrorMessage\(error, t\(fallbackKey\), crmLocales\.get\(t\)\)/);
  const api = read("src/lib/i18n/messages/api.ts");
  assert.match(api, /"common\.tooManyRequests": "Çok fazla istek/);
});

// ---------------------------------------------------------------------------
// G8: with own keys in use, the Connect card does not say "Not set up yet"
// ---------------------------------------------------------------------------

test("G8: the Connect card says own keys are in use instead of 'Not set up yet'", () => {
  const pieces = read("src/components/PayoutsPieces.tsx");
  const card = pieces.slice(pieces.indexOf("export function SetupStatusCard"));
  assert.match(card, /if \(ownKeysInUse && state === "not_started"\) \{/);
  const inUse = card.slice(card.indexOf("if (ownKeysInUse"), card.indexOf("const step"));
  assert.match(inUse, /payoutsTab\.ownKeysInUse\.title/);
  assert.doesNotMatch(inUse, /state\.not_started/);
  const tab = read("src/components/PayoutsTab.tsx");
  assert.match(tab, /setOwnKeysInUse\(ownKeys\.usable === true\)/, "from connect-status (usable keys only)");
  assert.match(tab, /window\.addEventListener\(OWN_KEYS_CHANGED_EVENT/, "follows a save/remove in the card above");
  assert.match(tab, /ownKeysInUse=\{ownKeysInUse\}/);
  assert.match(read("src/components/OwnStripeKeys.tsx"), /dispatchEvent\(new CustomEvent\(OWN_KEYS_CHANGED_EVENT, \{ detail: \{ usable: next\.usable === true \} \}\)\)/);
  const messages = read("src/lib/i18n/messages/payouts.ts");
  assert.match(messages, /"payoutsTab\.ownKeysInUse\.title": "Not needed — your own Stripe keys are in use"/);
  assert.match(messages, /"payoutsTab\.ownKeysInUse\.title": "Gerekmiyor — kendi Stripe anahtarlarınız kullanılıyor"/);
});

// ---------------------------------------------------------------------------
// G5: the save rate limit is "too many attempts", not "sign in again"
// ---------------------------------------------------------------------------

test("G5: refusals map to their own codes; 429 is too_many_requests with EN/TR text", async () => {
  const { requestRefusalCode } = await import("../src/lib/businessStripeKeys.ts");
  assert.equal(requestRefusalCode(429), "too_many_requests");
  assert.equal(requestRefusalCode(403), "forbidden");
  assert.equal(requestRefusalCode(401), "auth");
  assert.equal(requestRefusalCode(500), "failed");
  for (const file of ["src/app/api/stripe/own-keys/route.ts", "src/app/api/stripe/setup-service/route.ts"]) {
    const src = read(file);
    assert.match(src, /const code = requestRefusalCode\(status\);/, file);
    assert.doesNotMatch(src, /: "auth"/, file);
  }
  const { ownStripeKeysMessages: m } = await import("../src/lib/i18n/messages/ownStripeKeys.ts");
  for (const key of ["ownKeys.error.too_many_requests", "ownKeys.error.forbidden", "setupService.error.too_many_requests", "setupService.error.forbidden", "setupService.error.auth"]) {
    assert.ok(m.en[key] && m.tr[key], key);
    if (key !== "setupService.error.auth") assert.doesNotMatch(m.en[key], /sign in/i, key);
  }
  assert.match(m.en["ownKeys.error.too_many_requests"], /Too many attempts/);
  assert.match(m.tr["ownKeys.error.too_many_requests"], /Çok fazla deneme/);
});

// ---------------------------------------------------------------------------
// G10: format errors name the site's prefixes; permissions use the list's words
// ---------------------------------------------------------------------------

test("G10: missing-permission errors use the permission list's names", async () => {
  const { requiredPermissionLabel, permissionFromStripeMessage, REQUIRED_PERMISSIONS } = await import("../src/lib/businessStripeKeys.ts");
  assert.equal(requiredPermissionLabel("rak_refund_write"), "Charges: Write");
  assert.equal(requiredPermissionLabel("rak_charge_read"), "Charges: Read");
  assert.equal(requiredPermissionLabel("rak_webhook_write"), "Webhook Endpoints: Write");
  assert.equal(requiredPermissionLabel("rak_payment_intent_write"), "PaymentIntents: Write");
  assert.equal(requiredPermissionLabel("rak_checkout_session_write"), "Checkout Sessions: Write");
  assert.equal(permissionFromStripeMessage("Having the 'rak_refund_write' permission would allow this request to continue."), "Charges: Write");
  const listed = new Set(REQUIRED_PERMISSIONS.map((p) => p.resource));
  for (const rak of ["rak_payment_intent_write", "rak_setup_intent_write", "rak_customer_write", "rak_payment_method_read", "rak_refund_write", "rak_checkout_session_write", "rak_coupon_write", "rak_event_read", "rak_webhook_write", "rak_account_read"]) {
    assert.ok(listed.has(requiredPermissionLabel(rak).split(":")[0]), rak);
  }
});

test("G10: a test site's format errors name rk_test_/sk_test_/pk_test_ (EN/TR)", async () => {
  const { ownStripeKeysMessages: m } = await import("../src/lib/i18n/messages/ownStripeKeys.ts");
  for (const lang of ["en", "tr"]) {
    assert.match(m[lang]["ownKeys.error.secret_format.test"], /rk_test_.*sk_test_/);
    assert.doesNotMatch(m[lang]["ownKeys.error.secret_format.test"], /_live_/);
    assert.match(m[lang]["ownKeys.error.publishable_format.test"], /pk_test_/);
    assert.doesNotMatch(m[lang]["ownKeys.error.publishable_format.test"], /_live_/);
  }
  const ui = read("src/components/OwnStripeKeys.tsx");
  assert.match(ui, /if \(siteMode === "test" && testKey in ownStripeKeysMessages\.en\) return t\(testKey as never\);/);
  assert.match(ui, /errorText\(t, data\.code, data\.permission, status\?\.siteMode\)/);
});
