// r28 fix 11: GET /api/businesses?id= sent the inline (base64) logo up to
// three times. The avatar copies now reference the logo's own URL.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { listImageUrl } from "../src/lib/businessImages.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

test("a data: logo becomes its short URL; a relative one stays; a third-party https one is dropped (r55 S1)", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  assert.ok(listImageUrl(`data:image/png;base64,${"A".repeat(100000)}`, id, "logo").startsWith(`/api/businesses/${id}/logo?v=`));
  assert.equal(listImageUrl("https://cdn.example.com/l.png", id, "logo"), "");
  assert.equal(listImageUrl("/hero.jpg", id, "logo"), "/hero.jpg");
  assert.equal(listImageUrl("javascript:alert(1)", id, "logo"), "");
});

test("the single-business answer sends the logo inline once at most", () => {
  const route = readFileSync(`${ROOT}src/app/api/businesses/route.ts`, "utf8");
  const single = route.slice(route.indexOf("if (id) {"), route.indexOf("const products = (productRes.data"));
  assert.match(single, /const logoForAvatar = isPublishedBusinessRow\(row\) \? listImageUrl\(row\.logo, businessId, "logo"\) : row\.logo \|\| "";/);
  assert.match(single, /avatar: \(ownerRow\?\.avatar as string\) \|\| logoForAvatar,/);
  assert.match(single, /avatar: logoForAvatar,/);
  assert.doesNotMatch(single, /avatar: [^\n]*row\.logo \|\| ""/);
});
