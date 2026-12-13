// r54 E1 / E18: prices show their pence; nothing rounds to whole pounds.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatMoney } from "../src/lib/markets.ts";
import { formatServicePrice } from "../src/lib/i18n/format.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("E1: exact prices, whole amounts stay short", () => {
  assert.equal(formatServicePrice(2050, "GBP", "Free"), "£20.50");
  assert.equal(formatServicePrice(950, "GBP", "Free"), "£9.50");
  assert.equal(formatServicePrice(50, "GBP", "Free"), "£0.50");
  assert.equal(formatServicePrice(2000, "GBP", "Free"), "£20");
  assert.equal(formatMoney(2050, "GBP"), "£20.50");
  // An old caller still passing the removed option cannot round any more.
  assert.equal(formatMoney(2050, "GBP", { wholeUnits: true }), "£20.50");
});

test("E1: no caller asks for whole units", () => {
  for (const rel of [
    "src/app/discover/page.tsx",
    "src/components/StaffManager.tsx",
    "src/app/customer/dashboard/page.tsx",
    "src/components/FeaturedPartners.tsx",
    "src/lib/markets.ts",
    "src/lib/i18n/format.ts",
  ]) {
    assert.doesNotMatch(read(rel), /wholeUnits/, rel);
  }
});

test("E18: offer wizard chips use formatted money, not the raw number", () => {
  const src = read("src/components/OffersManager.tsx");
  assert.doesNotMatch(src, /\{currencySymbol\}\{svc\.price\}/);
  assert.doesNotMatch(src, /\{currencySymbol\}\{offer\.(originalPrice|discountedPrice|giftCardValue)\}/);
  assert.match(src, /\(\{money\(svc\.price\)\}\)/);
  assert.equal(formatMoney(Math.round(22.5 * 100), "GBP"), "£22.50");
});
