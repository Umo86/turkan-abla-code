// r56 R11: one money rule site-wide - pence only when not whole (£25,
// £20.50) - and the "Beauty" fallback category is translated on cards.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatMoney } from "../src/lib/i18n/format.ts";
import { categoryLabelKey, homeMessages } from "../src/lib/i18n/messages/home.ts";

const root = fileURLToPath(new URL("../src", import.meta.url));
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

test("R11: no caller asks for forced pence", () => {
  const offenders = walk(root)
    .filter((path) => !/lib[\\/](i18n[\\/]format|markets)\.ts$/.test(path))
    .filter((path) => /alwaysPence:\s*true/.test(readFileSync(path, "utf8")));
  assert.deepEqual(offenders, []);
});

test("R11: the one rule", () => {
  assert.equal(formatMoney(2500, "GBP"), "£25");
  assert.equal(formatMoney(2050, "GBP"), "£20.50");
  assert.equal(formatMoney(2125, "GBP"), "£21.25");
  assert.equal(formatMoney(3500, "EUR"), "€35");
});

test("R11: the dialog, the code message and My Bookings use the same call", () => {
  const modal = readFileSync(join(root, "components/BookingModal.tsx"), "utf8");
  assert.match(modal, /was: formatMoney\(promoPreview\.originalMinor, promoPreview\.currency\)/);
  const mine = readFileSync(join(root, "components/MyBookings.tsx"), "utf8");
  assert.match(mine, /formatMoney\(bookingMinor\(b\), b\.currency\)/);
});

test("R11: the 'Beauty' fallback category is translated, in any case", () => {
  assert.equal(homeMessages.tr[categoryLabelKey("Beauty")], "Güzellik");
  assert.equal(categoryLabelKey("BEAUTY"), "category.Beauty");
  assert.equal(categoryLabelKey("nails"), "category.Nails");
  assert.equal(categoryLabelKey("My own thing"), null);
});
