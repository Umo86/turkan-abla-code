// r31 checker: the gold hover/focus must not hide selection state or the focus ring.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(root, p), "utf8");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** Opening tags (rough but brace-aware) of every button/Link/a. */
function tags() {
  const out = [];
  for (const f of walk(join(root, "src"))) {
    const s = readFileSync(f, "utf8");
    for (const m of s.matchAll(/<(button|Link|a)\b/g)) {
      let depth = 0, i = m.index;
      for (; i < s.length; i++) {
        const c = s[i];
        if (c === "{") depth++;
        else if (c === "}") depth--;
        else if (c === ">" && depth === 0 && s[i - 1] !== "=") break;
      }
      out.push({ at: `${relative(root, f)}:${s.slice(0, m.index).split("\n").length}`, tag: s.slice(m.index, i + 1) });
    }
  }
  return out;
}

test("selection controls (tabs, toggles, current page) never get the gold hover", () => {
  // A selected black pill that hovered gold would look unselected; the gold
  // focus rule would also override the selected fill.
  const bad = tags()
    .filter(({ tag }) => /\bbtn-hover/.test(tag))
    .filter(({ tag }) => /aria-(pressed|selected|checked|current)=|role="(tab|radio|switch|checkbox|option|menuitem)"/.test(tag))
    .map(({ at }) => at);
  assert.deepEqual(bad, []);
});

test("a gold-focus button with a gold ring keeps the ring off its edge", () => {
  // On focus the button itself turns gold, so a gold ring touching it vanishes.
  const bad = tags()
    .filter(({ tag }) => /\bbtn-hover/.test(tag) && /focus-visible:ring-accent/.test(tag) && !/focus-visible:ring-offset-[1-9]/.test(tag))
    .map(({ at }) => at);
  assert.deepEqual(bad, []);
});

test("dark headers and sidebars are marked data-on-dark, so focus rings there are gold", () => {
  for (const [file, marks] of [
    ["src/app/dashboard/page.tsx", 2],
    ["src/app/customer/dashboard/page.tsx", 2],
    ["src/app/staff/dashboard/page.tsx", 2],
  ]) {
    const src = read(file);
    const n = (src.match(/<(aside|div) data-on-dark className="[^"]*\bbg-black\b/g) || []).length;
    assert.ok(n >= marks, `${file}: black header + sidebar carry data-on-dark`);
  }
  const nav = read("src/components/Navbar.tsx");
  assert.equal((nav.match(/data-on-dark=\{overPhoto \? "" : undefined\}/g) || []).length, 4, "navbar sections over the home photo are on-dark");
  assert.doesNotMatch(nav, /<nav[^>]*data-on-dark/, "not on <nav>: the phone drawer inside it is white");
  assert.match(read("src/app/globals.css"), /\[data-on-dark\] :focus-visible \{\s*outline-color: var\(--accent\);/);
});

test("the old gold #D4AF37 and the deleted generate-pwa-icons script are gone", () => {
  const hits = [];
  const files = [...walk(join(root, "src")), ...["package.json", "next.config.ts", "public/manifest.webmanifest"].map((p) => join(root, p))];
  for (const d of ["scripts", "public/icons"]) for (const n of readdirSync(join(root, d))) if (/\.(mjs|js|svg)$/.test(n)) files.push(join(root, d, n));
  for (const f of files) {
    let s;
    try { s = readFileSync(f, "utf8"); } catch { continue; }
    if (/d4af37/i.test(s)) hits.push(`${relative(root, f)}: #D4AF37`);
    if (/generate-pwa-icons/.test(s)) hits.push(`${relative(root, f)}: generate-pwa-icons`);
  }
  assert.deepEqual(hits, []);
});
