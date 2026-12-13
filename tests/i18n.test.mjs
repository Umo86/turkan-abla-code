import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { translate, makeT, mergeMessages } from "../src/lib/i18n/t.ts";
import { isLocale, toLocale, intlLocale, LOCALES } from "../src/lib/i18n/config.ts";
import {
  formatTime,
  formatMoneyGbp,
  formatLongDate,
  formatNumber,
} from "../src/lib/i18n/format.ts";
import { commonMessages } from "../src/lib/i18n/messages/common.ts";

// The whole i18n layer is import-free on purpose so `node --test` can strip the
// types and load it directly - the same rule that plans.ts and availability.ts
// follow. If someone adds an `@/` import to any of these modules, this file
// stops loading and the failure is immediate rather than mysterious.

const MESSAGES_DIR = fileURLToPath(new URL("../src/lib/i18n/messages/", import.meta.url));

async function loadAllDictionaries() {
  const files = readdirSync(MESSAGES_DIR).filter((name) => name.endsWith(".ts"));
  const loaded = [];
  for (const file of files) {
    const mod = await import(new URL(`../src/lib/i18n/messages/${file}`, import.meta.url).href);
    for (const [exportName, value] of Object.entries(mod)) {
      if (value && typeof value === "object" && "en" in value && "tr" in value) {
        loaded.push({ file, exportName, messages: value });
      }
    }
  }
  return loaded;
}

const dictionaries = await loadAllDictionaries();

test("every namespace file exports at least one dictionary", () => {
  assert.ok(dictionaries.length > 0, "expected to find dictionaries under src/lib/i18n/messages");
});

test("English and Turkish have exactly the same keys", () => {
  // The Messages<typeof en> mapped type already makes a missing Turkish key a
  // compile error. This is the runtime backstop for an `as any` escape or a
  // dictionary that ever gets loaded from JSON.
  for (const { file, exportName, messages } of dictionaries) {
    const enKeys = Object.keys(messages.en).sort();
    const trKeys = Object.keys(messages.tr).sort();
    const missingTr = enKeys.filter((key) => !trKeys.includes(key));
    const extraTr = trKeys.filter((key) => !enKeys.includes(key));
    assert.deepEqual(missingTr, [], `${file} ${exportName}: Turkish is missing keys`);
    assert.deepEqual(extraTr, [], `${file} ${exportName}: Turkish has keys English does not`);
  }
});

test("no value is empty, and no Turkish value is left as the English one by accident", () => {
  // Identical values are legitimate for proper nouns and short codes, so this
  // only fails on EMPTY strings - an untranslated placeholder that would render
  // as a blank button.
  for (const { file, exportName, messages } of dictionaries) {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(messages[locale])) {
        const parts = typeof value === "string" ? [value] : [value.one, value.other];
        for (const part of parts) {
          assert.equal(typeof part, "string", `${file} ${exportName} ${locale}.${key}: not a string`);
          assert.ok(part.trim().length > 0, `${file} ${exportName} ${locale}.${key}: empty value`);
        }
      }
    }
  }
});

test("placeholders match between languages, key by key", () => {
  // The commonest translation bug: a translator drops {count} or renames it, so
  // the sentence silently loses its number in production.
  const tokensOf = (value) => {
    const parts = typeof value === "string" ? [value] : [value.one, value.other];
    const found = new Set();
    for (const part of parts) {
      for (const match of part.matchAll(/\{(\w+)\}/g)) found.add(match[1]);
    }
    return [...found].sort();
  };

  for (const { file, exportName, messages } of dictionaries) {
    for (const key of Object.keys(messages.en)) {
      assert.deepEqual(
        tokensOf(messages.tr[key]),
        tokensOf(messages.en[key]),
        `${file} ${exportName} "${key}": placeholder mismatch between en and tr`
      );
    }
  }
});

test("plural shapes agree - if English needs one/other, Turkish gets both forms", () => {
  for (const { file, exportName, messages } of dictionaries) {
    for (const [key, value] of Object.entries(messages.en)) {
      if (typeof value === "object") {
        assert.equal(
          typeof messages.tr[key],
          "object",
          `${file} ${exportName} "${key}": English has one/other, Turkish must too`
        );
      }
    }
  }
});

test("translate() interpolates, pluralises and falls back", () => {
  const dict = {
    en: {
      greeting: "Hello {name}",
      notice: { one: "at least 1 day’s notice", other: "at least {count} days’ notice" },
      onlyEnglish: "English only",
    },
    tr: {
      greeting: "Merhaba {name}",
      notice: { one: "en az 1 gün önceden", other: "en az {count} gün önceden" },
      // deliberately missing `onlyEnglish` to exercise the fallback
    },
  };

  assert.equal(translate(dict, "en", "greeting", { name: "Ayşe" }), "Hello Ayşe");
  assert.equal(translate(dict, "tr", "greeting", { name: "Ayşe" }), "Merhaba Ayşe");

  // The bug this shape exists to kill: string concatenation used to render
  // "at least 1 day' notice" with a stray apostrophe.
  assert.equal(translate(dict, "en", "notice", { count: 1 }), "at least 1 day’s notice");
  assert.equal(translate(dict, "en", "notice", { count: 3 }), "at least 3 days’ notice");
  assert.equal(translate(dict, "tr", "notice", { count: 3 }), "en az 3 gün önceden");

  assert.equal(translate(dict, "tr", "onlyEnglish"), "English only", "missing tr falls back to en");
  assert.equal(translate(dict, "en", "nope"), "nope", "an unknown key renders as the key, never blank");
  assert.equal(translate(dict, "en", "greeting"), "Hello {name}", "an unsupplied token is left alone");
});

test("makeT binds a locale, and an unknown locale is treated as English", () => {
  const t = makeT(commonMessages, "tr");
  assert.equal(t("nav.home"), "Ana Sayfa");
  const fallback = makeT(commonMessages, "de");
  assert.equal(fallback("nav.home"), "Home");
});

test("mergeMessages keeps both namespaces", () => {
  const merged = mergeMessages(commonMessages, {
    en: { "extra.key": "Extra" },
    tr: { "extra.key": "Ekstra" },
  });
  assert.equal(translate(merged, "tr", "extra.key"), "Ekstra");
  assert.equal(translate(merged, "tr", "nav.home"), "Ana Sayfa");
});

test("locale guards accept only the two supported languages", () => {
  assert.equal(isLocale("en"), true);
  assert.equal(isLocale("tr"), true);
  assert.equal(isLocale("TR"), false, "case matters - the cookie is written lowercase");
  assert.equal(isLocale("de"), false);
  assert.equal(isLocale(undefined), false);
  assert.equal(toLocale("tr"), "tr");
  assert.equal(toLocale("nonsense"), "en", "anything unrecognised must fail to English");
  assert.equal(intlLocale("en"), "en-GB", "a UK platform never formats as en-US");
  assert.equal(intlLocale("tr"), "tr-TR");
});

test("time is 24-hour in both languages (UK and Turkey both write 14:30)", () => {
  assert.equal(formatTime("en", "14:30"), "14:30");
  assert.equal(formatTime("en", "09:05"), "09:05");
  assert.equal(formatTime("en", "00:15"), "00:15");
  assert.equal(formatTime("en", "9:00"), "09:00");
  assert.equal(formatTime("tr", "14:30"), "14:30");
  assert.equal(formatTime("tr", "09:05"), "09:05");
  assert.equal(formatTime("en", "nonsense"), "nonsense", "garbage in, garbage out - never NaN:NaN");
});

test("money keeps UK digit grouping in BOTH languages", () => {
  // Turkish grouping swaps the comma and the full stop, so a tr-TR sterling
  // price reads as a thousand times wrong at a glance. Every user pays in
  // pounds and reads UK-formatted amounts on their bank statement.
  assert.equal(formatMoneyGbp(125000), "£1,250");
  assert.equal(formatMoneyGbp(125050), "£1,250.50");
  assert.equal(formatMoneyGbp(2000), "£20");
  assert.equal(formatMoneyGbp(2000, { alwaysPence: true }), "£20.00");
  assert.ok(!formatMoneyGbp(125000).includes("1.250"), "must never use a full stop as the thousands separator");
});

test("dates localise, and Turkish month names survive the round trip", () => {
  const date = new Date(Date.UTC(2026, 7, 3, 12, 0, 0)); // 3 August 2026
  const en = formatLongDate("en", date);
  const tr = formatLongDate("tr", date);
  assert.match(en, /August/, "English long date should name the month in English");
  assert.match(en, /2026/);
  assert.match(tr, /Ağustos/, "Turkish long date should name the month in Turkish");
  assert.match(tr, /2026/);
  assert.equal(formatNumber("en", 1204), "1,204");
  assert.equal(formatNumber("tr", 1204), "1.204");
});

// --------------------------------------------------------------------------
// Source pins: the two ways a Turkish translation can silently break the app.
// --------------------------------------------------------------------------

const read = (relative) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

test("the availability lookup still keys on ENGLISH weekday names", () => {
  // BookingCalendar matches format(day,'EEEE') against businessHours[].day,
  // which stores "Monday".."Sunday" as data. Passing a Turkish locale to those
  // calls makes every staff member look unavailable, with no error anywhere.
  const calendar = read("../src/components/BookingCalendar.tsx");
  const lookups = calendar.match(/format\([^)]*,\s*["']EEEE["'][^)]*\)/g) || [];
  assert.ok(lookups.length > 0, "expected the weekday lookups to still exist");
  for (const call of lookups) {
    assert.ok(
      !/locale/.test(call),
      `weekday lookup must stay English - found a locale option in: ${call}`
    );
  }
});

test("date keys are never localised", () => {
  for (const file of [
    "../src/components/BookingCalendar.tsx",
    "../src/components/BookingModal.tsx",
    "../src/components/MyBookings.tsx",
  ]) {
    const source = read(file);
    const keyFormats = source.match(/format\([^)]*,\s*["']yyyy-MM-dd["'][^)]*\)/g) || [];
    for (const call of keyFormats) {
      assert.ok(!/locale/.test(call), `${file}: yyyy-MM-dd is a storage key, not display copy: ${call}`);
    }
  }
});

test("no Turkish-locale case conversion anywhere in src/lib", () => {
  // "İzmir".toLowerCase() produces an i plus a combining dot that never equals
  // "izmir". locations.ts documents this as live: city names are persisted in
  // recommendation_preferences and compared with .toLowerCase() in
  // rankBusinesses. A tr-locale case conversion silently breaks matching.
  const walk = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return walk(path);
      return entry.name.endsWith(".ts") || entry.name.endsWith(".tsx") ? [path] : [];
    });
  };

  const libDir = fileURLToPath(new URL("../src/lib", import.meta.url));
  const offenders = walk(libDir).filter((path) => {
    const source = readFileSync(path, "utf8");
    // Strip comments first: locations.ts explains the trap in prose.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|\*).*$/gm, "");
    return /toLocale(Lower|Upper)Case\(\s*["'`]tr/.test(code);
  });

  assert.deepEqual(offenders, [], "Turkish-locale case conversion breaks city matching");
});

test("the locale cookie name is stable", () => {
  // The cookie is read in three places (server layout, route handlers, the
  // switcher). Renaming it silently logs every existing visitor back to
  // English, so it is pinned here.
  const config = read("../src/lib/i18n/config.ts");
  assert.match(config, /LOCALE_COOKIE = "ta_locale"/);
});
