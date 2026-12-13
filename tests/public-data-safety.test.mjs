import test from "node:test";
import assert from "node:assert/strict";
import {
  isActivePublicOfferRecord,
  isProductionSafePublicRecord,
  isPublishedBusinessRecord,
} from "../src/lib/publicDataSafety.mjs";

test("production public data excludes explicit and labelled test records", () => {
  assert.equal(isProductionSafePublicRecord({ title: "Phase 3 E2E Test Deal" }, true), false);
  assert.equal(isProductionSafePublicRecord({ businessName: "Seeded Salon" }, true), false);
  assert.equal(isProductionSafePublicRecord({ businessName: "Luxe Salon", isTest: true }, true), false);
  assert.equal(isProductionSafePublicRecord({ businessName: "Luxe Salon" }, true), true);
});

test("published businesses exclude unsafe trust states", () => {
  const business = { role: "business", listingStatus: "published", trustState: "verified", businessName: "Luxe Salon" };
  assert.equal(isPublishedBusinessRecord(business, true), true);
  assert.equal(isPublishedBusinessRecord({ ...business, listingStatus: "draft" }, true), false);
  assert.equal(isPublishedBusinessRecord({ ...business, trustState: "suspended" }, true), false);
});

test("public offers must be active, unexpired and production safe", () => {
  const offer = { title: "Summer colour saving", status: "active", expiresAt: "2099-01-01T00:00:00.000Z" };
  assert.equal(isActivePublicOfferRecord(offer, Date.now(), true), true);
  assert.equal(isActivePublicOfferRecord({ ...offer, title: "E2E offer" }, Date.now(), true), false);
  assert.equal(isActivePublicOfferRecord({ ...offer, expiresAt: "2020-01-01T00:00:00.000Z" }, Date.now(), true), false);
});
