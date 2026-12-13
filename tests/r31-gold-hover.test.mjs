// r31: every button turns gold on hover, through one central rule.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const css = readFileSync(join(root, "src/app/globals.css"), "utf8");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** Every <button>/<Link>/<a>/<label> with its className text and attributes. */
function clickables() {
  const out = [];
  for (const f of walk(join(root, "src"))) {
    const src = readFileSync(f, "utf8");
    const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    (function visit(n) {
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        const tag = n.tagName.getText(sf);
        if (["button", "Link", "a", "label"].includes(tag)) {
          const attrs = {};
          for (const a of n.attributes.properties) {
            if (ts.isJsxAttribute(a)) attrs[a.name.getText(sf)] = a.initializer ? a.initializer.getText(sf) : "true";
          }
          const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
          out.push({ at: `${relative(root, f)}:${line}`, tag, attrs, cls: attrs.className || "" });
        }
      }
      ts.forEachChild(n, visit);
    })(sf);
  }
  return out;
}

const CENTRAL = /(^|[\s"`{])(btn-hover|btn-hover-gold|btn-rose|btn-gold|btn-outline-dark|btn-primary|btn-glass|primary|secondary)(?=[\s"`}]|$)/;
const SOLID = /(^|[\s"`])bg-(rose|black|accent|\[#F2BE71\])(?=[\s"`]|$)/;
const GOLD_FILL = /(^|[\s"`])bg-(accent|\[#F2BE71\])(?=[\s"`]|$)/;
const SELECTION = (a) => ["aria-pressed", "aria-selected", "aria-checked", "aria-current"].some((k) => k in a) || /"(tab|radio|switch|checkbox|option|menuitem)"/.test(a.role || "");
const isTemplate = (c) => c.includes("${");

test("globals.css (r43): one darkening hover, real-hover only, disabled excluded", () => {
  const media = css.slice(css.indexOf("@media (hover: hover)"));
  assert.ok(css.includes("@media (hover: hover)"), "hover is wrapped in @media (hover: hover)");
  assert.match(media, /:is\(\.btn-hover, \.btn-outline, \.btn-outline-dark, \.btn-glass, \.secondary\):not\(:disabled, \[aria-disabled="true"\]\):hover \{\s*background-image: linear-gradient\(rgb\(0 0 0 \/ 0\.08\)/);
  assert.match(media, /\.btn-hover:is\(\.bg-black, \.bg-rose, \.bg-ink\)\):not\(:disabled, \[aria-disabled="true"\]\):hover \{\s*background-image: none;\s*background-color: #262626;/);
  assert.match(media, /:is\(\.btn-hover-gold, \.btn-gold\):not\(:disabled, \[aria-disabled="true"\]\):hover \{\s*background-image: none;\s*background-color: #E5A955;/);
  assert.match(css, /:focus-visible \{\s*outline: 2px solid #0a0a0a;\s*outline-offset: 2px;/);
  assert.match(css, /--accent: #F2BE71/);
});

test("the shared button classes carry no hover colour of their own", () => {
  for (const name of ["btn-rose", "btn-gold", "btn-outline-dark", "primary", "secondary"]) {
    const m = css.match(new RegExp(`\\.${name} \\{\\s*@apply ([^;]+);`));
    assert.ok(m, `.${name} exists`);
    assert.doesNotMatch(m[1], /hover:/, `.${name} must not set its own hover`);
  }
  assert.doesNotMatch(css, /\.btn-primary:hover|\.btn-glass:hover/);
});

test("every solid black/gold button has the gold hover (or is destructive / a selection control)", () => {
  const missing = [];
  for (const el of clickables()) {
    if (el.tag === "label") continue;
    if (!SOLID.test(el.cls) || !/rounded/.test(el.cls)) continue;
    if (SELECTION(el.attrs) || isTemplate(el.cls)) continue; // toggles/chips keep their own state styling
    if (/\b(text|bg|border)-red-/.test(el.cls)) continue;
    if (!CENTRAL.test(el.cls)) missing.push(`${el.at} ${el.cls.slice(0, 90)}`);
  }
  assert.deepEqual(missing, []);
});

test("a gold-hover button sets no other hover colour", () => {
  const bad = [];
  for (const el of clickables()) {
    if (!/btn-hover|btn-rose|btn-gold|btn-outline-dark/.test(el.cls)) continue;
    // (a red hover may sit in the other, destructive branch of a template)
    if (/(^|[\s"`])hover:(bg|text|border|brightness|opacity)-(?!red-)/.test(el.cls)) bad.push(`${el.at} ${el.cls.slice(0, 90)}`);
  }
  assert.deepEqual(bad, []);
});

test("already-gold buttons use btn-hover-gold, others btn-hover", () => {
  const bad = [];
  for (const el of clickables()) {
    if (isTemplate(el.cls)) continue;
    if (/(^|[\s"`])btn-hover(?=[\s"`]|$)/.test(el.cls) && GOLD_FILL.test(el.cls)) bad.push(`${el.at} gold fill with btn-hover`);
    if (/btn-hover-gold/.test(el.cls) && !GOLD_FILL.test(el.cls)) bad.push(`${el.at} btn-hover-gold without a gold fill`);
  }
  assert.deepEqual(bad, []);
});

test("destructive buttons keep their red hover, not gold", () => {
  const bad = [];
  for (const el of clickables()) {
    if (isTemplate(el.cls)) continue;
    if (/\b(text-red-[5-9]00|bg-red-600)\b/.test(el.cls) && /btn-hover/.test(el.cls)) bad.push(el.at);
  }
  assert.deepEqual(bad, []);
});

test("no white text on a gold fill anywhere", () => {
  const bad = [];
  for (const f of walk(join(root, "src"))) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/["`][^"`]*["`]/g)) {
      const s = m[0];
      if (GOLD_FILL.test(s) && /(^|[\s"`])text-white(?=[\s"`]|$)/.test(s)) bad.push(`${relative(root, f)}: ${s.slice(0, 90)}`);
    }
  }
  assert.deepEqual(bad, []);
});
