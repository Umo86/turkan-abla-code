// r55 security S1: business logo/header images may only be the business's own
// Vercel Blob uploads (besides site paths and raster data: URLs), and the logo
// route never redirects off-site.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isAllowedStoredImage, logoRedirectTarget } from "../src/lib/businessImages.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const BIZ = "7e570000-0000-4000-8000-000000000002";
const OTHER = "7e570000-0000-4000-8000-000000000009";
const ENV = { BLOB_STORE_ID: "abc123", NODE_ENV: "production" };
const OWN = `https://abc123.public.blob.vercel-storage.com/offer-images/${BIZ}/1765000000000-deadbeef.jpg`;

test("S1: only this business's own Blob upload is an allowed https image", () => {
  assert.equal(isAllowedStoredImage(OWN, BIZ, ENV), true);
  for (const bad of [
    "https://attacker.example/landing",
    "https://cdn.example.com/x.png",
    OWN.replace(BIZ, OTHER),
    OWN.replace("abc123", "evilstore"),
    OWN.replace("https://", "http://"),
  ]) assert.equal(isAllowedStoredImage(bad, BIZ, ENV), false, bad);
  // Without a business id no https URL passes at all.
  assert.equal(isAllowedStoredImage(OWN, "", ENV), false);
  assert.equal(isAllowedStoredImage(OWN, undefined, ENV), false);
  // What the app legitimately stores keeps working.
  assert.equal(isAllowedStoredImage("", BIZ, ENV), true);
  assert.equal(isAllowedStoredImage(null, BIZ, ENV), true);
  assert.equal(isAllowedStoredImage("/massage.jpg", BIZ, ENV), true);
  assert.equal(isAllowedStoredImage("data:image/jpeg;base64,/9j/4AAQ", BIZ, ENV), true);
  assert.equal(isAllowedStoredImage("data:image/svg+xml;base64,PHN2Zz4=", BIZ, ENV), false);
  assert.equal(isAllowedStoredImage("//evil.example.com/x.png", BIZ, ENV), false);
});

test("S1: the logo route redirects only to the business's own upload, else 404", () => {
  assert.equal(logoRedirectTarget(OWN, BIZ, ENV), OWN);
  assert.equal(logoRedirectTarget("https://attacker.example/landing", BIZ, ENV), null);
  assert.equal(logoRedirectTarget(OWN, OTHER, ENV), null);
  assert.equal(logoRedirectTarget("data:image/png;base64,AAAA", BIZ, ENV), null);
  const route = read("src/app/api/businesses/[id]/logo/route.ts");
  assert.ok(!/NextResponse\.redirect\(value/.test(route), "never redirects to the raw stored value");
  assert.match(route, /const target = logoRedirectTarget\(value, String\(row\.id\)\);/);
  assert.match(route, /return target \? NextResponse\.redirect\(target, 302\) : new NextResponse\(null, \{ status: 404 \}\);/);
});

test("S1: both write routes validate with the business id, server-side", () => {
  const profile = read("src/app/api/account/business-profile/route.ts");
  assert.match(profile, /isAllowedStoredImage\(columns\[key\], user\.uid\)/);
  // A legacy value re-sent unchanged is dropped, a new foreign one refused.
  assert.match(profile, /delete columns\[key\];/);
  assert.match(profile, /t\("account\.imageInvalid"\)/);
  const setup = read("src/app/api/account/business-setup/route.ts");
  assert.match(setup, /isAllowedStoredImage\(header, user\.uid\)/);
  assert.match(setup, /isAllowedStoredImage\(logo, user\.uid\)/);
});

test("S1: migration 0067 pins logo/header to the Blob host pattern, NOT VALID, reporting violators", () => {
  const sql = read("supabase/migrations/0067_security_fixes.sql");
  const code = sql.replace(/--[^\n]*/g, "");
  const blob = "'^https://[a-z0-9-]+\\.public\\.blob\\.vercel-storage\\.com/offer-images/' || id::text || '/[0-9]{10,16}-[0-9a-f]{8}\\.jpg$'";
  for (const col of ["logo", "header_image"]) {
    const name = `businesses_${col}_own_image_check`;
    assert.ok(code.includes(`drop constraint if exists ${name}`), `${name} idempotent`);
    const start = code.indexOf(`add constraint ${name} check (`);
    assert.ok(start > 0, name);
    const body = code.slice(start, code.indexOf(") not valid", start));
    assert.ok(body.includes(`${col} ~ (${blob})`), `${col}: own Blob folder only`);
    assert.ok(!/~ '\^https:\/\/\[\^/.test(body), `${col}: no "any https" pattern left`);
    assert.ok(body.includes("data:image/(png|jpeg|webp)"), `${col}: data URLs kept`);
  }
  // The 0035 "any https" constraints are replaced.
  assert.ok(code.includes("drop constraint if exists businesses_logo_safe_check"));
  assert.ok(code.includes("drop constraint if exists businesses_header_image_safe_check"));
  assert.equal((code.match(/\) not valid/g) || []).length, 2, "both added NOT VALID (no scan)");
  assert.ok(!/validate constraint/.test(code), "never validated here");
  // Violating rows are reported, never changed.
  assert.match(code, /raise warning '0067: % business row\(s\)/);
  assert.ok(!/update\s+public\.businesses/i.test(code), "no business row is updated");
  assert.ok(!/\bdelete\s+from\b/i.test(code));
});
