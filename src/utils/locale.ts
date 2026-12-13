/**
 * The only module that reads the locale off a request.
 *
 * Resolution order, deliberately: explicit choice (cookie) beats browser
 * preference (Accept-Language) beats English. A visitor who has pressed the
 * language button must never be overridden by their browser settings.
 *
 * Lives in src/utils rather than src/lib/i18n because it imports `next/headers`
 * - src/lib/i18n has to stay strippable by `node --test`.
 */

import { cookies, headers } from "next/headers";
import type { NextRequest } from "next/server";

import type { Locale } from "@/lib/i18n/config";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale } from "@/lib/i18n/config";

/**
 * Pick the best supported locale out of an Accept-Language header.
 *
 * Handles quality values ("tr-TR,tr;q=0.9,en;q=0.8") and region subtags, so
 * `tr-CY` (Turkish Cypriot) resolves to Turkish. Unknown languages fall
 * through to English rather than to the first entry.
 */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;

  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params
        .map((p) => p.trim())
        .find((p) => p.startsWith("q="));
      const quality = q ? Number.parseFloat(q.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), quality: Number.isFinite(quality) ? quality : 0 };
    })
    .filter((entry) => entry.tag && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality);

  for (const { tag } of ranked) {
    const base = tag.split("-")[0];
    if (base === "tr") return "tr";
    if (base === "en") return "en";
  }
  return null;
}

/**
 * Server components and layouts. Both `cookies()` and `headers()` are async in
 * this fork of Next, and reading either opts the route into dynamic rendering.
 */
export async function getServerLocale(): Promise<Locale> {
  const cookieStore = await cookies();
  const stored = cookieStore.get(LOCALE_COOKIE)?.value;
  if (isLocale(stored)) return stored;

  const headerStore = await headers();
  return localeFromAcceptLanguage(headerStore.get("accept-language")) ?? DEFAULT_LOCALE;
}

/** Route handlers, which hold the request object directly. */
export function localeFromRequest(request: NextRequest | Request): Locale {
  const asNext = request as NextRequest;
  const cookieValue =
    typeof asNext.cookies?.get === "function"
      ? asNext.cookies.get(LOCALE_COOKIE)?.value
      : readCookieHeader(request.headers.get("cookie"));
  if (isLocale(cookieValue)) return cookieValue;

  return localeFromAcceptLanguage(request.headers.get("accept-language")) ?? DEFAULT_LOCALE;
}

function readCookieHeader(header: string | null): string | undefined {
  if (!header) return undefined;
  for (const pair of header.split(";")) {
    const [name, ...rest] = pair.trim().split("=");
    if (name === LOCALE_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}
