/**
 * Writes the mark's SVGs and every app icon from scripts/brand-mark.mjs.
 *
 * One geometry source, every size - so the favicon, the browser tab, the iOS
 * home screen and the Android launcher can never drift apart. Each PNG is
 * rendered straight from vector at its exact pixel size (never by shrinking
 * a bigger PNG), and the small sizes use the pixel-hinted drawings. Re-run
 * after any change to the mark:
 *
 *   node scripts/generate-icons.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { DETAILED, HINTED, markSvg } from "./brand-mark.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function write(file, data) {
  const out = join(root, file);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, data);
}

/** Render an SVG document 1:1 (it declares its own pixel width/height). */
const png = (svg) => sharp(Buffer.from(svg), { density: 72 }).png().toBuffer();

/** A real .ico holding PNG-encoded images (Vista+ / every current browser). */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, data } of images) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

// Vector sources. mark.svg is the detailed drawing (512 grid);
// mark-small.svg is the 28px pixel-hinted one, for any <img> shown at 28px.
await write("public/icons/mark.svg", markSvg(DETAILED));
console.log("  public/icons/mark.svg  (detailed, 512 grid)");
await write("public/icons/mark-small.svg", markSvg(HINTED[28]));
console.log("  public/icons/mark-small.svg  (hinted for 28px)");

const targets = [
  // Small sizes: the hinted drawing made for that exact size.
  { file: "public/icons/favicon-16.png", svg: markSvg(HINTED[16]) },
  { file: "public/icons/favicon-32.png", svg: markSvg(HINTED[32]) },
  // 96 = the 48px drawing at 2x, so every edge still lands on a pixel.
  { file: "public/favicon.png", svg: markSvg(HINTED[48], { px: 96 }) },
  // App icons: 180 and 192 have their own pixel-exact drawings; 512 is the
  // detailed one at 1:1.
  { file: "public/icons/apple-touch-icon.png", svg: markSvg(HINTED[180]) },
  { file: "public/icons/icon-192.png", svg: markSvg(HINTED[192]) },
  { file: "public/icons/icon-512.png", svg: markSvg(DETAILED) },
  // Android crops maskable icons to a circle (or other shapes) and keeps only
  // the middle 80% (radius 40%). The T is drawn at 3/4 size - the 144 drawing
  // 24px in from each edge of 192, the detailed one at 0.75 (64px in) on 512 -
  // so its furthest corner stays well inside.
  { file: "public/icons/maskable-192.png", svg: markSvg(HINTED[144], { inset: 24 }) },
  { file: "public/icons/maskable-512.png", svg: markSvg(DETAILED, { scale: 0.75 }) },
];

for (const { file, svg } of targets) {
  const buf = await png(svg);
  await write(file, buf);
  const { width, height } = await sharp(buf).metadata();
  console.log(`  ${file}  ${width}x${height}`);
}

// favicon.ico: 16, 32 and 48, each its own hinted drawing.
const icoImages = [];
for (const size of [16, 32, 48]) icoImages.push({ size, data: await png(markSvg(HINTED[size])) });
await write("src/app/favicon.ico", ico(icoImages));
console.log("  src/app/favicon.ico  16x16, 32x32, 48x48");

console.log("\nMark and icons regenerated from scripts/brand-mark.mjs");
