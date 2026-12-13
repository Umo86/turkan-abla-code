// r31: the redrawn mark - geometry, generated icons, and how headers render it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { DETAILED, HINTED, DROP, tPath, markSvg } from "../scripts/brand-mark.mjs";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(root, p), "utf8");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|ts)$/.test(name)) out.push(p);
  }
  return out;
}

test("every drawing is symmetric and its straight edges are whole units", () => {
  for (const g of [DETAILED, ...Object.values(HINTED)]) {
    const mid = g.size / 2;
    assert.equal(g.armL + g.armR, g.size, `arm centred at ${g.size}`);
    assert.equal(g.stemL + g.stemR, g.size, `stem centred at ${g.size}`);
    assert.equal(g.footL + g.footR, g.size, `foot centred at ${g.size}`);
    // Placed like the original mark: the glyph's box sits DROP of the tile below
    // the middle - the same in every drawing, to within the pixel grid.
    const drop = (g.top + g.footB) / 2 - g.size / 2;
    assert.ok(Math.abs(drop - DROP * g.size) <= 0.75, `glyph placed ${drop} below centre at ${g.size} (want ${(DROP * g.size).toFixed(2)})`);
    for (const k of ["armL", "armR", "top", "armB", "serifB", "serifW", "stemL", "stemR", "footT", "footB", "footL", "footR"]) {
      assert.ok(Number.isInteger(g[k]), `${k} whole at ${g.size}`);
    }
    assert.ok(mid > 0);
  }
  // The detailed drawing's edges are on 4-unit steps: whole pixels at 512 and
  // at 3/4 size in maskable-512 (180 and 192 have their own drawings).
  for (const k of ["armL", "armR", "top", "armB", "serifB", "serifW", "stemL", "stemR", "footT", "footB", "footL", "footR"]) {
    assert.equal(DETAILED[k] % 4, 0, `${k} on the 4-unit grid`);
  }
  // Every size that is drawn has its own pixel-exact drawing.
  for (const size of [16, 28, 32, 48, 56, 84, 144, 180, 192]) assert.equal(HINTED[size]?.size, size, `HINTED[${size}] exists`);
});

test("the T stays thin: the old hand-drawn mark's proportions", () => {
  // 512 grid: arm 12, stem 24 - not the bold redraw (arm 24, stem 32).
  assert.equal(DETAILED.armB - DETAILED.top, 12, "arm 12 units");
  assert.equal(DETAILED.stemR - DETAILED.stemL, 24, "stem 24 units");
  for (const g of [DETAILED, ...Object.values(HINTED)]) {
    const arm = g.armB - g.top, stem = g.stemR - g.stemL;
    assert.ok(arm < stem, `arm thinner than stem at ${g.size}`);
    // Light as the pixel floor allows: 9% / 4.5% of the tile, or 2px / 1px.
    assert.ok(stem <= Math.max(2, g.size * 0.09), `stem at most 9% of the tile (or 2px) at ${g.size}`);
    assert.ok(arm <= Math.max(1, g.size * 0.045), `arm at most 4.5% of the tile (or 1px) at ${g.size}`);
  }
});

test("small drawings never go thinner than one pixel", () => {
  for (const g of Object.values(HINTED)) {
    assert.ok(g.armB - g.top >= 1, `arm >= 1px at ${g.size}`);
    assert.ok(g.stemR - g.stemL >= 2, `stem >= 2px at ${g.size}`);
    assert.ok(g.footB - g.footT >= 1, `foot >= 1px at ${g.size}`);
    assert.ok(g.serifW >= 1 && g.serifB - g.armB >= 2, `serif visible at ${g.size}`);
  }
});

test("mark.svg and mark-small.svg are what the generator writes", () => {
  assert.equal(read("public/icons/mark.svg"), markSvg(DETAILED));
  assert.equal(read("public/icons/mark-small.svg"), markSvg(HINTED[28]));
  // r60: the coming-soon page shows the header lockup, so it uses <BrandMark /> like the navbar.
  const comingSoon = read("src/app/coming-soon/page.tsx");
  assert.match(comingSoon, /import BrandMark from "@\/components\/BrandMark"/, "coming-soon page uses the header mark");
  assert.match(comingSoon, /<BrandMark \/>\s*<span>Turkan Abla<\/span>/, "coming-soon page pairs the mark with the wordmark");
});

test("app icons are the drawings made for their size, pixel for pixel", async () => {
  const render = (svg) => sharp(Buffer.from(svg), { density: 72 }).raw().toBuffer();
  for (const [file, svg] of [
    ["public/icons/favicon-16.png", markSvg(HINTED[16])],
    ["public/icons/favicon-32.png", markSvg(HINTED[32])],
    ["public/icons/apple-touch-icon.png", markSvg(HINTED[180])],
    ["public/icons/icon-192.png", markSvg(HINTED[192])],
    ["public/icons/maskable-192.png", markSvg(HINTED[144], { inset: 24 })],
  ]) {
    const got = await sharp(join(root, file)).raw().toBuffer();
    assert.ok(got.equals(await render(svg)), `${file} matches its drawing`);
  }
});

test("the header component draws the hinted paths, one per screen density", () => {
  const src = read("src/components/BrandMark.tsx");
  for (const size of [28, 56, 84]) {
    assert.ok(src.includes(`${size}: "${tPath(HINTED[size])}"`), `BrandMark path ${size} = HINTED[${size}]`);
  }
  assert.match(src, /brand-mark-2x" fill="#F2BE71" transform="scale\(0\.5\)"/);
  const css = read("src/app/globals.css");
  assert.match(css, /@media \(min-resolution: 1\.5dppx\) \{\s*\.brand-mark-1x \{ display: none; \}\s*\.brand-mark-2x \{ display: inline; \}/);
  assert.match(css, /@media \(min-resolution: 2\.5dppx\) \{\s*\.brand-mark-2x \{ display: none; \}\s*\.brand-mark-3x \{ display: inline; \}/);
  assert.match(src, /viewBox="0 0 28 28"/);
  assert.match(src, /width=\{28\}/);
  assert.match(src, /height=\{28\}/);
  assert.match(src, /h-7 w-7/);
});

test("no page draws the mark through next/image or an <img>", () => {
  for (const f of walk(join(root, "src"))) {
    const s = readFileSync(f, "utf8");
    assert.doesNotMatch(s, /src=\{?"\/icons\/mark(-small)?\.svg/, `${f} should use <BrandMark />`);
  }
});

test("every icon file exists at its declared pixel size", async () => {
  const expect = {
    "public/icons/favicon-16.png": 16,
    "public/icons/favicon-32.png": 32,
    "public/favicon.png": 96,
    "public/icons/apple-touch-icon.png": 180,
    "public/icons/icon-192.png": 192,
    "public/icons/icon-512.png": 512,
    "public/icons/maskable-192.png": 192,
    "public/icons/maskable-512.png": 512,
  };
  for (const [file, size] of Object.entries(expect)) {
    assert.ok(existsSync(join(root, file)), `${file} exists`);
    const m = await sharp(join(root, file)).metadata();
    assert.equal(m.width, size, `${file} width`);
    assert.equal(m.height, size, `${file} height`);
  }
  const manifest = JSON.parse(read("public/manifest.webmanifest"));
  for (const icon of manifest.icons) {
    const m = await sharp(join(root, "public", icon.src)).metadata();
    assert.equal(`${m.width}x${m.height}`, icon.sizes, `${icon.src} matches the manifest`);
  }
  const layout = read("src/app/layout.tsx");
  for (const [, url, sizes] of layout.matchAll(/url: "([^"]+\.png)", sizes: "(\d+x\d+)"/g)) {
    const m = await sharp(join(root, "public", url)).metadata();
    assert.equal(`${m.width}x${m.height}`, sizes, `${url} matches layout.tsx`);
  }
});

test("favicon.ico is a real icon with 16, 32 and 48", () => {
  const buf = readFileSync(join(root, "src/app/favicon.ico"));
  assert.equal(buf.readUInt16LE(2), 1, "type icon");
  const n = buf.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < n; i++) sizes.push(buf.readUInt8(6 + 16 * i));
  assert.deepEqual(sizes.sort((a, b) => a - b), [16, 32, 48]);
});

test("maskable icons keep the T inside the 80% safe zone", async () => {
  for (const size of [192, 512]) {
    const { data, info } = await sharp(join(root, `public/icons/maskable-${size}.png`)).raw().toBuffer({ resolveWithObject: true });
    let far = 0;
    const c = size / 2;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = (y * size + x) * info.channels;
      if (data[i] > 60) far = Math.max(far, Math.hypot(x + 0.5 - c, y + 0.5 - c)); // gold pixels (black tile has R=0)
    }
    assert.ok(far <= size * 0.4, `maskable-${size}: furthest gold ${far.toFixed(1)}px <= ${size * 0.4}`);
  }
});
