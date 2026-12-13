/**
 * The Turkan Abla mark (gold serif T on its black tile) for headers, drawn
 * inline in a fixed 28 x 28 CSS-pixel box.
 *
 * Three pixel-hinted drawings from scripts/brand-mark.mjs, one per screen
 * density, so every straight edge lands on a whole DEVICE pixel:
 *   1x -> HINTED[28] (28 device px), 2x -> HINTED[56], 3x -> HINTED[84].
 * globals.css (.brand-mark-*) shows the one that matches the screen. Inline,
 * so there is no image request, no next/image resampling, no layout shift.
 * Keep the paths in step with scripts/brand-mark.mjs
 * (tests/r31-gold-logo.test.mjs checks).
 *
 * Do not resize it with CSS: another box would scale the hinted drawings off
 * the pixel grid. It is always paired with the "Turkan Abla" wordmark, so it
 * is decorative (aria-hidden).
 */
export const BRAND_MARK_PATHS = {
  28: "M7 6 H21 V11 H20 C19.425 8.94 18.795 7.908 18.16 7.484 C17.585 7.12 16.495 7 15 7 V19 C15 20.648 15.18 21.588 15.6 22.06 C16.02 22.528 16.8 22.884 18 23 V24 H10 V23 C11.2 22.884 11.98 22.528 12.4 22.06 C12.82 21.588 13 20.648 13 19 V7 C11.505 7 10.415 7.12 9.84 7.484 C9.205 7.908 8.575 8.94 8 11 H7 Z",
  56: "M14 13 H42 V22 H39 C38.08 18.395 37.072 16.589 36.056 15.847 C35.136 15.21 33.392 15 31 15 H30 V40 C30 42.06 30.3 43.235 31 43.825 C31.7 44.41 33 44.855 35 45 V47 H21 V45 C23 44.855 24.3 44.41 25 43.825 C25.7 43.235 26 42.06 26 40 V15 H25 C22.608 15 20.864 15.21 19.944 15.847 C18.928 16.589 17.92 18.395 17 22 H14 Z",
  84: "M21 19 H63 V32 H59 C57.39 26.335 55.626 23.497 53.848 22.331 C52.238 21.33 49.186 21 45 21 H44 V60 C44 62.472 44.54 63.882 45.8 64.59 C47.06 65.292 49.4 65.826 53 66 V69 H31 V66 C34.6 65.826 36.94 65.292 38.2 64.59 C39.46 63.882 40 62.472 40 60 V21 H39 C34.814 21 31.762 21.33 30.152 22.331 C28.374 23.497 26.61 26.335 25 32 H21 Z",
} as const;

export default function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      width={28}
      height={28}
      aria-hidden="true"
      focusable="false"
      className={`block h-7 w-7 shrink-0 ${className}`}
    >
      {/* rx 6 = Tailwind rounded-md, the tile's corner. */}
      <rect width="28" height="28" rx="6" fill="#000000" />
      <path className="brand-mark-1x" fill="#F2BE71" d={BRAND_MARK_PATHS[28]} />
      <path className="brand-mark-2x" fill="#F2BE71" transform="scale(0.5)" d={BRAND_MARK_PATHS[56]} />
      <path className="brand-mark-3x" fill="#F2BE71" transform="scale(0.333333)" d={BRAND_MARK_PATHS[84]} />
    </svg>
  );
}
