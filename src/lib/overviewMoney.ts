/**
 * The business Overview's money figures - ONE place for the rules.
 *
 * Used by GET /api/business/overview (which aggregates in SQL with the period
 * bounds worked out here) and by the Overview itself. Import-free apart from
 * relative .ts imports, so `node --test` loads it directly.
 *
 * Rules (owner request, 6 Dec 2026):
 *  - Every booking time is a Europe/London wall-clock time (londonTime.ts), so
 *    "today", "this week" (Monday to Sunday) and "this month" are London days.
 *  - Earned = completed bookings, plus money really kept on cancelled or
 *    no-show bookings (a no-show fee or a kept deposit that was charged and
 *    not refunded), plus paid shop orders when the plan has the shop.
 *  - Still booked = bookings with status booked/confirmed in the period.
 *  - Expected = earned + still booked. Cancelled and no-show bookings are never
 *    "expected"; an unpaid fee is never counted.
 *  - Months are compared only when there is enough data: at least one FULL
 *    previous calendar month (the business was already on the platform when
 *    it started) with at least one completed booking.
 */

import { londonSlotMillis } from "./londonTime.ts";

export type OverviewBookingStatus = "booked" | "confirmed" | "completed" | "cancelled" | "no_show";

export const HISTORY_MONTHS = 6;

const LONDON_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });

/** The London calendar date of an instant, as "yyyy-mm-dd". */
export function londonDateOf(ms: number): string {
  const parts = LONDON_DATE.formatToParts(new Date(ms));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const pad = (value: number) => String(value).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};
const splitDate = (date: string) => date.split("-").map(Number) as [number, number, number];

/** "2026-12" -> "2026-11" (n = -1), month keys never touch time zones. */
export function shiftMonthKey(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const index = y * 12 + (m - 1) + n;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/** Midnight London at the start of a month key ("2026-12"). */
export function monthStartMs(key: string): number {
  return londonSlotMillis(`${key}-01`, "00:00");
}

export interface OverviewBounds {
  /** London date today, "yyyy-mm-dd". */
  today: string;
  /** Day of the month today (1-31): the "so far" comparison length. */
  dayOfMonth: number;
  monthKey: string;
  todayStart: number;
  tomorrowStart: number;
  /** Monday 00:00 London. */
  weekStart: number;
  /** The next Monday 00:00 London (exclusive). */
  weekEnd: number;
  monthStart: number;
  monthEnd: number;
  lastMonthKey: string;
  lastMonthStart: number;
  /** Last month's first `dayOfMonth` days (capped at its length), exclusive end. */
  lastMonthPaceEnd: number;
  /** Start of the oldest month in the series. */
  historyStart: number;
  /** HISTORY_MONTHS keys, oldest first, ending with the current month. */
  monthKeys: string[];
  /** The window the query must read: [rangeStart, rangeEnd). */
  rangeStart: number;
  rangeEnd: number;
}

export function overviewBounds(nowMs: number): OverviewBounds {
  const today = londonDateOf(nowMs);
  const [y, m, d] = splitDate(today);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const sinceMonday = (weekday + 6) % 7;
  const monthKey = `${y}-${pad(m)}`;
  const lastMonthKey = shiftMonthKey(monthKey, -1);
  const [ly, lm] = lastMonthKey.split("-").map(Number);
  const lastMonthLength = new Date(Date.UTC(ly, lm, 0)).getUTCDate();
  const paceDays = Math.min(d, lastMonthLength);
  const monthKeys = Array.from({ length: HISTORY_MONTHS }, (_, i) => shiftMonthKey(monthKey, i - (HISTORY_MONTHS - 1)));
  const bounds = {
    today,
    dayOfMonth: d,
    monthKey,
    todayStart: londonSlotMillis(today, "00:00"),
    tomorrowStart: londonSlotMillis(ymd(y, m, d + 1), "00:00"),
    weekStart: londonSlotMillis(ymd(y, m, d - sinceMonday), "00:00"),
    weekEnd: londonSlotMillis(ymd(y, m, d - sinceMonday + 7), "00:00"),
    monthStart: monthStartMs(monthKey),
    monthEnd: monthStartMs(shiftMonthKey(monthKey, 1)),
    lastMonthKey,
    lastMonthStart: monthStartMs(lastMonthKey),
    lastMonthPaceEnd: londonSlotMillis(ymd(ly, lm, paceDays + 1), "00:00"),
    historyStart: monthStartMs(monthKeys[0]),
    monthKeys,
    rangeStart: 0,
    rangeEnd: 0,
  };
  bounds.rangeStart = Math.min(bounds.historyStart, bounds.weekStart);
  bounds.rangeEnd = Math.max(bounds.monthEnd, bounds.weekEnd);
  return bounds;
}

// ---------------------------------------------------------------------------
// One booking's contribution

export interface MoneyRow {
  startMs: number;
  status: OverviewBookingStatus | string;
  priceMinor: number;
  /** Money charged on this booking and not refunded (deposit, full payment, no-show fee). */
  keptMinor?: number;
}

/** What a booking adds to "earned" and to "still booked", in minor units. */
export function bookingContribution(row: Pick<MoneyRow, "status" | "priceMinor" | "keptMinor">): { earned: number; booked: number; counted: boolean; completed: boolean } {
  const price = Math.max(0, Math.round(Number(row.priceMinor) || 0));
  switch (row.status) {
    case "completed":
      return { earned: price, booked: 0, counted: true, completed: true };
    case "booked":
    case "confirmed":
      return { earned: 0, booked: price, counted: true, completed: false };
    case "cancelled":
    case "no_show":
      // Never expected; only money actually charged and kept counts.
      return { earned: Math.max(0, Math.round(Number(row.keptMinor) || 0)), booked: 0, counted: false, completed: false };
    default:
      return { earned: 0, booked: 0, counted: false, completed: false };
  }
}

export interface MoneyPeriod {
  /** Completed + kept fees (+ paid shop orders when the plan has the shop). */
  earnedMinor: number;
  /** Booked/confirmed, not yet completed. */
  bookedMinor: number;
  /** earned + booked. */
  expectedMinor: number;
  /** Bookings that are booked, confirmed or completed. */
  bookings: number;
  completed: number;
  /** Paid shop orders in the period (already inside earnedMinor when included). */
  shopMinor: number;
}

export const EMPTY_PERIOD: MoneyPeriod = { earnedMinor: 0, bookedMinor: 0, expectedMinor: 0, bookings: 0, completed: 0, shopMinor: 0 };

/** Raw sums as the SQL returns them (bookings only, shop separate). */
export interface RawPeriod {
  earned?: unknown;
  booked?: unknown;
  bookings?: unknown;
  completed?: unknown;
  shop?: unknown;
}

const int = (value: unknown) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? n : 0;
};

/** Raw sums -> a period; shop orders count only when the plan has the shop. */
export function toPeriod(raw: RawPeriod | null | undefined, shopIncluded: boolean): MoneyPeriod {
  const shop = shopIncluded ? Math.max(0, int(raw?.shop)) : 0;
  const earnedMinor = Math.max(0, int(raw?.earned)) + shop;
  const bookedMinor = Math.max(0, int(raw?.booked));
  return { earnedMinor, bookedMinor, expectedMinor: earnedMinor + bookedMinor, bookings: Math.max(0, int(raw?.bookings)), completed: Math.max(0, int(raw?.completed)), shopMinor: shop };
}

/**
 * The same sums in JavaScript - the reference the SQL must agree with
 * (tests run both against the same rows).
 */
export function sumPeriod(rows: readonly MoneyRow[], from: number, to: number, shop: readonly { atMs: number; totalMinor: number }[] = [], shopIncluded = false): MoneyPeriod {
  const raw = { earned: 0, booked: 0, bookings: 0, completed: 0, shop: 0 };
  for (const row of rows) {
    if (!(row.startMs >= from && row.startMs < to)) continue;
    const c = bookingContribution(row);
    raw.earned += c.earned;
    raw.booked += c.booked;
    if (c.counted) raw.bookings += 1;
    if (c.completed) raw.completed += 1;
  }
  for (const order of shop) if (order.atMs >= from && order.atMs < to) raw.shop += Math.max(0, int(order.totalMinor));
  return toPeriod(raw, shopIncluded);
}

// ---------------------------------------------------------------------------
// Months

export interface MonthPoint {
  /** "yyyy-mm" */
  key: string;
  earnedMinor: number;
  bookedMinor: number;
  completed: number;
}

/** The HISTORY_MONTHS series, oldest first, zero-filled. */
export function monthSeries(keys: readonly string[], raw: readonly ({ month?: unknown } & RawPeriod)[], shopIncluded: boolean): MonthPoint[] {
  const byKey = new Map(raw.map((row) => [String(row.month), row]));
  return keys.map((key) => {
    const period = toPeriod(byKey.get(key), shopIncluded);
    return { key, earnedMinor: period.earnedMinor, bookedMinor: period.bookedMinor, completed: period.completed };
  });
}

/**
 * Enough data to compare months: some calendar month BEFORE the current one
 * had at least one completed booking, and the business was already here when
 * that month began (so it is a full month, not a partial first one).
 * `startedMs` = the earlier of the account's creation and its first booking.
 */
export function hasEnoughMonthData(months: readonly MonthPoint[], currentKey: string, startedMs: number | null | undefined): boolean {
  if (startedMs == null || !Number.isFinite(Number(startedMs))) return false;
  return months.some((month) => month.key < currentKey && month.completed > 0 && Number(startedMs) <= monthStartMs(month.key));
}

/** Percentage change, or null when there is nothing to compare against. */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export interface MonthComparison {
  /** This month: earned so far + still booked. */
  thisMonthMinor: number;
  /** Last month: what it earned. */
  lastMonthMinor: number;
  diffMinor: number;
  /** null when last month earned nothing. */
  percent: number | null;
  /** "So far": this month to date vs the same number of days last month. */
  days: number;
  paceThisMinor: number;
  paceLastMinor: number;
  paceDiffMinor: number;
  pacePercent: number | null;
}

export function compareMonths(input: { month: MoneyPeriod; lastMonthEarnedMinor: number; monthToDateEarnedMinor: number; lastMonthPace: MoneyPeriod; days: number }): MonthComparison {
  const thisMonthMinor = input.month.expectedMinor;
  const lastMonthMinor = Math.max(0, input.lastMonthEarnedMinor);
  const paceThisMinor = Math.max(0, input.monthToDateEarnedMinor);
  const paceLastMinor = input.lastMonthPace.earnedMinor;
  return {
    thisMonthMinor,
    lastMonthMinor,
    diffMinor: thisMonthMinor - lastMonthMinor,
    percent: percentChange(thisMonthMinor, lastMonthMinor),
    days: input.days,
    paceThisMinor,
    paceLastMinor,
    paceDiffMinor: paceThisMinor - paceLastMinor,
    pacePercent: percentChange(paceThisMinor, paceLastMinor),
  };
}

// ---------------------------------------------------------------------------
// The API response

export interface OverviewSummary {
  generatedAt: number;
  today: string;
  shopIncluded: boolean;
  todayPeriod: MoneyPeriod;
  week: MoneyPeriod;
  month: MoneyPeriod;
  months: MonthPoint[];
  enoughData: boolean;
  comparison: MonthComparison | null;
}

export interface OverviewRawResult {
  periods?: Record<string, RawPeriod | undefined> | null;
  months?: ({ month?: unknown } & RawPeriod)[] | null;
  firstBookingMs?: unknown;
  createdAtMs?: unknown;
}

const optionalMs = (value: unknown): number | null => {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** The SQL result -> what the Overview shows. */
export function buildOverviewSummary(raw: OverviewRawResult, bounds: OverviewBounds, shopIncluded: boolean, nowMs: number): OverviewSummary {
  const periods = raw.periods ?? {};
  const todayPeriod = toPeriod(periods.today, shopIncluded);
  const week = toPeriod(periods.week, shopIncluded);
  const month = toPeriod(periods.month, shopIncluded);
  const months = monthSeries(bounds.monthKeys, raw.months ?? [], shopIncluded);
  const starts = [optionalMs(raw.createdAtMs), optionalMs(raw.firstBookingMs)].filter((value): value is number => value !== null);
  const startedMs = starts.length > 0 ? Math.min(...starts) : null;
  const enoughData = hasEnoughMonthData(months, bounds.monthKey, startedMs);
  const lastMonth = months.find((point) => point.key === bounds.lastMonthKey);
  const comparison = enoughData
    ? compareMonths({
        month,
        lastMonthEarnedMinor: lastMonth?.earnedMinor ?? 0,
        monthToDateEarnedMinor: toPeriod(periods.monthToDate, shopIncluded).earnedMinor,
        lastMonthPace: toPeriod(periods.lastMonthPace, shopIncluded),
        days: bounds.dayOfMonth,
      })
    : null;
  return { generatedAt: nowMs, today: bounds.today, shopIncluded, todayPeriod, week, month, months, enoughData, comparison };
}

/** [name, from, to] for every period the SQL sums. */
export function periodWindows(bounds: OverviewBounds): [string, number, number][] {
  return [
    ["today", bounds.todayStart, bounds.tomorrowStart],
    ["week", bounds.weekStart, bounds.weekEnd],
    ["month", bounds.monthStart, bounds.monthEnd],
    // Month to date: up to the end of today (the "so far" side).
    ["monthToDate", bounds.monthStart, bounds.tomorrowStart],
    ["lastMonthPace", bounds.lastMonthStart, bounds.lastMonthPaceEnd],
  ];
}
