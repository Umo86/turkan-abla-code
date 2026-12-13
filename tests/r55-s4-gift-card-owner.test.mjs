// r55 security S4: a gift card a business issues to a client attaches only to
// a profile that has PROVED the client's email.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("S4: the owner lookup filters on email_verified", () => {
  const src = read("src/lib/giftCardsServer.ts");
  const start = src.indexOf('.from("profiles")');
  assert.ok(start > 0);
  const lookup = src.slice(start, src.indexOf("ownerId = String(profile.id)", start) + 30);
  assert.match(lookup, /\.eq\("email", recipientEmail\)/);
  assert.match(lookup, /\.eq\("email_verified", true\)/);
  assert.match(lookup, /profile\.role === "customer" && profile\.email_verified === true/);
});
