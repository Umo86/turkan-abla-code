/**
 * Locale identity for the whole app.
 *
 * Deliberately dependency-free: `node --test` type-strips these modules and
 * cannot resolve `@/` aliases, so a top-level import here would make the file
 * untestable (same rule as plans.ts, availability.ts and onlineCharge.ts).
 * Nothing under src/lib/i18n may import React, next/headers, or anything else
 * Next-coupled - the dictionaries are read by server components, client
 * components, API routes, email composers and node tests alike.
 */

export type Locale = "en" | "tr";

export const LOCALES: readonly Locale[] = ["en", "tr"] as const;

export const DEFAULT_LOCALE: Locale = "en";

/** Cookie the switcher writes and the server reads. One year, lax, path=/. */
export const LOCALE_COOKIE = "ta_locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "tr";
}

/** Widen an untrusted value (cookie, query string, DB column) to a Locale. */
export function toLocale(value: unknown): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/**
 * The BCP-47 tag to hand to Intl. English is en-GB, not en-US: this is a UK
 * platform, so dates read "3 August 2026" and not "August 3, 2026".
 */
export function intlLocale(locale: Locale): "en-GB" | "tr-TR" {
  return locale === "tr" ? "tr-TR" : "en-GB";
}

/** Native name of each language, for the switcher. Never translated. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  tr: "Türkçe",
};
