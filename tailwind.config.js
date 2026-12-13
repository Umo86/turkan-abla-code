/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    // r43: SHARP, near-square corners site-wide (owner decision, 5 Dec 2026).
    // The whole scale is remapped rather than swept file by file, so every
    // existing rounded-* class lands on one of three radii: 4px for controls
    // (buttons, inputs, chips, notices), 8px for cards and panels, full for
    // avatars, dots and switches only.
    borderRadius: {
      none: "0",
      sm: "2px",
      DEFAULT: "4px",
      md: "4px",
      lg: "4px",
      xl: "4px",
      "2xl": "8px",
      "3xl": "8px",
      full: "9999px",
      control: "4px",
      card: "8px",
      tile: "8px",
    },
    // r43: cards rest flat (1px hairline border, no shadow); shadows are kept
    // for things that float: menus, sheets, dialogs, sticky bars.
    boxShadow: {
      none: "none",
      sm: "none",
      DEFAULT: "none",
      rest: "none",
      md: "0 4px 16px -4px rgb(0 0 0 / 0.10)",
      raised: "0 4px 16px -4px rgb(0 0 0 / 0.10)",
      lg: "0 8px 24px -6px rgb(0 0 0 / 0.14)",
      xl: "0 16px 40px -12px rgb(0 0 0 / 0.20)",
      "2xl": "0 24px 56px -16px rgb(0 0 0 / 0.28)",
      overlay: "0 24px 56px -16px rgb(0 0 0 / 0.28)",
      inner: "inset 0 1px 2px 0 rgb(0 0 0 / 0.05)",
    },
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        accent: { DEFAULT: "#F2BE71", light: "#F8D9A0", ink: "#8A6414" },
        secondary: "var(--secondary)",
        // Legacy name, resolves to BLACK (see docs/BRAND.md). Hex so /opacity works.
        rose: { DEFAULT: "#0a0a0a", dark: "#262626" },
        // Warm off-white for alternate section bands (r43).
        cream: "#F7F5F2",
        ink: "#0A0A0A",
      },
      maxWidth: {
        container: "75rem", // 1200px (r43)
        doc: "44rem", // text pages (r43)
        measure: "68ch",
      },
      minHeight: {
        control: "48px",
      },
      fontFamily: {
        inter: ["var(--font-inter)"],
        playfair: ["var(--font-playfair)"],
      },
      animation: {
        // r34: mobile menu entrance (was framer-motion: opacity 0 -> 1, y -20px -> 0).
        'drawer-in': 'drawer-in 200ms ease-out both',
      },
      keyframes: {
        'drawer-in': {
          '0%': { opacity: '0', transform: 'translateY(-20px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
};
