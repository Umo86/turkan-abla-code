import test from "node:test";
import assert from "node:assert/strict";
import { publicWebsiteUrl } from "../src/lib/websiteLinks.ts";
import { whatsappChatUrl, whatsappShareUrl } from "../src/lib/whatsapp.ts";

test("publicWebsiteUrl drops other booking platforms", () => {
  for (const url of [
    "https://www.fresha.com/a/some-salon",
    "setmore.com/some-salon",
    "https://some-salon.setmore.com",
    "https://www.treatwell.co.uk/place/x/",
    "https://booksy.com/en-gb/1_x",
    "https://www.vagaro.com/x",
    "https://squareup.com/appointments/book/abc",
    "https://x.square.site/",
  ]) assert.equal(publicWebsiteUrl(url), "", url);
});

test("publicWebsiteUrl keeps a normal site and strips tracking params", () => {
  assert.equal(publicWebsiteUrl("https://glowsalon.co.uk/?utm_source=google&utm_medium=maps"), "https://glowsalon.co.uk");
  assert.equal(publicWebsiteUrl("glowsalon.co.uk/book?service=cut&utm_campaign=x&fbclid=1"), "https://glowsalon.co.uk/book?service=cut");
  assert.equal(publicWebsiteUrl("notfresha.com"), "https://notfresha.com");
});

test("publicWebsiteUrl rejects junk", () => {
  assert.equal(publicWebsiteUrl(""), "");
  assert.equal(publicWebsiteUrl("javascript:alert(1)"), "");
  assert.equal(publicWebsiteUrl("not a url"), "");
});

test("whatsapp links", () => {
  assert.equal(whatsappChatUrl("07123456789", "Hi there"), "https://wa.me/447123456789?text=Hi%20there");
  assert.equal(whatsappChatUrl("0532 123 45 67", "x", "TR"), "https://wa.me/905321234567?text=x");
  assert.equal(whatsappChatUrl("", "x"), "");
  assert.equal(whatsappShareUrl("a b"), "https://wa.me/?text=a%20b");
});
