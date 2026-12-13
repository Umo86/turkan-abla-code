import test from "node:test";
import assert from "node:assert/strict";

import { serviceCategories, londonBoroughs } from "../src/lib/constants.ts";
import {
  SEO_CATEGORIES, SEO_CITIES, LONDON_AREAS,
  slugifySeo, categoryFromSlug, cityFromSlug, areaFromSlug, resolvePlace, localSeoPath,
  toSeoBusiness, matchBusinesses, countCombos, dealSummary, foldPlace, copyVars, discoverHref,
} from "../src/lib/seo/localSeo.ts";

test("every real category has a page except Other, and slugs are unique and URL-safe", () => {
  const expected = serviceCategories.filter((name) => name !== "Other");
  assert.deepEqual(SEO_CATEGORIES.map((c) => c.name), expected, "a category added to constants.ts needs wording in CATEGORY_COPY");
  const slugs = SEO_CATEGORIES.map((c) => c.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const slug of slugs) assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test("slug <-> category round trips, including ampersands", () => {
  assert.equal(slugifySeo("Lashes & Brows"), "lashes-and-brows");
  assert.equal(slugifySeo("Spa & Massage"), "spa-and-massage");
  for (const category of SEO_CATEGORIES) {
    assert.equal(categoryFromSlug(category.slug)?.name, category.name);
  }
  assert.equal(categoryFromSlug("other"), null);
  assert.equal(categoryFromSlug("Hair Styling"), null, "stored names are not slugs");
});

test("cities map both ways and use the stored spellings", () => {
  assert.deepEqual(SEO_CITIES.map((c) => c.slug), ["london", "istanbul", "ankara", "izmir", "antalya"]);
  assert.equal(cityFromSlug("izmir")?.name, "Izmir", "stored value stays ASCII - see locations.ts");
  assert.equal(cityFromSlug("izmir")?.trName, "İzmir");
  assert.equal(cityFromSlug("paris"), null);
});

test("every London borough has a unique slug, a Turkish locative and resolves", () => {
  const london = cityFromSlug("london");
  assert.equal(LONDON_AREAS.length, Object.keys(londonBoroughs).length);
  const slugs = LONDON_AREAS.map((a) => a.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const area of LONDON_AREAS) {
    assert.equal(areaFromSlug(london, area.slug)?.name, area.name);
    assert.ok(area.trLocative.startsWith(area.name.split(" and ")[0]) || area.trLocative.length > 0);
    assert.ok(!/undefined/.test(area.trLocative));
  }
  assert.equal(areaFromSlug(london, "enfield")?.trLocative, "Enfield’de");
  assert.equal(areaFromSlug(cityFromSlug("istanbul"), "enfield"), null, "boroughs only exist under London");
});

test("resolvePlace rejects anything that is not a real page", () => {
  const place = resolvePlace("lashes-and-brows", "london", "enfield");
  assert.equal(place?.category.name, "Lashes & Brows");
  assert.equal(place?.area?.name, "Enfield");
  assert.equal(localSeoPath(place.category, place.city, place.area), "/services/lashes-and-brows/london/enfield");
  assert.equal(resolvePlace("lashes-and-brows", "london")?.area, null);
  assert.equal(resolvePlace("lashes-and-brows", "london", "narnia"), null);
  assert.equal(resolvePlace("lashes-and-brows", "nowhere"), null);
  assert.equal(resolvePlace("kuafor", "london"), null);
});

test("discoverHref carries stored English values", () => {
  const place = resolvePlace("spa-and-massage", "london", "kensington-and-chelsea");
  assert.equal(discoverHref(place), "/discover?category=Spa+%26+Massage&city=London&area=Kensington+and+Chelsea");
});

test("copy variables are locale-shaped and never glue a suffix to a placeholder", () => {
  const place = resolvePlace("hair-styling", "london", "enfield");
  assert.deepEqual(copyVars(place, "en"), {
    plural: "hair stylists", pluralCap: "Hair stylists", place: "Enfield",
    inPlace: "in Enfield", inPlaceFull: "in Enfield, London",
  });
  const tr = copyVars(place, "tr");
  assert.equal(tr.plural, "kuaförler");
  assert.equal(tr.pluralCap, "Kuaförler");
  assert.equal(tr.inPlace, "Enfield’de");
  assert.equal(copyVars(resolvePlace("barbering", "izmir"), "tr").pluralCap, "Berberler");
  assert.equal(copyVars(resolvePlace("barbering", "izmir"), "tr").inPlace, "İzmir’de");
  assert.equal(copyVars(resolvePlace("pedicure", "izmir"), "tr").pluralCap, "Pedikür uzmanları");
});

const row = (over = {}) => ({
  id: "b1", slug: "rose-lashes", business_name: "Rose Lashes", borough: "", header_image: "", logo: "",
  rating_sum: 9, rating_count: 2,
  matching_profile: { country: "GB", city: "London", localArea: "Enfield", services: [{ category: "Lashes & Brows" }, { category: "Waxing" }] },
  extra: { primaryCategory: "Lashes & Brows", offPeakDiscounts: [{ id: "x", label: "q", discountPercent: 20, days: ["Monday"], startTime: "10:00", endTime: "12:00" }] },
  ...over,
});

test("businesses are matched by category, city and borough", () => {
  const rose = toSeoBusiness(row());
  const istanbul = toSeoBusiness(row({
    id: "b2", slug: "", business_name: "Güzel Kirpik",
    matching_profile: { country: "TR", city: "İstanbul", services: [{ category: "Lashes & Brows" }] }, extra: {},
  }));
  const boroughOnly = toSeoBusiness(row({ id: "b3", business_name: "Hackney Wax", matching_profile: { city: "Hackney", services: [{ category: "Waxing" }] }, extra: {} }));
  const all = [rose, istanbul, boroughOnly];

  const names = (slug, city, area) => matchBusinesses(all, resolvePlace(slug, city, area)).map((b) => b.name);
  assert.deepEqual(names("lashes-and-brows", "london"), ["Rose Lashes"]);
  assert.deepEqual(names("lashes-and-brows", "london", "enfield"), ["Rose Lashes"]);
  assert.deepEqual(names("lashes-and-brows", "london", "hackney"), []);
  assert.deepEqual(names("waxing", "london"), ["Rose Lashes", "Hackney Wax"]);
  assert.deepEqual(names("waxing", "london", "hackney"), ["Hackney Wax"], "a stored city that is a borough still counts");
  assert.deepEqual(names("lashes-and-brows", "istanbul"), ["Güzel Kirpik"], "İstanbul folds to the stored Istanbul");
  assert.deepEqual(names("barbering", "london"), []);

  assert.equal(istanbul.handle, "b2", "falls back to the id when there is no slug");
  assert.deepEqual(dealSummary(all), { count: 1, percent: 20 });

  const combos = countCombos(all).map((c) => `${c.category.slug}/${c.city.slug}${c.area ? `/${c.area.slug}` : ""}:${c.count}`);
  assert.ok(combos.includes("lashes-and-brows/london:1"));
  assert.ok(combos.includes("lashes-and-brows/london/enfield:1"));
  assert.ok(combos.includes("waxing/london:2"));
  assert.ok(!combos.some((c) => c.startsWith("barbering")), "no empty combinations");
});

test("foldPlace ignores case, diacritics and the Turkish dotted/dotless i", () => {
  assert.equal(foldPlace("İstanbul"), "istanbul");
  assert.equal(foldPlace("IZMIR"), "izmir");
  assert.equal(foldPlace("Muğla"), "mugla");
});

test("a row with no name yields no listing", () => {
  assert.equal(toSeoBusiness(row({ business_name: "", company_name: "" })), null);
});
