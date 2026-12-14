import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { BOOKING_PAYMENT_METHOD_TYPES, klarnaOnIntent, KLARNA_UK_TERMS_URL } = await import("../src/lib/klarna.ts");

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// 5 Dec 2026: no commission, so nothing pays for Klarna on a platform charge,
// and on the business's own Stripe account we do not promise methods it has
// not turned on. Booking intents are card only.

test("booking intents are card only", () => {
  assert.deepEqual([...BOOKING_PAYMENT_METHOD_TYPES], ["card"]);
  const src = strip(read("../src/lib/paymentsServer.ts"));
  assert.match(src, /payment_method_types: \[\.\.\.BOOKING_PAYMENT_METHOD_TYPES\]/);
  assert.doesNotMatch(src, /"klarna"/);
});

test("the checkout note follows the intent Stripe actually created", () => {
  assert.equal(klarnaOnIntent(["klarna", "card"]), true);
  assert.equal(klarnaOnIntent(["card"]), false);
  assert.equal(klarnaOnIntent([]), false);
  assert.equal(klarnaOnIntent(null), false);
  assert.equal(klarnaOnIntent(undefined), false);
  const src = read("../src/lib/paymentsServer.ts");
  assert.equal((src.match(/klarnaAvailable: klarnaOnIntent\(/g) || []).length, 2, "both the reuse and create paths report it");
  const modal = read("../src/components/BookingModal.tsx");
  assert.match(modal, /klarnaAvailable: intent\.klarnaAvailable === true/, "the browser never guesses");
});

test("Klarna copy that remains carries the risk warning, never says unregulated, and uses no logo", () => {
  const booking = read("../src/lib/i18n/messages/booking.ts");
  const marketing = read("../src/lib/i18n/messages/marketing.ts");
  for (const text of [booking, marketing]) {
    assert.doesNotMatch(strip(text), /unregulated|düzenlenmemiş|düzenlemeye tabi olmayan/i);
  }
  const warnings = [...booking.matchAll(/"modal\.deposit\.klarna\.warning":\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(warnings.length, 2, "EN and TR");
  assert.match(warnings[0], /18\+, UK residents only\. Subject to status\. T&Cs and late fees apply\./);
  const deposit = read("../src/components/DepositPayment.tsx");
  assert.doesNotMatch(deposit, /<img|<Image|klarna[^"]*\.(svg|png)/i);
  assert.match(KLARNA_UK_TERMS_URL, /^https:\/\/www\.klarna\.com\/uk\//);
});

test("the help FAQ no longer promises Klarna on bookings", () => {
  const m = read("../src/lib/i18n/messages/marketing.ts");
  const entry = m.match(/"help\.faq\.klarna\.a":[\s\S]*?",\r?\n/)?.[0] ?? "";
  assert.match(entry, /Not at the moment/);
  const hosted = read("../src/app/api/checkout/session/route.ts") + read("../src/app/api/checkout/route.ts");
  assert.doesNotMatch(hosted, /payment_method_types/, "if these ever pin methods, revisit the help FAQ");
});
