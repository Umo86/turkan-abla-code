/**
 * Pure working-hours arithmetic, shared by the browser slot picker and the
 * server-side booking validator so they can never disagree.
 *
 * Deliberately dependency-free: `node --test` type-strips these modules and
 * cannot resolve `@/` aliases, so anything imported at the top level here
 * would make the file untestable (same rule as onlineCharge.ts and
 * promotionsServer.ts).
 *
 * Everything below works in MINUTES SINCE MIDNIGHT, which is timezone-free.
 * Converting a wall-clock slot to an instant is the caller's job (and must go
 * through venueSlotMillis with the venue’s time zone).
 */

export interface DayHours {
  day: string; // "Monday"...
  open: string; // "09:00"
  close: string; // "17:00"
  isClosed?: boolean;
  closed?: boolean; // some records use `closed` instead of `isClosed`
  isWorking?: boolean; // staff hours use isWorking instead of a closed flag
}

export interface WorkingWindow {
  openMinutes: number;
  closeMinutes: number;
}

/**
 * One dated absence - annual leave, sickness, training. Inclusive both ends,
 * "YYYY-MM-DD" (see supabase/migrations/0016_staff_time_off.sql). Zero-padded
 * ISO dates compare correctly as strings, so no parsing or timezone maths is
 * needed to decide whether a day falls inside a range.
 */
export interface TimeOffRange {
  startDate: string;
  endDate: string;
}

/** Is this staff member away on `dateStr`? */
export function isOnTimeOff(dateStr: string, ranges: TimeOffRange[] | undefined): boolean {
  if (!ranges || ranges.length === 0) return false;
  return ranges.some(
    (range) =>
      typeof range?.startDate === "string" &&
      typeof range?.endDate === "string" &&
      dateStr >= range.startDate &&
      dateStr <= range.endDate
  );
}

/** Do two inclusive date ranges touch? Used to reject overlapping requests. */
export function rangesOverlap(a: TimeOffRange, b: TimeOffRange): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/**
 * Day-of-week for a "YYYY-MM-DD" string. Pure calendar arithmetic via UTC -
 * which day a date falls on is not a timezone question, and using local
 * `new Date(y, m-1, d)` here would shift the answer either side of midnight.
 */
export function dayNameFor(dateStr: string): string | null {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some((value) => !Number.isFinite(value))) return null;
  const [year, month, day] = parts;
  const stamp = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(stamp)) return null;
  return DAY_NAMES[new Date(stamp).getUTCDay()];
}

/** "09:30" -> 570. Returns null for anything that is not HH:MM. */
export function parseHhMm(value: string | undefined | null): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** 570 -> "09:30". */
export function formatHhMm(minutes: number): string {
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(whole).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function isClosedEntry(entry: DayHours): boolean {
  // Three flags in the wild: businesses write `closed`/`isClosed`, staff
  // profiles write `isWorking: false`.
  return entry.isClosed === true || entry.closed === true || entry.isWorking === false;
}

type DayLookup =
  | { state: "unset" } // no schedule recorded at all -> caller may fall back
  | { state: "closed" } // explicitly not working that day -> authoritative
  | { state: "open"; window: WorkingWindow };

function lookupDay(hours: DayHours[] | undefined, dayName: string): DayLookup {
  if (!hours || hours.length === 0) return { state: "unset" };
  const entry = hours.find((item) => item.day === dayName);
  if (!entry) return { state: "unset" };
  if (isClosedEntry(entry)) return { state: "closed" };
  const openMinutes = parseHhMm(entry.open);
  const closeMinutes = parseHhMm(entry.close);
  if (openMinutes === null || closeMinutes === null || closeMinutes <= openMinutes) {
    // Malformed or inverted ("18:00"-"09:00") - refuse to invent a window.
    return { state: "closed" };
  }
  return { state: "open", window: { openMinutes, closeMinutes } };
}

/**
 * The bookable window for one staff member on one day, or null if none.
 *
 * Two bugs this function exists to fix, both of which made staff bookable
 * when they were not working:
 *
 *  - A staff day marked "not working" used to yield `null` from the old
 *    lookup, which the caller then treated as "no staff schedule" and
 *    silently fell back to the SALON's hours - so a day off was bookable.
 *    A closed day is now authoritative and returns null all the way out.
 *
 *  - Staff hours replaced business hours instead of narrowing them, so a
 *    stylist set 08:00-22:00 was bookable long after the salon shut. The two
 *    windows are now intersected.
 *
 * A missing schedule still falls back (business-only, or staff-only when the
 * business never configured hours) - absence means "unconstrained", which is
 * how existing records behave and must keep behaving.
 */
export function resolveWorkingWindow(
  businessHours: DayHours[] | undefined,
  staffHours: DayHours[] | undefined,
  dayName: string
): WorkingWindow | null {
  const business = lookupDay(businessHours, dayName);
  const staff = lookupDay(staffHours, dayName);

  // Either side explicitly closed wins: salon shut, or this person is off.
  if (business.state === "closed" || staff.state === "closed") return null;

  if (business.state === "open" && staff.state === "open") {
    const openMinutes = Math.max(business.window.openMinutes, staff.window.openMinutes);
    const closeMinutes = Math.min(business.window.closeMinutes, staff.window.closeMinutes);
    return closeMinutes > openMinutes ? { openMinutes, closeMinutes } : null;
  }

  if (staff.state === "open") return staff.window;
  if (business.state === "open") return business.window;
  return null;
}

/**
 * Every slot start (in minutes) that fits wholly inside the window.
 * Conflict filtering and the "must be in the future" rule need real instants
 * and stay with the caller.
 */
export function slotStartMinutes(
  window: WorkingWindow,
  durationMins: number,
  stepMins = 30
): number[] {
  const starts: number[] = [];
  if (!(durationMins > 0) || !(stepMins > 0)) return starts;
  for (
    let start = window.openMinutes;
    start + durationMins <= window.closeMinutes;
    start += stepMins
  ) {
    starts.push(start);
  }
  return starts;
}

/**
 * Does an appointment of `durationMins` starting at `time` on `dateStr` fall
 * wholly inside the working window? The booking API calls this: until now the
 * server checked only that the time was in the future, so a crafted request
 * could book 03:00 on a Sunday the salon is shut. The UI has always computed
 * slots from these same hours, so this rejects nothing a real user could pick.
 */
export function isWithinWorkingHours(opts: {
  businessHours?: DayHours[];
  staffHours?: DayHours[];
  /** Dated absences. A day inside one of these is never bookable. */
  timeOff?: TimeOffRange[];
  dateStr: string;
  time: string;
  durationMins: number;
}): boolean {
  const dayName = dayNameFor(opts.dateStr);
  if (!dayName) return false;
  if (isOnTimeOff(opts.dateStr, opts.timeOff)) return false;
  const window = resolveWorkingWindow(opts.businessHours, opts.staffHours, dayName);
  if (!window) return false;
  const start = parseHhMm(opts.time);
  if (start === null) return false;
  const end = start + opts.durationMins;
  return start >= window.openMinutes && end <= window.closeMinutes;
}

/** One day of the owner calendar's opening hours. */
export interface CalendarDayHours {
  day: string;
  open: string;
  close: string;
  closed: boolean;
}

/**
 * The owner's saved opening hours in the owner calendar's shape, or undefined
 * when nothing usable is saved (the calendar then uses its default week).
 *
 * Tolerant of every shape in the wild: `isClosed` / `closed` / `isWorking`
 * flags, missing open/close (defaults 09:00-17:00), and malformed or inverted
 * windows (treated as closed, exactly as the server's availability check
 * does). A non-array, or hours with no open day at all, returns undefined -
 * never an all-closed week the owner could not book into.
 */
export function toCalendarHours(saved: unknown): CalendarDayHours[] | undefined {
  if (!Array.isArray(saved)) return undefined;
  const days: CalendarDayHours[] = [];
  for (const raw of saved) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as DayHours;
    if (typeof entry.day !== "string" || !entry.day) continue;
    const open = typeof entry.open === "string" && entry.open ? entry.open : "09:00";
    const close = typeof entry.close === "string" && entry.close ? entry.close : "17:00";
    const openMinutes = parseHhMm(open);
    const closeMinutes = parseHhMm(close);
    const malformed = openMinutes === null || closeMinutes === null || closeMinutes <= openMinutes;
    days.push({ day: entry.day, open, close, closed: isClosedEntry(entry) || malformed });
  }
  return days.some((day) => !day.closed) ? days : undefined;
}

/**
 * First hour and one-past-last hour of the calendar's vertical grid for a set
 * of opening hours. Always returns a non-empty range: unparseable or inverted
 * days are skipped, and with none left it falls back to 08:00-18:00.
 */
export function calendarGridRange(
  hours: CalendarDayHours[],
  /**
   * Bookings on screen (r54 E11): the grid stretches to show any that sit
   * outside opening hours (made before the hours changed, a late walk-in),
   * so they can still be opened, moved or marked.
   */
  bookings: { time: string; durationMins?: number }[] = [],
): { minHour: number; maxHour: number } {
  const range = openingGridRange(hours);
  let { minHour, maxHour } = range;
  for (const booking of bookings) {
    const start = parseHhMm(booking.time);
    if (start === null) continue;
    const duration = Math.max(0, Math.round(Number(booking.durationMins) || 0));
    minHour = Math.min(minHour, Math.floor(start / 60));
    maxHour = Math.max(maxHour, Math.min(24, Math.max(Math.floor(start / 60) + 1, Math.ceil((start + duration) / 60))));
  }
  return { minHour, maxHour };
}

function openingGridRange(hours: CalendarDayHours[]): { minHour: number; maxHour: number } {
  let minHour = Infinity;
  let maxHour = -Infinity;
  for (const day of hours) {
    if (day.closed) continue;
    const open = parseHhMm(day.open);
    const close = parseHhMm(day.close);
    if (open === null || close === null || close <= open) continue;
    minHour = Math.min(minHour, Math.floor(open / 60));
    maxHour = Math.max(maxHour, Math.ceil(close / 60));
  }
  return Number.isFinite(minHour) && maxHour > minHour ? { minHour, maxHour } : { minHour: 8, maxHour: 18 };
}

const WEEK_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/**
 * The week a team member's own calendar draws (r54 E20): the business's
 * opening hours for someone on "Same as business hours", and their own hours
 * inside the business's for someone with their own - the same rule the
 * booking engine uses (resolveWorkingWindow). null when neither is known, so
 * the calendar shows a neutral grid rather than made-up closed days.
 */
export function staffCalendarHours(
  businessHours: DayHours[] | null | undefined,
  staffHours: DayHours[] | null | undefined,
  mode: "business" | "custom",
): CalendarDayHours[] | null {
  const business = Array.isArray(businessHours) && businessHours.length > 0 ? businessHours : undefined;
  const own = mode === "custom" && Array.isArray(staffHours) && staffHours.length > 0 ? staffHours : undefined;
  if (!business && !own) return null;
  return WEEK_DAYS.map((day) => {
    const window = resolveWorkingWindow(business, own, day);
    if (!window) return { day, open: "00:00", close: "00:00", closed: true };
    const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    return { day, open: hhmm(window.openMinutes), close: hhmm(window.closeMinutes), closed: false };
  });
}
