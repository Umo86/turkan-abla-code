// r28 fix 10: a free service (and a business whose cheapest service is free)
// shows the translated "Free", never "£0" / "From £0".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { formatServicePrice } from "../src/lib/i18n/format.ts";
import { commonMessages } from "../src/lib/i18n/messages/common.ts";
import { homeMessages } from "../src/lib/i18n/messages/home.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, "utf8");

test("the one formatter: 0 is the Free label; anything else is money as before", () => {
  assert.equal(formatServicePrice(0, "GBP", "Free"), "Free");
  assert.equal(formatServicePrice(0, "TRY", "Ücretsiz"), "Ücretsiz");
  // A missing price is not a free one (final check r28).
  assert.equal(formatServicePrice(Number.NaN, "GBP", "Free"), "");
  assert.equal(formatServicePrice(Math.round(Number(undefined) * 100), "GBP", "Free"), "");
  assert.equal(formatServicePrice(null, "GBP", "Free"), "");
  assert.equal(formatServicePrice(Number.POSITIVE_INFINITY, "GBP", "Free"), "");
  assert.equal(formatServicePrice(0.4, "GBP", "Free"), "Free", "rounds to 0");
  assert.equal(formatServicePrice(3500, "GBP", "Free"), "£35");
  assert.equal(formatServicePrice(3550, "GBP", "Free"), "£35.50");
  assert.equal(formatServicePrice(3550, "EUR", "Free"), "€35.50");
  assert.equal(commonMessages.en["price.free"], homeMessages.en["home.business.freePrice"]);
  assert.equal(commonMessages.tr["price.free"], homeMessages.tr["home.business.freePrice"]);
});

test("every service-price display that could show 0 goes through it", () => {
  assert.match(read("src/components/StaffManager.tsx"), /formatServicePrice\(service\.priceMinor, service\.currency, t\("price\.free"\)\)/);
  const discover = read("src/app/discover/page.tsx");
  assert.equal((discover.match(/formatPrice\(business\.startingPriceMinor, business\.currency, t\("home\.business\.freePrice"\)\)/g) || []).length, 2);
  assert.match(discover, /return formatServicePrice\(amountMinor, currency, freeLabel\);/);
  assert.match(read("src/components/FeaturedPartners.tsx"), /return formatServicePrice\(amountMinor, currency, freeLabel\);/);
  for (const file of ["src/components/TodaysDeals.tsx", "src/components/QuietTimeDeals.tsx"]) {
    const source = read(file);
    assert.match(source, /business\.startingPriceMinor === 0 \?/, file);
    assert.match(source, /return formatServicePrice\(minor, currency, ""\);/, file);
  }
  const customer = read("src/app/customer/dashboard/page.tsx");
  assert.match(customer, /item\.startingPriceMinor === 0\s*\? t\("price\.free"\)/);
  assert.doesNotMatch(customer, /\(item\.startingPriceMinor \/ 100\)\.toFixed\(0\)/);
  assert.match(read("src/app/business/[id]/BusinessProfileClient.tsx"), /formatServicePrice\(Math\.round\(Number\(provider\.serviceDetails\.price\) \* 100\), pageCurrency, freePriceLabel\)/);
  assert.match(read("src/app/business/[id]/BusinessProfileClient.tsx"), /const freePriceLabel = t\("price\.free"\);/);
  assert.match(read("src/components/BookingModal.tsx"), /formatServicePrice\(Math\.round\(Number\(service\.price\) \* 100\), service\.currency, t\("price\.free"\)\)/);
});
