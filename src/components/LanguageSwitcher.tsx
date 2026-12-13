"use client";

/**
 * The language switch: two words, "EN · TR" (r43 - no flags).
 *
 * A flag means a country, not a language (the Turkish flag reads as "Turkey"
 * to a Turkish speaker in London), and the codes are what people scan for.
 * Each code is its own 44px-tall button; the current one is drawn heavier with
 * a thin underline. Colour comes from `currentColor`, so it reads correctly
 * white over the home hero photo and black everywhere else.
 */

import { useLocale } from "@/context/LocaleContext";
import type { Locale } from "@/lib/i18n/config";
import { LOCALE_NAMES } from "@/lib/i18n/config";

const OPTIONS: { locale: Locale; code: string }[] = [
  { locale: "en", code: "EN" },
  { locale: "tr", code: "TR" },
];

export default function LanguageSwitcher({
  className = "",
}: {
  className?: string;
  /** Kept for older call sites; every size now draws the same two codes. */
  size?: "default" | "compact" | "wide";
}) {
  const { locale, setLocale } = useLocale();

  return (
    <div role="group" aria-label={`${LOCALE_NAMES.en} / ${LOCALE_NAMES.tr}`} className={`inline-flex items-center text-sm ${className}`}>
      {OPTIONS.map(({ locale: option, code }, index) => {
        const active = locale === option;
        return (
          <span key={option} className="inline-flex items-center">
            {index > 0 && <span aria-hidden="true" className="-mx-1 opacity-60">·</span>}
            <button
              type="button"
              onClick={() => setLocale(option)}
              aria-pressed={active}
              title={LOCALE_NAMES[option]}
              lang={option}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center tracking-[0.08em] transition ${
                active ? "font-semibold underline decoration-1 underline-offset-[6px]" : "font-normal opacity-75 hover:opacity-100"
              }`}
            >
              <span aria-hidden="true">{code}</span>
              <span className="sr-only">{LOCALE_NAMES[option]}</span>
            </button>
          </span>
        );
      })}
    </div>
  );
}
