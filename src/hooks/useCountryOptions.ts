"use client";

import { useMemo } from "react";
import { useLocale } from "@/context/LocaleContext";
import { sortedWorldCountries } from "@/lib/worldCountries";

/**
 * The country <option>s a plain select renders: every country in the world
 * (src/lib/worldCountries.ts - anyone in any country may sign up), labelled
 * in the UI language. The UK and Turkey come first - most businesses and
 * customers are there - then the rest alphabetically. Values are ISO codes.
 * The searchable picker (src/components/CountrySelect.tsx) reads the same list.
 *
 * `current` is accepted for call-site compatibility: every real code is listed.
 */
export function useCountryOptions(current?: string): { code: string; label: string }[] {
  void current;
  const { locale } = useLocale();
  return useMemo(
    () => sortedWorldCountries(locale).map((c) => ({ code: c.code, label: locale === "tr" ? c.name.tr : c.name.en })),
    [locale]
  );
}
