// r26 fix 5: 320/360px phones. Cookie banner never hides the page's last
// controls and does not overflow; the /cookies table stacks into cards; email
// links are 44px tall and wrap. (Measured in the browser too: see report.)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the page gets the banner's height as bottom room while it shows", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /body \{\s*padding-bottom: var\(--cookie-banner-space, 0px\);\s*\}/);
  assert.match(read("src/components/CookieBanner.tsx"), /root\.style\.setProperty\("--cookie-banner-space"/);
});

test("cookie settings cards stack on phones (no nowrap label past the edge)", () => {
  const banner = read("src/components/CookieBanner.tsx");
  assert.equal((banner.match(/flex flex-col items-start gap-2 rounded-xl bg-white\/5 p-3 sm:flex-row/g) || []).length, 2);
  assert.doesNotMatch(banner, /cursor-pointer whitespace-nowrap/);
});

test("/cookies table: cards on phones, no sideways scroll", () => {
  const page = read("src/app/cookies/page.tsx");
  assert.match(page, /<table className="table-stack /);
  assert.match(page, /data-label=\{headers\[1\]\} data-stack="block"/);
  assert.match(page, /data-label=\{headers\[2\]\}/);
  assert.match(page, /data-label=\{headers\[3\]\} data-stack="block"/);
  assert.doesNotMatch(page, /"overflow-x-auto rounded-xl/);
  assert.match(read("src/app/globals.css"), /\.table-stack td\[data-stack="block"\]/);
});

test("email links are 44px tap targets that wrap", () => {
  const T = /inline-flex min-h-\[44px\] max-w-full items-center \[overflow-wrap:anywhere\]/;
  for (const [file, count] of [["src/app/contact/page.tsx", 2], ["src/app/terms/page.tsx", 1], ["src/app/privacy/page.tsx", 1], ["src/app/help/page.tsx", 1]]) {
    const source = read(file);
    const links = source.match(/<a href="mailto:[^>]*>/g) || [];
    assert.equal(links.length, count, file);
    for (const link of links) assert.match(link, T, `${file}: ${link}`);
  }
});
