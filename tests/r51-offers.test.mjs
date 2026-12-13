// Audit 2026-12-06: M2, M5, M6, M7, L2 (offers) and N2 (server-side "was" price).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OFFER_MIN_PRICE,
  isOwnOfferImageUrl,
  ownBlobStoreId,
  offerUsesThisMonth,
  renewedExpiryMs,
  roundMoney,
  safeOfferImageUrl,
} from "../src/lib/offerRules.ts";
import { catalogueMessages } from "../src/lib/i18n/messages/catalogue.ts";
import { apiMessages } from "../src/lib/i18n/messages/api.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const BIZ = "7e570000-0000-4000-8000-000000000002";
const OWN = `https://abc123.public.blob.vercel-storage.com/offer-images/${BIZ}/1765000000000-deadbeef.jpg`;
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-06T12:00:00Z");

test("M7: prices are rounded before they are checked, with a floor", () => {
  assert.equal(roundMoney(0.004), 0);
  assert.equal(roundMoney(9.996), 10);
  assert.equal(roundMoney("abc"), 0);
  assert.ok(OFFER_MIN_PRICE >= 0.5);
  const src = read("src/lib/offersServer.ts");
  const i = src.indexOf("const discountedPrice = Math.max(0, roundMoney(raw.discountedPrice))");
  assert.ok(i > 0);
  assert.ok(src.indexOf("discountedPrice < OFFER_MIN_PRICE") > i, "floor checked on the rounded value");
});

test("M6: only the business's own uploads are accepted or shown", () => {
  assert.ok(isOwnOfferImageUrl(OWN, BIZ));
  for (const bad of [
    "http://evil.example/x.jpg",
    "javascript:alert(1)",
    OWN.replace(BIZ, "7e570000-0000-4000-8000-000000000009"),
    OWN.replace("https://", "http://"),
    OWN.replace(".jpg", ".svg"),
    `https://evil.com/?u=${OWN}`,
  ]) assert.equal(isOwnOfferImageUrl(bad, BIZ), false, bad);
  assert.equal(safeOfferImageUrl("http://evil.example/x.jpg", BIZ), "");
  assert.equal(safeOfferImageUrl(OWN, BIZ), OWN);
  assert.match(read("src/app/api/offers/route.ts"), /imageUrl: safeOfferImageUrl\(offer\.image_url/);
  assert.match(read("src/app/api/products/route.ts"), /isOwnOfferImageUrl\(value, businessId\)/);
  assert.match(read("src/app/api/businesses/route.ts"), /isOwnOfferImageUrl\(url, businessId\)/);
  assert.ok(!/type="url" placeholder="https:\/\/…"/.test(read("src/components/StoreManager.tsx")), "product photos are uploaded, not linked");
});

test("M2: renewing counts as a use, and a live offer is only topped up to now + plan days", () => {
  assert.equal(renewedExpiryMs({ live: false, expiresAtMs: NOW - DAY }, 7, NOW), NOW + 7 * DAY);
  assert.equal(renewedExpiryMs({ live: true, expiresAtMs: NOW + 2 * DAY }, 7, NOW), NOW + 7 * DAY, "topped up, not stacked to 9 days");
  assert.equal(renewedExpiryMs({ live: true, expiresAtMs: NOW + 7 * DAY }, 7, NOW), null, "nothing to add");
  const start = Date.parse("2026-12-01T00:00:00Z");
  assert.equal(offerUsesThisMonth([
    { created_at: "2026-12-02T10:00:00Z", extra: {} },
    { created_at: "2026-11-20T10:00:00Z", extra: { renewedAtMs: [start - 1, start + 1, start + 2] } },
    { created_at: "2026-12-03T10:00:00Z", extra: { renewedAtMs: "x" } },
  ], start), 4);
});

test("L2/M2: create and renew go through the locked database functions, with a fallback", () => {
  const src = read("src/lib/offersServer.ts");
  assert.match(src, /rpc\("create_offer_within_quota"/);
  assert.match(src, /rpc\("renew_offer_within_quota"/);
  assert.match(src, /error\?\.code === "PGRST202"/);
});

test("M5: offer checkout re-checks the business is live and on a plan with offers", () => {
  const src = read("src/app/api/checkout/route.ts");
  const check = src.indexOf("isPublishedBusinessRow(business)");
  assert.ok(check > 0 && check < src.indexOf("stripe.checkout.sessions.create"));
  assert.match(src, /canCreateOffers\(await resolveBusinessPlan/);
});

test("N2: the original price comes from the business's own active services", () => {
  const src = read("src/lib/offersServer.ts");
  assert.match(src, /const price = catalogue\.get\(line\.name\);[\s\S]{0,160}line\.price = price;/);
  assert.match(src, /if \(row\.active === false\) continue;/);
  const route = read("src/app/api/business/offers/route.ts");
  assert.equal((route.match(/await offerServiceCatalogue\(user\.uid\)/g) || []).length, 2, "create and edit");
});

test("offers: foreign or missing offers answer 404, never 200 or 500", () => {
  const route = read("src/app/api/business/offers/route.ts");
  assert.equal((route.match(/error instanceof OfferNotFoundError\) return NextResponse\.json\(\{ error: t\("boost\.offerGone"\) \}, \{ status: 404 \}\)/g) || []).length, 2);
  assert.match(read("src/lib/offersServer.ts"), /if \(!data \|\| data\.length === 0\) throw new OfferNotFoundError/);
});

test("new offer strings in both languages", () => {
  for (const key of ["offers.error.minPrice", "offers.error.imageUpload", "offers.error.unknownService", "store.product.photo"]) {
    assert.ok(catalogueMessages.en[key] && catalogueMessages.tr[key], key);
  }
  assert.ok(apiMessages.en["offers.alreadyAtMax"] && apiMessages.tr["offers.alreadyAtMax"]);
});

test("M6 (round 2): photos must sit in the app's OWN Blob store, not any store", () => {
  const env = { BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_ABC123_secretpart", NODE_ENV: "production" };
  assert.equal(ownBlobStoreId(env), "abc123");
  assert.equal(ownBlobStoreId({ BLOB_STORE_ID: "store_XyZ9" }), "xyz9");
  assert.ok(isOwnOfferImageUrl(OWN, BIZ, env));
  const otherStore = OWN.replace("abc123.", "theirstore.");
  assert.equal(isOwnOfferImageUrl(otherStore, BIZ, env), false, "a business's own Blob store is refused");
  assert.equal(safeOfferImageUrl(otherStore, BIZ, env), "");
  // No store configured: production accepts nothing, dev accepts any store.
  assert.equal(isOwnOfferImageUrl(OWN, BIZ, { NODE_ENV: "production" }), false);
  assert.ok(isOwnOfferImageUrl(otherStore, BIZ, { NODE_ENV: "development" }));
});

test("Round-2 L3: an offer quantity of 0 or below is refused, empty means no limit", () => {
  const src = read("src/lib/offersServer.ts");
  assert.match(src, /quantityBlank = raw\.quantity === undefined \|\| raw\.quantity === null \|\| String\(raw\.quantity\)\.trim\(\) === ""/);
  assert.match(src, /!Number\.isInteger\(quantityRaw\) \|\| quantityRaw < 1/);
  assert.match(src, /return \{ error: t\("offers\.error\.quantity"\) \}/);
  assert.ok(catalogueMessages.en["offers.error.quantity"] && catalogueMessages.tr["offers.error.quantity"]);
  assert.match(read("src/app/api/business/offers/route.ts"), /if \("error" in input\) return NextResponse\.json\(\{ error: input\.error \}, \{ status: 400 \}\)/);
});
