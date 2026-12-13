# Turkan Abla brand guide

The brand is **black, gold and white**. It matches the logo (gold serif T on black,
`public/icons/mark.svg`), the coming-soon page (`src/app/coming-soon/page.tsx`, the
reference look) and the Instagram account. There is no rose, plum, navy, cream or beige.

## Colours

| Token / class | Hex | Use |
| --- | --- | --- |
| `--accent`, `bg-accent`, `text-accent` | `#F2BE71` | Gold. Fills, badges, rings, highlights, and text on DARK surfaces. Always put BLACK text on a gold fill. |
| `--accent-light`, `bg-accent-light` | `#F8D9A0` | Lighter gold for hover fills and tints. |
| `--accent-ink`, `text-accent-ink` | `#8A6414` | Darker gold for small text, links and eyebrows on WHITE (5.4:1 on white, passes WCAG AA). Never use `text-accent` on a light surface. |
| `--foreground` | `#0a0a0a` | Body text and headings (19.8:1 on white). |
| `--background` | `#ffffff` | Page background. |
| `--surface`, `bg-cream` | `#f7f7f7` | Alternate section bands and cards. Neutral grey, never beige. |
| `--rose`, `bg-rose`, `text-rose` | `#0a0a0a` | LEGACY NAME, now black. Primary buttons and emphasis. Will be renamed to `ink`/`black` in a mechanical pass. |
| `--rose-dark` | `#262626` | Hover for black buttons. |
| Greys | Tailwind `gray-*` | Secondary text (`gray-600` or darker on white), borders (`gray-200`). |

Status colours may stay green (success), red (error) and amber (warning). Charts use
black, gold and grey plus those status colours. Do not use violet, pink or purple.

## Buttons

- **Primary on light**: `.btn-rose` (black, white text). Forms use `.primary`.
- **Primary on dark / accent CTA**: `.btn-gold` (gold fill, BLACK text).
- **Outline on dark**: `.btn-outline-dark`.
- **Hover: every button turns gold** - gold fill and border, black text and icons. Buttons styled
  inline add `btn-hover`; buttons that are already gold add `btn-hover-gold` (lighter gold
  `#F8D9A0` on hover). The shared classes above already include it. Keyboard focus shows the same
  gold; disabled buttons and touch taps do not. Do not add `hover:bg-*` colours to buttons.
  Exceptions: destructive (red) buttons keep their red hover; tabs, toggles/chips, menu items,
  sidebar items, cards and text links keep their own hover.
- Never white text on gold. Minimum tap height 44px.
- Focus rings: black on light surfaces, gold on dark (`.on-dark`, `footer`, `[data-on-dark]`). Never remove them.

## Logo

- The mark is a thin, high-contrast gold serif T (the original hand-drawn letter: thin arm, slim
  stem, small curved brackets under the arm ends, narrow flared foot, sitting slightly below the
  tile's centre) on its own black tile. Its geometry lives in `scripts/brand-mark.mjs`: a detailed
  drawing (`/icons/mark.svg`, 512 grid: arm 12, stem 24) and pixel-hinted drawings for 16, 28, 32,
  48, 56, 84, 144, 180 and 192px whose straight edges sit on whole pixels, no stroke under 1px.
  Keep it thin - do not thicken it for small sizes beyond the pixel floor. `node scripts/generate-icons.mjs` rewrites the
  SVGs and every PNG/ICO icon from it; never resize an old PNG.
- In headers use `<BrandMark />` (`src/components/BrandMark.tsx`): the inline 28px mark with one
  pixel-hinted drawing per screen density (28/56/84 device px), sharp on 1x, 2x and 3x screens. Do not use `next/image` for the mark and do not give it another CSS size.
- Wordmark: "Turkan Abla" (no umlaut in English copy) in Playfair Display (`font-playfair`). Do not use `font-serif`.
- Every header that shows the wordmark shows the mark with it (navbar, customer/business/staff login, staff dashboard).
- Do not recolour, stretch or add effects to the mark.

## Fonts

- Headings: Playfair Display (`font-playfair`, set on `h1`-`h6` globally).
- Body and UI: Inter (`font-inter`, the default on `body`).

## Email shell

All emails share one look (`src/emails/BrandHeader.tsx` plus the per-email styles):

1. Black header band with the gold T (`https://www.turkanabla.com/icons/icon-192.png`, 40px, alt "Turkan Abla") and a white Playfair "Turkan Abla" wordmark, with a gold line under it.
2. Hero image, then a black title band (gold eyebrow, white heading) and a 4px gold line.
3. White body, `#0a0a0a` headings, `#555555` body text, `#f7f7f7` cards with `#e5e5e5` borders.
4. Primary button: black (`#0a0a0a`) with white text. Small gold text on white uses `#8A6414`, never `#F2BE71`.
5. Footer: grey `#737373` text, `#8A6414` links, "TURKAN ABLA" wordmark line.

New emails must use `BrandHeader` and these values. Do not hard-code navy or old gold.

## Do

- Use black, white and gold, with grey for secondary text.
- Use `text-accent-ink` for gold text on white and `text-accent` on black.
- Put black text on gold fills.
- Reuse `.btn-rose`, `.btn-gold`, `.card-soft`.

## Do not

- Do not use `#8E3B46`, `#732F38`, `#C5A05C`, `#D4AF37`, `#1a1a2e`, `#FAF6F1` or any cream, beige, dusty pink or navy.
- Do not put white text on `bg-accent`.
- Do not use `text-accent` for small text on white.
- Do not add decorative purple or pink.
