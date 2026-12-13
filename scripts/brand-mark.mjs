/**
 * The Turkan Abla mark - a gold serif T on a black tile - as geometry.
 *
 * The letter follows the original hand-drawn mark: a thin, high-contrast
 * Playfair-like T - a thin arm, a slim stem, small curved brackets under the
 * ends of the arm and a narrow flared foot. Redrawn mirror-symmetric about
 * the tile's centre, with smooth curves and every straight edge on whole
 * pixels, so it stays sharp instead of soft.
 *
 * Two kinds of drawing of the same letter:
 *
 * - DETAILED (512 grid): the full letterform, for icon-512 and the
 *   coming-soon page. Every straight edge sits on a multiple of 4 units, so
 *   it lands on a whole pixel at 512 and on the 3/4-size maskable icon.
 *
 * - HINTED (one drawing per pixel size): the same T with every straight edge
 *   on a whole pixel AT THAT SIZE and no stroke thinner than one pixel.
 *   16/32/48 go into favicon.ico (48 drawn at 2x makes the 96px favicon.png);
 *   28, 56 and 84 are the navbar/header mark at 1x, 2x and 3x (the same 28px
 *   CSS box, one device-pixel-exact drawing per density); 180 is the iOS
 *   icon, 192 the Android icon and 144 the T of the 192 maskable icon (drawn
 *   in its middle 144px, inside the safe zone).
 *
 * Curves keep one shape in every drawing: their control points are stored as
 * fractions of the curve's own span, so a hinted size only picks whole-pixel
 * end points and the shape follows.
 *
 * Re-run `node scripts/generate-icons.mjs` after changing anything here.
 */

export const GOLD = "#F2BE71";
export const BLACK = "#000000";

// The bracket under each end of the arm, as two cubic segments. It runs from
// the serif's tip (0,0) up to the arm's underside (1,1), taken from the
// original mark: steep at the tip, then flattening quickly into the arm.
const SWEEP = [
  [[0.115, 0.515], [0.241, 0.773], [0.368, 0.879]],
  [[0.483, 0.97], [0.701, 1], [1, 1]],
];
// The flare into the foot: from the stem (0,0) down to the tip of the foot (1,1).
const BRACKET = [
  [[0, 0.412], [0.06, 0.647], [0.2, 0.765]],
  [[0.34, 0.882], [0.6, 0.971], [1, 1]],
];

const r = (n) => Math.round(n * 1000) / 1000;

/** A curve from (x0,y0) to (x1,y1): a list of [c1, c2, end] cubic segments. */
function chain(segs, x0, y0, x1, y1) {
  return segs.map((seg) => seg.map(([u, v]) => [r(x0 + (x1 - x0) * u), r(y0 + (y1 - y0) * v)]));
}
/** The same curve walked backwards, ending at (x0,y0). */
function reverse(c, x0, y0) {
  const ends = [[x0, y0], ...c.map((s) => s[2])];
  return c.map((s, i) => [s[1], s[0], ends[i]]).reverse();
}
const curveTo = (c) => c.map(([a, b, e]) => `C${a.join(" ")} ${b.join(" ")} ${e.join(" ")}`);

/**
 * One T outline from whole-number measurements (in the drawing's own units).
 * g: { size, armL, armR, top, armB, serifB, serifW, sweepX, stemL, stemR,
 *      bracketY, footT, footB, footL, footR, curves }
 * sweepX: where the left arm bracket meets the arm's underside (<= stemL).
 * Without curves the brackets are square steps (for the 16px drawing).
 */
export function tPath(g) {
  const { armL, armR, top, armB, serifB, serifW, stemL, stemR, bracketY, footT, footB, footL, footR, curves } = g;
  const sweepX = g.sweepX ?? stemL;
  const mx = (x) => r(armL + armR - x);
  const lTip = armL + serifW;
  const d = [`M${armL} ${top}`, `H${armR}`, `V${serifB}`, `H${mx(lTip)}`];
  if (curves) {
    // Right arm bracket: tip -> arm underside.
    d.push(...curveTo(chain(SWEEP, mx(lTip), serifB, mx(sweepX), armB)));
    if (sweepX !== stemL) d.push(`H${stemR}`);
    // Right side of the stem, flaring out into the foot.
    d.push(`V${bracketY}`, ...curveTo(chain(BRACKET, stemR, bracketY, footR, footT)));
  } else {
    d.push(`V${armB}`, `H${stemR}`, `V${footT}`, `H${footR}`);
  }
  d.push(`V${footB}`, `H${footL}`, `V${footT}`);
  if (curves) {
    d.push(...curveTo(reverse(chain(BRACKET, stemL, bracketY, footL, footT), stemL, bracketY)));
    d.push(`V${armB}`);
    if (sweepX !== stemL) d.push(`H${sweepX}`);
    d.push(...curveTo(reverse(chain(SWEEP, lTip, serifB, sweepX, armB), lTip, serifB)));
  } else {
    d.push(`H${stemL}`, `V${armB}`, `H${lTip}`, `V${serifB}`);
  }
  d.push(`H${armL}`, "Z");
  return d.join(" ");
}

/**
 * Where the T sits: like the original mark, a little below the tile's centre
 * (the arm carries the letter's weight, so a T centred by its box looks high).
 * The glyph's box is centred this fraction of the tile below the middle.
 */
export const DROP = 14 / 512;

/** The detailed drawing, 512 units square: arm 12, stem 24, foot 16 - the original's box (116 to 424). */
export const DETAILED = {
  size: 512, armL: 128, armR: 384, top: 116, armB: 128, serifB: 196, serifW: 24, sweepX: 238,
  stemL: 244, stemR: 268, bracketY: 374, footT: 408, footB: 424, footL: 192, footR: 320,
  curves: true,
};

/** Pixel-hinted drawings, one per size; units ARE pixels at that size. */
export const HINTED = {
  16: { size: 16, armL: 4, armR: 12, top: 3, armB: 4, serifB: 6, serifW: 1, stemL: 7, stemR: 9, bracketY: 12, footT: 12, footB: 13, footL: 6, footR: 10, curves: false },
  28: { size: 28, armL: 7, armR: 21, top: 6, armB: 7, serifB: 11, serifW: 1, stemL: 13, stemR: 15, bracketY: 19, footT: 23, footB: 24, footL: 10, footR: 18, curves: true },
  32: { size: 32, armL: 8, armR: 24, top: 7, armB: 8, serifB: 12, serifW: 1, stemL: 15, stemR: 17, bracketY: 22, footT: 26, footB: 27, footL: 12, footR: 20, curves: true },
  48: { size: 48, armL: 12, armR: 36, top: 10, armB: 12, serifB: 18, serifW: 2, stemL: 22, stemR: 26, bracketY: 33, footT: 38, footB: 40, footL: 18, footR: 30, curves: true },
  // The header mark on high-density screens: the 28px CSS box drawn on the
  // 56 (2x) and 84 (3x) device-pixel grid, so retina screens get the finer letter.
  56: { size: 56, armL: 14, armR: 42, top: 13, armB: 15, serifB: 22, serifW: 3, sweepX: 25, stemL: 26, stemR: 30, bracketY: 40, footT: 45, footB: 47, footL: 21, footR: 35, curves: true },
  84: { size: 84, armL: 21, armR: 63, top: 19, armB: 21, serifB: 32, serifW: 4, sweepX: 39, stemL: 40, stemR: 44, bracketY: 60, footT: 66, footB: 69, footL: 31, footR: 53, curves: true },
  // App icons: iOS (180), Android (192) and the T inside the 192 maskable icon (144).
  144: { size: 144, armL: 36, armR: 108, top: 33, armB: 36, serifB: 55, serifW: 7, sweepX: 67, stemL: 69, stemR: 75, bracketY: 104, footT: 114, footB: 119, footL: 54, footR: 90, curves: true },
  180: { size: 180, armL: 45, armR: 135, top: 42, armB: 46, serifB: 70, serifW: 8, sweepX: 84, stemL: 86, stemR: 94, bracketY: 130, footT: 142, footB: 148, footL: 67, footR: 113, curves: true },
  192: { size: 192, armL: 48, armR: 144, top: 44, armB: 48, serifB: 74, serifW: 9, sweepX: 90, stemL: 92, stemR: 100, bracketY: 138, footT: 152, footB: 158, footL: 72, footR: 120, curves: true },
};

/**
 * A complete SVG document: black tile + gold T.
 * px: the pixel size to declare (width/height), so a renderer draws it 1:1.
 * scale: draw the glyph at this fraction of the tile (the 512 maskable icon).
 * inset: put the drawing this many units in from each edge of a bigger tile
 *   (the 192 maskable icon: the 144 drawing in the middle of 192).
 */
export function markSvg(g, { px, scale = 1, inset = 0, title = "Turkan Abla" } = {}) {
  const s = g.size + 2 * inset;
  const off = inset + (g.size * (1 - scale)) / 2;
  const t = off === 0 && scale === 1 ? "" : ` transform="translate(${r(off)} ${r(off)})${scale === 1 ? "" : ` scale(${scale})`}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${px ?? s}" height="${px ?? s}" role="img" aria-label="${title}">
  <!-- Generated by scripts/generate-icons.mjs from scripts/brand-mark.mjs. Edit there, not here. -->
  <rect width="${s}" height="${s}" fill="${BLACK}"/>
  <path fill="${GOLD}"${t} d="${tPath(g)}"/>
</svg>
`;
}
