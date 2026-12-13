// r28 fix 12b: open-day rows in the hours editor are no wider than the card.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(fileURLToPath(new URL("../src/components/business-onboarding/HoursEditor.tsx", import.meta.url)), "utf8");

test("the fieldset may shrink below its content, and the time boxes share the row on phones", () => {
  assert.match(source, /<fieldset key=\{entry\.day\} className=\{`min-w-0 rounded-xl border p-3/);
  assert.match(source, /<div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">/);
  assert.equal((source.match(/className="min-h-\[44px\] min-w-0 flex-1 rounded-lg border border-gray-300 px-1\.5 text-base sm:w-\[8\.5rem\] sm:flex-none sm:px-2"/g) || []).length, 2);
});
