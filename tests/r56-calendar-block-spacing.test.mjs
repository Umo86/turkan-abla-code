// r56 R9: the week view block keeps a gap between the time and the service.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("R9: time and service are separated (gap and a space)", () => {
  const src = readFileSync(new URL("../src/components/BookingCalendar.tsx", import.meta.url), "utf8");
  assert.match(src, /flex flex-wrap justify-between gap-x-2">\s*<span className="shrink-0">\{formatTime\(locale, b\.time\)\}<\/span>\{" "\}/);
});
