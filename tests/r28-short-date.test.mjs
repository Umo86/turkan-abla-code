// r28 fix 12a: Turkish short dates put the weekday first, like English.
import test from "node:test";
import assert from "node:assert/strict";
import { formatShortDate, formatLongDate } from "../src/lib/i18n/format.ts";

test("weekday first in both languages", () => {
  const date = new Date("2026-12-13T12:00:00Z");
  assert.equal(formatShortDate("en", date), "Sun, 13 Dec 2026");
  assert.equal(formatShortDate("tr", date), "Paz, 13 Ara 2026");
  assert.doesNotMatch(formatShortDate("tr", date), /2026 Paz$/);
  // The long form keeps the natural Turkish order.
  assert.equal(formatLongDate("tr", date), "13 Aralık 2026 Pazar");
});
