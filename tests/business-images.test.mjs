import test from "node:test";
import assert from "node:assert/strict";

const { listImageUrl, decodeImageDataUrl, parseListPage, DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT } = await import(
  "../src/lib/businessImages.ts"
);

test("list payloads never carry inline data: URLs", () => {
  assert.match(listImageUrl("data:image/png;base64,AAAA", "b1", "logo"), /^\/api\/businesses\/b1\/logo\?v=[0-9a-z]+$/);
  assert.match(listImageUrl("data:image/webp;base64,AAAA", "b1", "header"), /^\/api\/businesses\/b1\/logo\?kind=header&v=[0-9a-z]+$/);
  // r55 S1: a third-party https URL is never passed through; the business's
  // own Blob upload is.
  assert.equal(listImageUrl("https://cdn.example.com/a.png", "b1", "logo"), "");
  const ownBiz = "11111111-1111-4111-8111-111111111111";
  const own = `https://store1.public.blob.vercel-storage.com/offer-images/${ownBiz}/1733400000000-abcdef12.jpg`;
  const env = { NODE_ENV: "production", BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_store1_secret" };
  assert.equal(listImageUrl(own, ownBiz, "logo", env), own);
  assert.equal(listImageUrl(own.replace("store1", "evil"), ownBiz, "logo", env), "");
  assert.equal(listImageUrl(own, "22222222-2222-4222-8222-222222222222", "logo", env), "");
  assert.equal(listImageUrl("/hero.jpg", "b1", "logo"), "/hero.jpg");
  assert.equal(listImageUrl("javascript:alert(1)", "b1", "logo"), "");
  assert.equal(listImageUrl("http://insecure.example.com/a.png", "b1", "logo"), "");
  assert.equal(listImageUrl(null, "b1", "logo"), "");
});

test("only raster image data URLs decode (no SVG)", () => {
  const png = decodeImageDataUrl("data:image/png;base64,iVBORw0KGgo=");
  assert.equal(png?.contentType, "image/png");
  assert.ok(png && png.bytes.length > 0);
  assert.equal(decodeImageDataUrl("data:image/svg+xml;base64,PHN2Zz4="), null);
  assert.equal(decodeImageDataUrl("https://x/y.png"), null);
});

test("pagination defaults and bounds", () => {
  assert.deepEqual(parseListPage(new URLSearchParams("")), { limit: DEFAULT_LIST_LIMIT, offset: 0 });
  assert.deepEqual(parseListPage(new URLSearchParams("limit=5000&offset=-3")), { limit: MAX_LIST_LIMIT, offset: 0 });
  assert.deepEqual(parseListPage(new URLSearchParams("limit=20&offset=40")), { limit: 20, offset: 40 });
  assert.deepEqual(parseListPage(new URLSearchParams("limit=abc")), { limit: DEFAULT_LIST_LIMIT, offset: 0 });
});

test("stored logo/header values: own Blob uploads, site paths and raster data URLs only", async () => {
  const { isAllowedStoredImage, looksLikeJpeg } = await import("../src/lib/businessImages.ts");
  assert.equal(isAllowedStoredImage(""), true);
  assert.equal(isAllowedStoredImage(null), true);
  assert.equal(isAllowedStoredImage("/massage.jpg"), true);
  // r55 (S1): a third-party https URL is no longer storable.
  assert.equal(isAllowedStoredImage("https://cdn.example.com/x.png"), false);
  assert.equal(isAllowedStoredImage("data:image/jpeg;base64,/9j/4AAQ"), true);
  assert.equal(isAllowedStoredImage("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isAllowedStoredImage("javascript:alert(1)"), false);
  assert.equal(isAllowedStoredImage("http://example.com/x.png"), false);
  assert.equal(isAllowedStoredImage("//evil.example.com/x.png"), false);
  assert.equal(isAllowedStoredImage('https://x.com/a.png" onerror="x'), false);
  assert.equal(isAllowedStoredImage(42), false);
  assert.equal(looksLikeJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), true);
  assert.equal(looksLikeJpeg(new Uint8Array([0x3c, 0x68, 0x74, 0x6d])), false);
});
