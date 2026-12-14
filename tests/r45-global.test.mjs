import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// r45 (owner, 5 Dec 2026): "make sure the pricing is the same everywhere and
// now any one from any country [can] sign [up], so remove anything about
// other countries, but maybe have messaging around finding Turkish-speaking
// professionals anywhere."

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

const world = await import("../src/lib/worldCountries.ts");
const markets = await import("../src/lib/markets.ts");
const plans = await import("../src/lib/plans.ts");
const { makeT } = await import("../src/lib/i18n/t.ts");
const { formatGbp } = await import("../src/lib/billingCatalogue.ts");

// ---------------------------------------------------------------- the world list

test("world list: every ISO 3166-1 alpha-2 code (249) plus XK, each with EN and TR names", () => {
  const { WORLD_COUNTRIES, WORLD_COUNTRY_CODES } = world;
  assert.equal(WORLD_COUNTRIES.length, 250);
  assert.equal(new Set(WORLD_COUNTRY_CODES).size, 250, "no duplicates");
  for (const c of WORLD_COUNTRIES) {
    assert.match(c.code, /^[A-Z]{2}$/, c.code);
    assert.ok(c.name.en.trim() && c.name.tr.trim(), c.code);
    assert.match(c.callingCode, /^(\+\d{1,4})?$/, c.code);
  }
  // Spot checks across continents, in natural Turkish.
  const tr = (code) => world.worldCountryName(code, "tr");
  assert.equal(tr("GB"), "Birleşik Krallık");
  assert.equal(tr("TR"), "Türkiye");
  assert.equal(tr("DE"), "Almanya");
  assert.equal(tr("US"), "Amerika Birleşik Devletleri");
  assert.equal(tr("NL"), "Hollanda");
  assert.equal(tr("AZ"), "Azerbaycan");
  assert.equal(tr("CI"), "Fildişi Sahili");
  assert.equal(tr("CD"), "Kongo Demokratik Cumhuriyeti");
  assert.equal(tr("XK"), "Kosova");
  assert.equal(world.worldCountryName("TR", "en"), "Turkey");
  // Calling codes.
  assert.equal(world.worldCallingCode("GB"), "+44");
  assert.equal(world.worldCallingCode("TR"), "+90");
  assert.equal(world.worldCallingCode("US"), "+1");
  assert.equal(world.worldCallingCode("AQ") !== undefined, true);
});

test("the picker: UK and Turkey first, Turkish alphabetical order, accent-blind search", () => {
  const trOrder = world.sortedWorldCountries("tr").map((c) => c.code);
  assert.deepEqual(trOrder.slice(0, 2), ["GB", "TR"]);
  // "Çin" sorts after "Cezayir" in Turkish, not at the end.
  assert.ok(trOrder.indexOf("CN") > trOrder.indexOf("DZ") && trOrder.indexOf("CN") < trOrder.indexOf("DK"));
  const find = (q) => world.WORLD_COUNTRIES.filter((c) => world.matchesCountryQuery(c, q)).map((c) => c.code);
  assert.ok(find("turk").includes("TR"));
  assert.ok(find("türk").includes("TR"));
  assert.ok(find("almanya").includes("DE"));
  assert.ok(find("germany").includes("DE"));
  assert.ok(find("birlesik krallik").includes("GB"));
  assert.ok(find("+90").includes("TR"));
  assert.ok(find("de").includes("DE"), "by code");
  assert.deepEqual(find("zzzz"), []);
  // Best matches first.
  const ranked = (q) => world.WORLD_COUNTRIES.filter((c) => world.matchesCountryQuery(c, q)).sort((a, b) => world.countryMatchRank(a, q) - world.countryMatchRank(b, q)).map((c) => c.code);
  assert.ok(ranked("tür").indexOf("TR") < ranked("tür").indexOf("AT"), "Türkiye before Avusturya");
});

test("phones: compose and split E.164 for any country", () => {
  assert.equal(world.composePhone("+44", "07700 900123"), "+447700900123");
  assert.equal(world.composePhone("+90", "0532 123 45 67"), "+905321234567");
  assert.equal(world.composePhone("+1", "(415) 555-0100"), "+14155550100");
  assert.equal(world.composePhone("+39", "06 1234 5678"), "+390612345678", "Italy keeps its zero");
  assert.equal(world.composePhone("+44", "+90 532 123 45 67"), "+905321234567", "a typed code wins");
  assert.equal(world.composePhone("+44", "0090 532 123 45 67"), "+905321234567");
  assert.equal(world.composePhone("+44", ""), "");
  assert.deepEqual(world.splitPhone("+905321234567"), { callingCode: "+90", national: "5321234567" });
  assert.deepEqual(world.splitPhone("+12425551234"), { callingCode: "+1", national: "2425551234" });
  assert.equal(world.splitPhone("07700900123"), null);
});

test("anyone can sign up: every country passes every gate; junk does not", async () => {
  for (const code of ["US", "CA", "AU", "AE", "SA", "AZ", "KZ", "BR", "JP", "ZA", "TR", "GB", "DE"]) {
    assert.equal(markets.isSupportedCountry(code), true, code);
    assert.equal(markets.checkSubmittedBusinessCountry(code), "ok", code);
    assert.equal(markets.normalizeCountry(code.toLowerCase()), code, code);
  }
  assert.equal(markets.checkSubmittedBusinessCountry("XX"), "unsupported");
  const { cleanMobileWithCallingCode } = await import("../src/lib/businessFields.ts");
  assert.deepEqual(cleanMobileWithCallingCode("(415) 555-0100", "+1"), { ok: true, value: "+14155550100" });
  assert.deepEqual(cleanMobileWithCallingCode("050 123 4567", "+971"), { ok: true, value: "+971501234567" });
  assert.equal(cleanMobileWithCallingCode("0412 345 678", "+61").ok, true);
  assert.equal(cleanMobileWithCallingCode("07700900123", "+999").ok, false, "not a calling code");
  const { canonicalPhone } = await import("../src/lib/accountIdentity.ts");
  assert.equal(canonicalPhone("0412 345 678", "AU"), "+61412345678", "national numbers use the country's own code");
});

// ---------------------------------------------------------------- Stripe rule

test("card payments only where Stripe Connect supports the business's country (static list)", () => {
  const { STRIPE_CONNECT_COUNTRY_CODES, isStripeConnectCountry, takesOnlinePayments } = markets;
  assert.ok(Array.isArray(STRIPE_CONNECT_COUNTRY_CODES) && STRIPE_CONNECT_COUNTRY_CODES.length === 32);
  for (const code of ["GB", "GI", "DE", "FR", "IE", "NO", "CH", "LI"]) {
    assert.equal(isStripeConnectCountry(code), true, code);
    assert.equal(takesOnlinePayments(code), true, code);
  }
  for (const code of ["TR", "US", "AE", "AZ", "IS"]) {
    assert.equal(takesOnlinePayments(code), false, code);
  }
  assert.equal(takesOnlinePayments(undefined), true, "a row with no country is GB, as always");
});

test("cash-only is one general rule with the 'help me set this up' links", async () => {
  const { choicesForCountry } = await import("../src/lib/paymentMethods.ts");
  assert.deepEqual(choicesForCountry("TR"), ["cash"]);
  assert.deepEqual(choicesForCountry("US"), ["cash"]);
  assert.ok(choicesForCountry("GB").includes("card"));
  const chooser = read("src/components/payments/PaymentMethodsChooser.tsx");
  assert.match(chooser, /t\("pm\.noCard\.title"\)/);
  assert.doesNotMatch(chooser, /pm\.turkey/);
  const { paymentMethodsMessages } = await import("../src/lib/i18n/messages/paymentMethods.ts");
  for (const locale of ["en", "tr"]) {
    const body = paymentMethodsMessages[locale]["pm.noCard.body"];
    assert.doesNotMatch(body, /Turkey|Türkiye/, locale);
    assert.match(body, /Stripe/, locale);
  }
  assert.match(read("src/components/PayoutsPieces.tsx"), /<PaymentsHelp cardAvailable=\{false\} \/>/);
});

test("service prices: currency from the country with GBP default; plan fees always GBP", () => {
  const { currencyForCountry, BUSINESS_BILLING_CURRENCY } = markets;
  assert.equal(BUSINESS_BILLING_CURRENCY, "GBP");
  assert.equal(currencyForCountry("GB"), "GBP");
  assert.equal(currencyForCountry("TR"), "TRY");
  assert.equal(currencyForCountry("DE"), "EUR");
  assert.equal(currencyForCountry("PL"), "EUR", "unchanged for businesses already signed up");
  assert.equal(currencyForCountry("ME"), "EUR", "a euro country");
  assert.equal(currencyForCountry("US"), "GBP", "default");
  assert.equal(currencyForCountry("AE"), "GBP", "default");
  // The database only allows GBP, EUR and TRY (migration 0032): never anything else.
  for (const c of markets.BUSINESS_COUNTRIES) assert.ok(["GBP", "EUR", "TRY"].includes(c.currency), c.code);
});

test("postcodes are required only where they are universal (UK, Gibraltar, Europe)", () => {
  assert.equal(markets.postcodeRequiredIn("GB"), true);
  assert.equal(markets.postcodeRequiredIn("DE"), true);
  assert.equal(markets.postcodeRequiredIn("TR"), false);
  assert.equal(markets.postcodeRequiredIn("AE"), false);
  assert.match(read("src/lib/businessOnboarding.ts"), /cleanPostcode\(data\.postcode, country, postcodeRequiredIn\(country\)\)/);
});

// ---------------------------------------------------------------- /business/countries

test("/business/countries is a permanent (308) redirect to /business; page, links and sitemap entry gone", () => {
  const config = read("next.config.ts");
  assert.match(config, /\{ source: "\/business\/countries", destination: "\/business", permanent: true \}/);
  assert.equal(existsSync(join(root, "src/app/business/countries/page.tsx")), false);
  assert.equal(existsSync(join(root, "src/components/marketing/BusinessCountries.tsx")), false);
  assert.doesNotMatch(read("src/app/sitemap.ts"), /business\/countries/);
  // The slug stays reserved, so no business can take over the old URL.
  assert.match(read("src/lib/slug.ts"), /"countries"/);
  // No link to it anywhere in the app.
  const offenders = sourceFiles("src").filter((file) => /href=["'{`]+\/business\/countries/.test(read(file)));
  assert.deepEqual(offenders, []);
});

// ---------------------------------------------------------------- no country marketing

const MESSAGE_FILES = readdirSync(join(root, "src/lib/i18n/messages")).filter((f) => f.endsWith(".ts"));
const dictionaries = await Promise.all(
  MESSAGE_FILES.map(async (file) => {
    const mod = await import(`../src/lib/i18n/messages/${file}`);
    const dict = Object.values(mod).find((value) => value && typeof value === "object" && "en" in value && "tr" in value);
    return { file, dict };
  })
);

/** Every string of a dictionary (plural objects flattened). */
function strings(dict, locale) {
  const out = [];
  for (const [key, value] of Object.entries(dict[locale])) {
    if (typeof value === "string") out.push([key, value]);
    else if (value && typeof value === "object") for (const [form, text] of Object.entries(value)) if (typeof text === "string") out.push([`${key}.${form}`, text]);
  }
  return out;
}

test("no 'UK, Europe and Turkey' / country-list marketing in any dictionary", () => {
  const banned = [
    /UK, Europe and Turkey/i, /UK, Europe, Turkey/i, /in the UK and Europe/i, /across the UK and Turkey/i,
    /Birleşik Krallık, Avrupa ve Türkiye/, /Birleşik Krallık’ta, Avrupa’da ve Türkiye’de/,
    /Where you can join/i, /Countries we serve/i, /Hizmet verdiğimiz ülkeler/,
    /not (yet )?available (to businesses )?in Turkey/i, /Türkiye’de henüz kullanılamıyor/,
    /Gibraltar, Turkey/i,
  ];
  for (const { file, dict } of dictionaries) {
    if (!dict) continue;
    for (const locale of ["en", "tr"]) {
      for (const [key, text] of strings(dict, locale)) {
        if (key.startsWith("privacy.") || key.startsWith("cookies.")) continue;
        for (const pattern of banned) assert.doesNotMatch(text, pattern, `${file} ${locale} ${key}`);
      }
    }
  }
});

// ---------------------------------------------------------------- pricing everywhere

/** The plan facts the owner fixed (5 Dec 2026). */
test("the plans themselves: Bronze free (50/month, 5 team, no shop), Silver £20/£200, Gold £35/£300, 2-month trial", () => {
  const { PLANS, PAID_PLAN_TRIAL_MONTHS } = plans;
  assert.equal(PLANS.free.monthlyMinor, 0);
  assert.equal(PLANS.free.bookingsPerMonth, 50);
  assert.equal(PLANS.free.staffLimit, 5);
  assert.equal(PLANS.free.store, false);
  assert.equal(PLANS.small.monthlyMinor, 2000);
  assert.equal(PLANS.small.annualMinor, 20000);
  assert.equal(PLANS.big.monthlyMinor, 3500);
  assert.equal(PLANS.big.annualMinor, 30000);
  assert.equal(PAID_PLAN_TRIAL_MONTHS, 2);
  assert.equal(markets.BUSINESS_BILLING_CURRENCY, "GBP");
});

/**
 * Renders every marketing / dashboard / email string in both languages with
 * the same tokens the pages pass (PLAN_VARS in src/lib/pricingCopy.ts, built
 * here from plans.ts because pricingCopy uses "@/" imports), then checks every
 * price, trial and limit sentence against the plan facts.
 */
test("pricing consistency: every rendered string states the same prices, trial and limits", () => {
  const { PLANS, PAID_PLAN_TRIAL_MONTHS, annualMonthsFree } = plans;
  const vars = {
    freeBookings: PLANS.free.bookingsPerMonth, freeStaff: PLANS.free.staffLimit,
    smallMonthly: formatGbp(PLANS.small.monthlyMinor), smallAnnual: formatGbp(PLANS.small.annualMinor), smallMonths: annualMonthsFree("small"),
    smallStaff: PLANS.small.staffLimit, bigMonthly: formatGbp(PLANS.big.monthlyMinor), bigAnnual: formatGbp(PLANS.big.annualMinor),
    bigMonths: annualMonthsFree("big"), trialMonths: PAID_PLAN_TRIAL_MONTHS, months: PAID_PLAN_TRIAL_MONTHS,
    count: PLANS.free.bookingsPerMonth, price: formatGbp(PLANS.small.monthlyMinor), monthly: formatGbp(PLANS.small.monthlyMinor),
    annual: formatGbp(PLANS.small.annualMinor),
  };
  const rendered = [];
  for (const { file, dict } of dictionaries) {
    if (!dict || /admin|crm/i.test(file)) continue;
    for (const locale of ["en", "tr"]) {
      const t = makeT(dict, locale);
      for (const [key, raw] of strings(dict, locale)) {
        // Generic "{price} a month/year" templates are filled per plan by their caller.
        if (/\{price\}/.test(raw) && !/\{(freePlan|smallPlan|bigPlan)\}|\{count\}/.test(raw)) continue;
        const baseKey = key.replace(/\.(one|other|zero|two|few|many)$/, "");
        if (baseKey.startsWith("competitor.")) continue; // other companies' prices
        let text;
        try { text = t(baseKey, vars); } catch { continue; }
        if (typeof text === "string") rendered.push({ where: `${file} ${locale} ${key}`, text });
      }
    }
  }
  assert.ok(rendered.length > 2000, `rendered ${rendered.length} strings`);

  const plan = { en: ["Bronze", "Silver", "Gold"], tr: ["Bronz", "Gümüş", "Altın"] };
  const checks = [
    // Silver / Gold monthly and annual prices.
    [/(Silver|Gümüş)[^.£]{0,40}?£(\d+)(?=[^.]{0,12}(a month|\/month|ayda|aylık))/g, (m) => m[2] === "20"],
    [/(Gold|Altın)[^.£]{0,40}?£(\d+)(?=[^.]{0,12}(a month|\/month|ayda|aylık))/g, (m) => m[2] === "35"],
    [/(Silver|Gümüş)[^.]{0,60}?£(\d+)(?= a year| yıllık|’?(?:lik)? yıllık)/g, (m) => m[2] === "200"],
    [/(Gold|Altın)[^.]{0,60}?£(\d+)(?= a year)/g, (m) => m[2] === "300"],
    [/(?:ayda|aylık) £(\d+)/g, (m) => ["20", "35"].includes(m[1])],
    [/£(\d+) a month/g, (m) => ["20", "35"].includes(m[1])],
    [/(?:yılda|yıllık) £(\d+)/g, (m) => ["200", "300"].includes(m[1])],
    [/£(\d+) a year/g, (m) => ["200", "300"].includes(m[1])],
    // The trial: "first paid plan is free for N months", "N months free".
    [/first (?:paid plan|\S+ or \S+ (?:plan|subscription))[^.]{0,40}?(\d+) months?/gi, (m) => m[1] === "2"],
    [/ilk ücretli planınız (\d+) ay/gi, (m) => m[1] === "2"],
    [/trial of (\d+) months?|(\d+)[- ]month (?:free )?trial/gi, (m) => (m[1] ?? m[2]) === "2"],
    // Bronze limits.
    [/(Bronze|Bronz)[^.]{0,80}?(\d+) (?:online )?(bookings|randevu)/g, (m) => m[2] === "50"],
    [/(\d+) bookings a month/g, (m) => m[1] === "50"],
    [/ayda (\d+) randevu/gi, (m) => m[1] === "50"],
  ];
  const problems = [];
  for (const { where, text } of rendered) {
    for (const [pattern, ok] of checks) {
      for (const match of text.matchAll(pattern)) if (!ok(match)) problems.push(`${where}: "${match[0]}"`);
    }
    // Plan fees are never in another currency, and there is no commission rate.
    if (/(Silver|Gold|Gümüş|Altın)[^.]{0,40}(€|₺|TL)\s?\d/.test(text)) problems.push(`${where}: plan price not in GBP`);
    if (/\b\d+(\.\d+)?% commission|komisyon %\d/i.test(text)) problems.push(`${where}: a commission rate`);
  }
  assert.deepEqual(problems, []);
  void plan;
});

test("no plan price is typed into a page or component (they come from plans.ts)", () => {
  const offenders = [];
  for (const file of sourceFiles("src/app").concat(sourceFiles("src/components"), sourceFiles("src/emails"))) {
    const text = read(file).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
    if (/£\s?(20|35|200|300)\b(?![.,]\d)/.test(text)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

// ---------------------------------------------------------------- the new messaging

test("'Find Turkish-speaking beauty professionals anywhere' / 'professionals anywhere can get booked' in EN and TR", async () => {
  const { homeMessages } = await import("../src/lib/i18n/messages/home.ts");
  const { marketingMessages } = await import("../src/lib/i18n/messages/marketing.ts");
  const { commonMessages } = await import("../src/lib/i18n/messages/common.ts");
  const customerEn = /Find Turkish-speaking beauty professionals anywhere/;
  const customerTr = /dünyanın her yerinde Türkçe konuşan güzellik uzmanlarını bulun/i;
  const businessEn = /Turkish-speaking professionals anywhere can get booked/;
  // "kabul edebilir" (can receive bookings), not "alabilir", which read as the
  // professionals themselves booking appointments.
  const businessTr = /Türkçe konuşan uzmanlar dünyanın her yerinden çevrimiçi randevu kabul edebilir/i;
  // Home: the eyebrow (customers) and the business strip.
  assert.match(homeMessages.en["home.hero.subtitle"], /Turkish-speaking beauty professionals near you/);
  assert.match(homeMessages.tr["home.hero.subtitle"], /Türkçe konuşan güzellik uzmanlarından/);
  assert.match(homeMessages.en["home.business.body"], businessEn);
  assert.match(homeMessages.tr["home.business.body"], businessTr);
  // /business hero eyebrow and meta description.
  assert.match(marketingMessages.en["business.eyebrow"], businessEn);
  assert.match(marketingMessages.tr["business.eyebrow"], businessTr);
  assert.match(marketingMessages.en["business.metaDescription"], businessEn);
  assert.match(marketingMessages.tr["business.metaDescription"], businessTr);
  // Site-wide meta description and footer.
  assert.match(commonMessages.en["meta.description"], customerEn);
  assert.match(commonMessages.tr["meta.description"], customerTr);
  assert.match(commonMessages.en["footer.blurb"], customerEn);
  assert.match(commonMessages.tr["footer.blurb"], customerTr);
  // About.
  assert.match(marketingMessages.en["about.metaDescription"], /Turkish-speaking beauty professionals anywhere/);
  assert.match(marketingMessages.tr["about.metaDescription"], /Türkçe konuşan güzellik uzmanlarını/);
  // The brand is spelled "Turkan Abla" (no dotted/accented variant) in every new line.
  for (const text of [marketingMessages.tr["business.faq.anywhere.a"], marketingMessages.en["business.faq.anywhere.a"]]) {
    assert.doesNotMatch(text, /Türkan/);
  }
  // The pages read them.
  assert.match(read("src/app/page.tsx"), /t\("home\.hero\.eyebrow"\)/);
  assert.match(read("src/app/business/page.tsx"), /eyebrow=\{t\("business\.eyebrow"\)\}/);
});

test("sign-up uses the searchable world picker on both flows", () => {
  const step = read("src/components/business-onboarding/StepAccount.tsx");
  assert.match(step, /<CountrySelect/);
  assert.doesNotMatch(step, /acc\.where\.(GB|EU|TR)|business\/countries/);
  assert.match(read("src/components/LocationPicker.tsx"), /<CountrySelect/);
  const customer = read("src/app/customer/onboarding/page.tsx");
  assert.match(customer, /composePhone\(callingCode, mobile\)/);
  assert.doesNotMatch(customer, /"London"|"Istanbul"/, "no assumed city");
  const picker = read("src/components/CountrySelect.tsx");
  assert.match(picker, /sortedWorldCountries\(locale\)/);
  assert.match(picker, /matchesCountryQuery/);
  assert.match(picker, /role="listbox"/);
});

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    const stat = statSync(join(root, rel));
    if (stat.isDirectory()) out.push(...sourceFiles(rel));
    else if (/\.(ts|tsx)$/.test(name)) out.push(rel);
  }
  return out;
}

test("TR never says professionals 'randevu alabilir' (they get booked: 'randevu kabul edebilir')", async () => {
  const fs = await import("node:fs");
  const dir = new URL("../src/lib/i18n/messages/", import.meta.url);
  const offenders = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
    const mod = await import(new URL(f, dir).href);
    for (const m of Object.values(mod)) {
      if (!m || typeof m !== "object" || !m.tr) continue;
      for (const [k, v] of Object.entries(m.tr)) {
        const text = typeof v === "string" ? v : `${v.one} ${v.other}`;
        if (/uzmanlar[^.]*dünyanın her yerinden (online |çevrimiçi )?randevu alabilir/i.test(text)) offenders.push(`${f} ${k}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
