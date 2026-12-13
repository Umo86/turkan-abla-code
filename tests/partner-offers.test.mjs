import test from "node:test";
import assert from "node:assert/strict";

import { rowToPartnerOffer, sanitizePartnerOfferUrl } from "../src/lib/partnerOffers.ts";

test("partner offer urls must be real web destinations", () => {
  assert.equal(sanitizePartnerOfferUrl("https://partner.example/print?ref=ta"), "https://partner.example/print?ref=ta");
  assert.equal(sanitizePartnerOfferUrl("http://partner.example"), "http://partner.example/");
  // The dangerous and the broken both come back null - never a clickable CTA.
  assert.equal(sanitizePartnerOfferUrl("javascript:alert(1)"), null);
  assert.equal(sanitizePartnerOfferUrl("data:text/html,hi"), null);
  assert.equal(sanitizePartnerOfferUrl("partner.example"), null);
  assert.equal(sanitizePartnerOfferUrl(""), null);
  assert.equal(sanitizePartnerOfferUrl(undefined), null);
});

test("rowToPartnerOffer maps snake_case and defaults the blanks", () => {
  const offer = rowToPartnerOffer({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Business card printing",
    description: null,
    category: "Printing",
    url: "https://partner.example",
    image_url: null,
    price_label: "from £29",
    sort_order: 5,
    is_active: true,
    click_count: 12,
  });
  assert.equal(offer.description, "");
  assert.equal(offer.imageUrl, "");
  assert.equal(offer.priceLabel, "from £29");
  assert.equal(offer.sortOrder, 5);
  assert.equal(offer.clickCount, 12);
  assert.equal(offer.isActive, true);
});
