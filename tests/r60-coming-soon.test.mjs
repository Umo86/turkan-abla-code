// r60: the coming-soon holding page matches the home hero, and the preview
// bypass has no default key in code.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(root, p), "utf8");

test("proxy: no hard-coded bypass key; unset COMING_SOON_BYPASS disables the preview", () => {
  const proxy = read("src/proxy.ts");
  assert.doesNotMatch(proxy, /ta-preview-/, "no fallback secret in code");
  assert.match(proxy, /const BYPASS_KEY = process\.env\.COMING_SOON_BYPASS \|\| "";/);
  assert.match(proxy, /if \(BYPASS_KEY && preview === BYPASS_KEY\)/, "an empty key never matches ?preview=");
});

test("coming-soon page: home hero look, noindex, links only to Instagram", () => {
  const page = read("src/app/coming-soon/page.tsx");
  assert.match(page, /src="\/hero\.jpg"/);
  assert.match(page, /hero-shade/);
  assert.match(page, /className="t-display"/);
  assert.match(page, /className="eyebrow/);
  assert.match(page, /className="btn-outline-dark"/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.doesNotMatch(page, /from "next\/link"|<Link\b/, "no links into the site");
  const hrefs = [...page.matchAll(/href=\{?"?([^\s}"]+)/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, ["INSTAGRAM_URL"]);
  assert.doesNotMatch(page, /font-bold|text-7xl/, "Playfair 400 at the display size, as on home");
});

test("coming-soon copy: same keys in EN and TR, no tagline", () => {
  const src = read("src/lib/i18n/messages/marketing.ts");
  const keys = [...src.matchAll(/"(comingSoon\.[a-zA-Z0-9]+)":/g)].map((m) => m[1]);
  const half = keys.length / 2;
  assert.ok(Number.isInteger(half) && half > 0);
  assert.deepEqual(keys.slice(0, half), keys.slice(half));
  assert.ok(!keys.includes("comingSoon.tagline"));
});

test("proxy: the preview cookie holds a hash of the key, never a fixed value", () => {
  const proxy = read("src/proxy.ts");
  assert.match(proxy, /const BYPASS_TOKEN = BYPASS_KEY \? createHash\("sha256"\)/);
  assert.match(proxy, /res\.cookies\.set\(BYPASS_COOKIE, BYPASS_TOKEN, \{/);
  assert.match(proxy, /if \(BYPASS_TOKEN && request\.cookies\.get\(BYPASS_COOKIE\)\?\.value === BYPASS_TOKEN\)/);
  assert.doesNotMatch(proxy, /BYPASS_COOKIE\)\?\.value === "1"/);
});

test("proxy: Stripe's paid-deal return page (/offers/<id>/success) is not gated, the deal page is", () => {
  const proxy = read("src/proxy.ts");
  const m = proxy.match(/const OPEN_PATTERNS = \[(.*)\];/);
  assert.ok(m, "OPEN_PATTERNS present");
  const re = /^\/offers\/[^/]+\/success\/?$/;
  assert.ok(m[1].includes(String(re).slice(1, -1)));
  assert.ok(re.test("/offers/abc123/success"));
  assert.ok(!re.test("/offers/abc123"));
  assert.ok(!re.test("/offers"));
  assert.ok(!re.test("/offers/a/b/success"));
});
