// r26 fix 6, rewritten 5 Dec 2026: Turkey used to have its own pricing (no
// free plan, a flat membership). It now has the SAME plans as everywhere
// else, with no commission. The navbar CTA is plain "Start free" again, and
// help / feature pages carry one "same everywhere" note in the pricing page's
// own words.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { marketingMessages } from "../src/lib/i18n/messages/marketing.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("navbar CTA: one label for every market", () => {
  const navbar = read("src/components/Navbar.tsx");
  assert.match(navbar, /const startLabel = t\("nav\.startFree"\);/);
  assert.doesNotMatch(navbar, /usePricingNavCta|PricingMarket/);
  assert.doesNotMatch(read("src/app/pricing/page.tsx"), /PricingNavCta|PricingMarketProvider/);
});

test("one 'same everywhere' note, the pricing page's own words, no typed price", () => {
  const note = read("src/components/marketing/CountriesPricingNote.tsx");
  assert.match(note, /t\("pricing\.headline"\)/);
  assert.match(note, /t\("pricing\.countriesNote"\)/);
  assert.doesNotMatch(note, /£\s?\d|\d+\s?(GBP|TL)/);
  for (const lang of ["en", "tr"]) {
    assert.match(marketingMessages[lang]["pricing.headline"], lang === "en" ? /^No commission\. Ever\.$/ : /^Komisyon yok\. Hiçbir zaman\.$/);
    // 5 Dec 2026: no country is named - the same everywhere, billed in GBP.
    assert.doesNotMatch(marketingMessages[lang]["pricing.countriesNote"], /Turkey|Türkiye|Europe|Avrupa|UK\b|Birleşik Krallık/);
    assert.match(marketingMessages[lang]["pricing.countriesNote"], /GBP/);
    assert.doesNotMatch(marketingMessages[lang]["pricing.countriesNote"], /£|\d/);
  }
  assert.match(read("src/app/pricing/page.tsx"), /\{t\("pricing\.countriesNote"\)\}/);
});

test("help and feature pages show the note where plans, payments or jobs are described", () => {
  const help = read("src/app/help/page.tsx");
  assert.equal((help.match(/<CountriesPricingNote/g) || []).length, 3);
  assert.doesNotMatch(help, /TurkeyPricingNote/);
  assert.match(read("src/components/marketing/FeaturePage.tsx"), /<CountriesPricingNote \/>/);
  assert.match(read("src/app/business/features/page.tsx"), /<CountriesPricingNote \/>/);
  assert.match(read("src/app/business/features/customer-jobs/page.tsx"), /<CountriesPricingNote \/>/);
});
