"use client";

/**
 * Carries the locale from the server render into every client component.
 *
 * The provider is SEEDED with the value the server already used, so there is no
 * post-hydration swap: no hydration mismatch, and no flash of English before
 * Turkish appears. That is the whole reason the locale lives in a cookie rather
 * than localStorage - localStorage cannot be read during SSR, so a
 * localStorage-driven language would guarantee one or the other.
 */

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";

import type { Dict, Messages, TFunction } from "@/lib/i18n/t";
import { makeT } from "@/lib/i18n/t";
import type { Locale } from "@/lib/i18n/config";
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/lib/i18n/config";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";

interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
});

export function LocaleProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const router = useRouter();

  const setLocale = useCallback(
    (next: Locale) => {
      if (next === locale) return;

      // 1. Persist for the next request. Lax so it survives a normal navigation
      //    back from Stripe; not httpOnly, because the switcher writes it.
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
      // 2. Re-render every mounted client component immediately.
      setLocaleState(next);
      // 3. Keep the document in step for screen readers and CSS `:lang`.
      document.documentElement.lang = next;
      // 4. Re-render the server-rendered half against the new cookie.
      router.refresh();
      // 5. Remember it on the profile so emails match. Best effort, ignored.
      void persistToProfile(next);
    },
    [locale, router]
  );

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

/** The call site idiom: `const t = useT(bookingMessages)`. */
export function useT<D extends Dict>(messages: Messages<D>): TFunction<D> {
  const { locale } = useLocale();
  return useMemo(() => makeT(messages, locale), [messages, locale]);
}

async function persistToProfile(locale: Locale): Promise<void> {
  try {
    const token = await getSupabaseAccessToken();
    if (!token) return; // Signed out: the cookie is the whole story.
    await fetch("/api/account/locale", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ locale }),
    });
  } catch {
    // Never let a language switch fail because a network call did.
  }
}
