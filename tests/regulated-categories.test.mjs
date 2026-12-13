import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { REGULATED_CATEGORIES, isRegulatedCategory } from "../src/lib/regulatedCategories.ts";
import { serviceCategories } from "../src/lib/constants.ts";
import { businessChecklistMessages } from "../src/lib/i18n/messages/businessChecklist.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("every regulated category is a real stored category", () => {
  for (const category of Object.keys(REGULATED_CATEGORIES)) assert.ok(serviceCategories.includes(category), category);
  assert.equal(isRegulatedCategory("Nails"), false);
});

test("the public API sends only the category names of the 'not yet checked' note", () => {
  const api = read("src/app/api/businesses/route.ts");
  assert.match(api, /licenceNotCheckedCategories: unreviewedRegulatedCategories\(/);
  assert.doesNotMatch(api, /licenceNumber|prescriber|authorityName|taxNumber|mersis/, "licence and tax details never leave the server");
  const page = read("src/app/business/[id]/BusinessProfileClient.tsx");
  assert.match(page, /data-licence-note/);
  assert.match(page, /public\.licenceNote/);
});

test("the note never claims a check that has not happened, and says nothing about the law", () => {
  for (const locale of ["en", "tr"]) {
    const dict = businessChecklistMessages[locale];
    const note = dict["public.licenceNote"];
    assert.ok(note.length > 0);
    for (const key of Object.keys(dict)) {
      assert.doesNotMatch(dict[key], /\bverified\b|\bdoğrulandı\b|\bapproved\b|\bonaylandı\b/i, `${locale} ${key} must not say verified/approved`);
    }
  }
  assert.match(businessChecklistMessages.en["public.licenceNote"], /not yet been checked/);
  assert.match(businessChecklistMessages.tr["public.licenceNote"], /henüz .*kontrol edilmedi/);
});

test("admin review route: admins only, audited, needs details; a country change keeps card payments honest", () => {
  const route = read("src/app/api/admin/business-review/route.ts");
  assert.match(route, /await requireAdmin\(request\)/);
  assert.match(route, /writeAdminAudit\(.*businessLicence\.reviewed/s);
  assert.match(route, /There are no licence details to review yet/);
  assert.match(route, /decideCountry\(current, wanted, true\)/);
  // The plans are the same everywhere, so nothing about billing conflicts; a
  // move to a country without Stripe (Turkey) falls back to pay-at-the-salon.
  assert.match(route, /cardAvailableInCountry\(decision\.country\) \? \{\} : \{ payment_methods: "cash" \}/);
  assert.doesNotMatch(route, /listing_status/, "a country change never publishes or hides a page");
  assert.match(read("src/app/gs/components/BusinessesTab.tsx"), /\/api\/admin\/business-review/);
});
