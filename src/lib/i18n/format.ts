/**
 * Locale-aware display formatting. Dependency-free, same node --test rule as
 * the rest of src/lib/i18n.
 *
 * House convention (documented in src/lib/dates.ts): use Intl with an EXPLICIT
 * locale string rather than date-fns tokens, which cost bundle size and throw
 * on `YYYY`/`DD`. These helpers replace the ~25 inline
 * `toLocaleDateString("en-GB", ...)` call sites.
 *
 * NOT for parsing. src/lib/londonTime.ts keeps its own "en-US" numeric
 * formatter - that one is a parser with a memoised singleton, and making it
 * locale-aware would corrupt every slot calculation.
 */

import type { Locale } from "./config.ts";
import { intlLocale } from "./config.ts";
import { formatMoney as formatMoneyIn } from "../markets.ts";

function fmt(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(intlLocale(locale), options);
}

/** "Monday 3 August 2026" / "3 Ağustos 2026 Pazartesi" */
export function formatLongDate(locale: Locale, date: Date): string {
  return fmt(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);
}

/**
 * "Sun, 13 Dec 2026" / "Paz, 13 Ara 2026". Turkish puts the short weekday
 * AFTER the year ("13 Ara 2026 Paz"), which read as if it belonged to the
 * next item (r28): it is put first, as in English, in both languages.
 */
export function formatShortDate(locale: Locale, date: Date): string {
  const formatter = fmt(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  if (locale !== "tr") return formatter.format(date);
  const parts = formatter.formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const rest = fmt(locale, { day: "numeric", month: "short", year: "numeric" }).format(date);
  return weekday ? `${weekday}, ${rest}` : rest;
}

/** "3 Aug" / "3 Ağu" - compact, for dense lists and chart axes. */
export function formatDayLabel(locale: Locale, date: Date): string {
  return fmt(locale, { day: "numeric", month: "short" }).format(date);
}

/** "August 2026" / "Ağustos 2026" - calendar headers, "member since". */
export function formatMonthYear(locale: Locale, date: Date): string {
  return fmt(locale, { month: "long", year: "numeric" }).format(date);
}

/** "Monday" / "Pazartesi" - DISPLAY ONLY. Never use as an availability key. */
export function formatWeekday(locale: Locale, date: Date): string {
  return fmt(locale, { weekday: "long" }).format(date);
}

/** "3 Aug 2026, 14:30" / "3 Ağu 2026 14:30" */
export function formatDateTime(locale: Locale, date: Date): string {
  return fmt(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    // 24-hour in both languages: UK and Turkish salons both write 14:30.
    hourCycle: "h23",
  }).format(date);
}

/**
 * "14:30" -> "14:30" in both languages.
 *
 * UK salons (and their customers) write appointment times on the 24-hour
 * clock - "09:00-17:00", not the US "9:00 AM - 5:00 PM" - and so does Turkey.
 * Takes the stored "HH:mm" string rather than a Date so it cannot drift by a
 * timezone: appointment times are wall-clock values, not instants. The locale
 * argument stays so call sites need not change if a market ever differs.
 */
export function formatTime(_locale: Locale, hhmm: string): string {
  const [hoursRaw, minutesRaw] = String(hhmm).split(":");
  const hours = Number(hoursRaw);
  const minutes = Number(minutesRaw);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return String(hhmm);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Money stays en-GB in BOTH languages: "£1,250.00", never "£1.250,00".
 *
 * Turkish digit grouping swaps the comma and the full stop, so a Turkish-
 * formatted sterling price reads as a thousand times too small (or too large)
 * to anyone glancing at it. Every user of this platform pays in pounds and
 * lives with UK-formatted prices on their bank statement, so the ambiguity is
 * not worth the localisation purity.
 */
export function formatMoneyGbp(minor: number, options?: { alwaysPence?: boolean }): string {
  const pence = Math.round(minor);
  const showPence = options?.alwaysPence || pence % 100 !== 0;
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: showPence ? 2 : 0,
    maximumFractionDigits: showPence ? 2 : 0,
  }).format(pence / 100);
}

/**
 * Money in a business's or booking's own currency (GBP, EUR or TRY).
 *
 * Use this wherever a business or booking is in scope - service prices,
 * booking totals, deposits, refunds, gift cards. formatMoneyGbp stays for
 * platform fees, which are always billed in GBP (src/lib/markets.ts).
 */
export function formatMoney(
  minor: number,
  currency: unknown,
  options?: { alwaysPence?: boolean }
): string {
  return formatMoneyIn(minor, currency, options);
}

/**
 * A service's price, or a business's cheapest ("From ...") price. A free
 * service (0) is shown with the translated "Free" label the caller passes,
 * never as "£0" (r28); a missing price (NaN, not a number) shows nothing.
 * Every service-price display goes through here.
 */
export function formatServicePrice(
  minor: number,
  currency: unknown,
  freeLabel: string,
  options?: { alwaysPence?: boolean }
): string {
  // A missing or unreadable price is NOT free: nothing is shown for it (a
  // price that is not there must never read "Free"). Only a real 0 - which
  // the catalogue allows only for a service the owner marked free
  // (serviceValidation.ts) - is the Free label.
  if (typeof minor !== "number" || !Number.isFinite(minor)) return "";
  if (Math.round(minor) === 0) return freeLabel;
  return formatMoneyIn(minor, currency, options);
}

/** Grouped integers for stats ("1,204" / "1.204"). Not for money. */
export function formatNumber(locale: Locale, value: number): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(value);
}
