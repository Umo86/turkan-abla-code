// r28 fix 2: the phone dashboard headers never stack their label at 320px.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, "utf8");
const header = (file, kind) => {
  const page = read(file);
  const start = page.indexOf(`data-dashboard-header="${kind}"`);
  assert.ok(start > 0, `${file}: header marker`);
  return page.slice(start, page.indexOf("<MobileTabBar", start));
};

test("business header: label and name on one line each, truncated with a tooltip; the profile link is an icon below 400px", () => {
  const h = header("src/app/dashboard/page.tsx", "business");
  // r43: a 56px bar with the logo (or monogram) and the name only; the
  // "Business dashboard" label is gone (one title per screen).
  assert.match(read("src/app/dashboard/page.tsx"), /<div data-on-dark className="sticky top-0 z-30 flex h-14 items-center[^"]*" data-dashboard-header="business">/);
  assert.match(h, /className="min-w-0 flex-1 truncate whitespace-nowrap font-playfair text-\[17px\]" title=\{businessName \|\| t\("shell\.defaultBusinessName"\)\}/);
  assert.match(h, /aria-label=\{t\("shell\.viewPublicProfile"\)\}\s*title=\{t\("shell\.viewPublicProfile"\)\}/);
  assert.match(h, /<ExternalLink size=\{18\} aria-hidden="true" \/>/);
  assert.doesNotMatch(h, /shell\.portal/);
});

test("staff header: the text column can shrink and truncates", () => {
  const h = header("src/app/staff/dashboard/page.tsx", "staff");
  assert.match(h, /<div className="min-w-0 flex-1">/);
  assert.match(h, /className="truncate whitespace-nowrap text-xs font-semibold uppercase tracking-wider text-accent" title=\{t\("staff\.portal"\)\}/);
});

test("customer header: name and email truncate with the full text in a tooltip", () => {
  const page = read("src/app/customer/dashboard/page.tsx");
  assert.match(page, /<p className="min-w-0 flex-1 truncate whitespace-nowrap font-playfair text-\[17px\]" title=\{/);
});
