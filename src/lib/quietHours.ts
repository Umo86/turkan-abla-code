/**
 * Quiet-hours insight for the business dashboard - the pure half.
 *
 * "Which of my opening hours over the next 7 days are emptiest?" is answered
 * from two things the dashboard already has: the business's opening hours and
 * its bookings. Opening hours are resolved with availability.ts (the same
 * arithmetic the slot picker and the booking validator use), bookings are
 * read on their stored London wall-clock fields (dateStr / time /
 * durationMins), so nothing here touches a timezone.
 *
 * The output is turned into quiet-time rules (offPeakDiscounts.ts shape) that
 * are saved through the existing business-profile PATCH - this file only
 * proposes them.
 *
 * Dependency-free on purpose (relative .ts imports of other dependency-free
 * modules only) so `node --test` can load it.
 */

import { dayNameFor, formatHhMm, parseHhMm, resolveWorkingWindow, type DayHours } from "./availability.ts";
import { addDaysToDateString } from "./quietDealAlerts.ts";
import { MAX_OFF_PEAK_RULES, type OffPeakDiscountRule } from "./offPeakDiscounts.ts";

export interface QuietHoursBooking {
  dateStr: string;
  time: string;
  durationMins: number;
  status: string;
}

export interface QuietWindow {
  dateStr: string;
  dayName: string;
  startMinutes: number;
  endMinutes: number;
  /** Booked share of capacity across the window, 0-1. */
  utilisation: number;
}

export interface QuietHoursResult {
  /** "no-hours": nothing is open in the next 7 days, so nothing to analyse. */
  state: "no-hours" | "ok";
  /** Total open minutes analysed (future only). */
  openMinutes: number;
  /** Active bookings that fall inside the analysed period. */
  bookingCount: number;
  /** Quietest windows, longest first, then soonest. */
  windows: QuietWindow[];
}

const ACTIVE = new Set(["booked", "confirmed", "completed"]);
export const BUCKET_MINUTES = 60;
/** A bucket at or under this share of capacity counts as quiet. */
export const QUIET_THRESHOLD = 0.25;

/**
 * Emptiest opening hours over the next `days` days (today included; today's
 * past hours are skipped).
 *
 * Opening hours are cut into 60-minute buckets from opening time; each
 * bucket's utilisation is booked minutes / (bucket length x capacity), where
 * capacity is the number of staff who can be booked in parallel (min 1).
 * Consecutive quiet buckets on the same day merge into one window.
 */
export function findQuietHours(opts: {
  businessHours: DayHours[] | undefined;
  bookings: QuietHoursBooking[];
  todayStr: string;
  nowMinutes: number;
  capacity?: number;
  days?: number;
  maxWindows?: number;
}): QuietHoursResult {
  const days = opts.days ?? 7;
  const capacity = Math.max(1, Math.floor(opts.capacity ?? 1));
  const maxWindows = opts.maxWindows ?? 4;

  const byDate = new Map<string, QuietHoursBooking[]>();
  for (const booking of opts.bookings) {
    if (!ACTIVE.has(booking.status)) continue;
    const list = byDate.get(booking.dateStr) ?? [];
    list.push(booking);
    byDate.set(booking.dateStr, list);
  }

  let openMinutes = 0;
  let bookingCount = 0;
  const windows: QuietWindow[] = [];

  for (let offset = 0; offset < days; offset++) {
    const dateStr = addDaysToDateString(opts.todayStr, offset);
    const dayName = dayNameFor(dateStr);
    if (!dayName) continue;
    const window = resolveWorkingWindow(opts.businessHours, undefined, dayName);
    if (!window) continue;

    const dayBookings = (byDate.get(dateStr) ?? [])
      .map((booking) => {
        const start = parseHhMm(booking.time);
        return start === null ? null : { start, end: start + Math.max(0, Number(booking.durationMins) || 0) };
      })
      .filter((value): value is { start: number; end: number } => value !== null);
    bookingCount += dayBookings.filter((b) => b.end > window.openMinutes && b.start < window.closeMinutes).length;

    let run: QuietWindow | null = null;
    let runBooked = 0;
    let runCapacity = 0;
    const flush = () => {
      if (run) {
        run.utilisation = runCapacity > 0 ? runBooked / runCapacity : 0;
        windows.push(run);
      }
      run = null;
      runBooked = 0;
      runCapacity = 0;
    };

    for (let start = window.openMinutes; start < window.closeMinutes; start += BUCKET_MINUTES) {
      const end = Math.min(start + BUCKET_MINUTES, window.closeMinutes);
      // Today: skip buckets that have already started.
      if (offset === 0 && start < opts.nowMinutes) {
        flush();
        continue;
      }
      const length = end - start;
      openMinutes += length;
      const booked = dayBookings.reduce((sum, b) => sum + Math.max(0, Math.min(end, b.end) - Math.max(start, b.start)), 0);
      const bucketCapacity = length * capacity;
      const utilisation = bucketCapacity > 0 ? Math.min(1, booked / bucketCapacity) : 1;
      if (utilisation <= QUIET_THRESHOLD) {
        if (!run) run = { dateStr, dayName, startMinutes: start, endMinutes: end, utilisation: 0 };
        else run.endMinutes = end;
        runBooked += Math.min(booked, bucketCapacity);
        runCapacity += bucketCapacity;
      } else {
        flush();
      }
    }
    flush();
  }

  if (openMinutes === 0) return { state: "no-hours", openMinutes: 0, bookingCount, windows: [] };

  const ranked = windows
    .sort(
      (a, b) =>
        // Soonest before longest: preferring long windows dropped TODAY (its
        // past hours are cut off, so it is always shorter) from the list.
        a.utilisation - b.utilisation ||
        a.dateStr.localeCompare(b.dateStr) ||
        (b.endMinutes - b.startMinutes) - (a.endMinutes - a.startMinutes) ||
        a.startMinutes - b.startMinutes
    )
    .slice(0, Math.max(0, maxWindows))
    // Show them in calendar order once the quietest have been picked.
    .sort((a, b) => a.dateStr.localeCompare(b.dateStr) || a.startMinutes - b.startMinutes);

  return { state: "ok", openMinutes, bookingCount, windows: ranked };
}

/** The best existing rule that fully covers this window, or null. */
export function coveringRule(window: QuietWindow, rules: OffPeakDiscountRule[] | undefined | null): OffPeakDiscountRule | null {
  let best: OffPeakDiscountRule | null = null;
  for (const rule of rules ?? []) {
    if (!rule || !Array.isArray(rule.days) || !rule.days.includes(window.dayName)) continue;
    const start = parseHhMm(rule.startTime);
    const end = rule.endTime === "24:00" ? 24 * 60 : parseHhMm(rule.endTime);
    if (start === null || end === null) continue;
    if (start <= window.startMinutes && end >= window.endMinutes && Number(rule.discountPercent) > 0) {
      if (!best || Number(rule.discountPercent) > Number(best.discountPercent)) best = rule;
    }
  }
  return best;
}

/** Stable id so offering the same hours again UPDATES the rule instead of duplicating it. */
export function insightRuleId(startMinutes: number, endMinutes: number): string {
  return `quiet-${formatHhMm(startMinutes).replace(":", "")}-${formatHhMm(endMinutes).replace(":", "")}`;
}

/**
 * Merge the chosen quiet windows into the business's existing rules.
 *
 * Windows with the same hours collapse into one rule across their weekdays
 * (e.g. Tue + Thu 14:00-16:00). A rule this feature created earlier for the
 * same hours (same id) is updated in place - its days are unioned and its
 * percentage replaced - everything else is left exactly as it was.
 *
 * Returns null when the result would exceed `maxRules` (the API keeps
 * MAX_OFF_PEAK_RULES).
 */
export function mergeQuietRules(
  existing: OffPeakDiscountRule[] | undefined | null,
  windows: QuietWindow[],
  percent: number,
  label: string,
  maxRules = MAX_OFF_PEAK_RULES
): OffPeakDiscountRule[] | null {
  const discountPercent = Math.min(90, Math.max(1, Math.round(percent)));
  const result = (existing ?? []).map((rule) => ({ ...rule, days: [...rule.days] }));
  for (const window of windows) {
    const id = insightRuleId(window.startMinutes, window.endMinutes);
    const found = result.find((rule) => rule.id === id);
    if (found) {
      if (!found.days.includes(window.dayName)) found.days.push(window.dayName);
      found.discountPercent = discountPercent;
    } else {
      result.push({
        id,
        label,
        discountPercent,
        days: [window.dayName],
        startTime: formatHhMm(window.startMinutes),
        endTime: formatHhMm(window.endMinutes),
      });
    }
  }
  // Weekdays in week order, so a rule reads "Tuesday, Thursday, Friday",
  // not in whatever order the next seven days happened to start.
  for (const rule of result) rule.days.sort((x, y) => weekdayIndex(x) - weekdayIndex(y));
  return result.length > maxRules ? null : result;
}

const WEEK_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
function weekdayIndex(day: string): number {
  const index = WEEK_ORDER.indexOf(day);
  return index === -1 ? WEEK_ORDER.length : index;
}
