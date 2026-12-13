/**
 * Google Business listing import - the PURE half.
 *
 * A business links its Google listing once (onboarding step 3 or the dashboard
 * profile editor); we keep the place_id plus a server-fetched rating snapshot
 * in businesses.extra.googlePlace and show "x.x on Google" on the public
 * surfaces UNTIL the business earns its own platform reviews.
 *
 * TRUST RULE: rating numbers are never accepted from a client - a curl away
 * from a fake five stars. The browser submits only the place_id; the server
 * fetches the numbers itself (googlePlacesServer.ts). Everything in THIS file
 * is pure and dependency-free so node --test can pin it (same rule as
 * availability.ts / commission.ts - relative imports only).
 *
 * Google ToS shape: the place_id may be stored indefinitely; every other field
 * is display-gated at 30 days (googleRatingBadge refuses stale snapshots), and
 * the badge always attributes Google, linking to the listing when allowed.
 */

import { DAY_NAMES, formatHhMm, type DayHours } from "./availability.ts";

/** How long a fetched snapshot may be DISPLAYED (Google caching ToS). */
export const GOOGLE_SNAPSHOT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** How often a save/visit may re-fetch - wizard step-saves must not hammer Google. */
export const GOOGLE_SNAPSHOT_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface GooglePlaceSnapshot {
  placeId: string;
  rating: number;
  ratingCount: number;
  mapsUri: string;
  fetchedAt: number;
}

/**
 * Shape check before the id touches a request URL - blocks query-string
 * injection as well as garbage that would waste a billed Details call.
 * Google documents no fixed length, hence the generous cap.
 */
export function isValidGooglePlaceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{10,512}$/.test(value);
}

/** Constructed, never client-supplied - see parseGooglePlaceSnapshot. */
export function mapsUriFallback(placeId: string): string {
  return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`;
}

const GOOGLE_MAPS_URI = /^https:\/\/(maps\.google\.com\/|www\.google\.com\/maps)/;

/**
 * Validates a stored snapshot before anything renders from it. Strict on
 * purpose: a snapshot that fails here behaves exactly like no snapshot, so
 * junk in the jsonb (or a listing with zero reviews - rating 0, count 0)
 * can never surface as a badge.
 */
export function parseGooglePlaceSnapshot(value: unknown, now = Date.now()): GooglePlaceSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (!isValidGooglePlaceId(record.placeId)) return null;
  if (typeof record.rating !== "number" || !Number.isFinite(record.rating)) return null;
  if (record.rating < 1 || record.rating > 5) return null;
  if (typeof record.ratingCount !== "number" || !Number.isInteger(record.ratingCount)) return null;
  if (record.ratingCount < 1 || record.ratingCount > 10_000_000) return null;
  if (typeof record.fetchedAt !== "number" || !Number.isFinite(record.fetchedAt)) return null;
  // An hour of forward clock skew is tolerated; anything further is invalid.
  if (record.fetchedAt <= 0 || record.fetchedAt > now + 60 * 60 * 1000) return null;
  const rawUri = typeof record.mapsUri === "string" ? record.mapsUri : "";
  return {
    placeId: record.placeId,
    rating: Math.round(record.rating * 10) / 10,
    ratingCount: record.ratingCount,
    // Only a genuine Google Maps URL may render as the attribution link.
    mapsUri: GOOGLE_MAPS_URI.test(rawUri) ? rawUri : mapsUriFallback(record.placeId),
    fetchedAt: record.fetchedAt,
  };
}

/** The link alone - valid even when no rating was ever fetched. */
export function readGooglePlaceLink(extra: Record<string, unknown> | null | undefined): { placeId: string } | null {
  const record = extra && typeof extra === "object" ? (extra as Record<string, unknown>).googlePlace : null;
  if (!record || typeof record !== "object") return null;
  const placeId = (record as Record<string, unknown>).placeId;
  return isValidGooglePlaceId(placeId) ? { placeId } : null;
}

/** Refresh throttle: true when there is nothing usable or the snapshot aged out of the 24h window. */
export function shouldRefreshSnapshot(existing: unknown, placeId: string, now = Date.now()): boolean {
  if (!existing || typeof existing !== "object") return true;
  const record = existing as Record<string, unknown>;
  if (record.placeId !== placeId) return true;
  const fetchedAt = Number(record.fetchedAt);
  if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return true;
  return now - fetchedAt > GOOGLE_SNAPSHOT_REFRESH_INTERVAL_MS;
}

export interface GoogleRatingBadge {
  rating: number;
  ratingCount: number;
  mapsUri: string;
}

/**
 * THE display predicate - the only place that decides whether a Google badge
 * is shown. Both public mappers (/api/businesses and businessMapping.ts) call
 * it, so profile, discover and the ranker can never disagree.
 *
 *  - Platform reviews win: any internal review count hides the Google badge.
 *  - Stale snapshots (>30 days) hide - Google's caching ToS, enforced at
 *    read time so old jsonb can sit there harmlessly.
 *  - publishAddress gates only the LINK: the maps URL reveals the business's
 *    address, so a business that keeps its address private still gets the
 *    badge, just without the link.
 */
export function googleRatingBadge(
  extra: Record<string, unknown> | null | undefined,
  internalRatingCount: number,
  now = Date.now()
): GoogleRatingBadge | null {
  if (internalRatingCount > 0) return null;
  const source = (extra && typeof extra === "object" ? extra : {}) as Record<string, unknown>;
  const snapshot = parseGooglePlaceSnapshot(source.googlePlace, now);
  if (!snapshot) return null;
  if (now - snapshot.fetchedAt > GOOGLE_SNAPSHOT_MAX_AGE_MS) return null;
  return {
    rating: snapshot.rating,
    ratingCount: snapshot.ratingCount,
    mapsUri: source.publishAddress === true ? snapshot.mapsUri : "",
  };
}

// ---------------------------------------------------------------------------
// Opening hours
// ---------------------------------------------------------------------------

/**
 * Hours sanitiser shared by the onboarding route and the business-profile
 * PATCH (moved verbatim from the latter so the two writers cannot drift).
 */
export function sanitizeDayHoursInput(value: unknown): DayHours[] | null {
  if (!Array.isArray(value)) return null;
  const text = (input: unknown, max: number) => String(input ?? "").trim().slice(0, max);
  return value.slice(0, 7).map((entry) => {
    const h = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    return { day: text(h.day, 10), open: text(h.open, 5), close: text(h.close, 5), isClosed: h.isClosed === true };
  });
}

/** Monday-first, built FROM DAY_NAMES so the byte-for-byte booking-engine keys can never drift. */
const ORDERED_DAYS = [...DAY_NAMES.slice(1), DAY_NAMES[0]];

interface GooglePeriodPoint {
  day?: unknown;
  time?: unknown;
  hours?: unknown;
  minutes?: unknown;
}

function pointMinutes(point: unknown): number | null {
  if (!point || typeof point !== "object") return null;
  const p = point as GooglePeriodPoint;
  if (typeof p.time === "string" && /^\d{4}$/.test(p.time)) {
    const hours = Number(p.time.slice(0, 2));
    const minutes = Number(p.time.slice(2));
    if (hours <= 23 && minutes <= 59) return hours * 60 + minutes;
  }
  const hours = Number(p.hours);
  if (Number.isInteger(hours) && hours >= 0 && hours <= 23) {
    const minutes = Number(p.minutes);
    return hours * 60 + (Number.isInteger(minutes) && minutes >= 0 && minutes <= 59 ? minutes : 0);
  }
  return null;
}

/**
 * Google `opening_hours.periods` -> the app's DayHours.
 *
 * The booking engine's contract (availability.ts) drives every rule here:
 * `close <= open` reads as CLOSED, day names are English and byte-for-byte,
 * and the first row per day wins. Hence:
 *
 *  - Overnight and midnight closes clamp to "23:59": an unclamped
 *    18:00-02:00 import would make a real business UNBOOKABLE on its busiest
 *    night. The after-midnight tail is dropped - the engine cannot represent
 *    a window crossing midnight.
 *  - Google's 24h sentinel (single period, day 0, "0000", no close) means
 *    always open: all seven days 00:00-23:59.
 *  - Split shifts collapse to one row per day, widest envelope (min open,
 *    max close) - two rows for one day would be half-ignored downstream.
 *  - Days Google omits are emitted as closed, default-shaped like the
 *    dashboard editor's rows.
 *  - No usable period at all -> null: the caller must leave existing hours
 *    untouched rather than import an all-closed week.
 *
 * Times are the place's own wall clock and the availability layer is
 * timezone-free, so no date maths belongs here. `weekday_text` is
 * locale-dependent and must never be the source of day keys.
 */
export function googlePeriodsToDayHours(periods: unknown): DayHours[] | null {
  if (!Array.isArray(periods) || periods.length === 0) return null;

  if (periods.length === 1) {
    const only = (periods[0] && typeof periods[0] === "object" ? periods[0] : {}) as Record<string, unknown>;
    const open = only.open as GooglePeriodPoint | undefined;
    if (!only.close && open && Number(open.day) === 0 && pointMinutes(open) === 0) {
      return ORDERED_DAYS.map((day) => ({ day, open: "00:00", close: "23:59", isClosed: false }));
    }
  }

  const windows = new Map<string, { open: number; close: number }>();
  for (const raw of periods) {
    if (!raw || typeof raw !== "object") continue;
    const period = raw as Record<string, unknown>;
    const openPoint = period.open as GooglePeriodPoint | undefined;
    const openDay = Number(openPoint?.day);
    if (!Number.isInteger(openDay) || openDay < 0 || openDay > 6) continue;
    const openMinutes = pointMinutes(period.open);
    if (openMinutes === null) continue;
    const closePoint = period.close as GooglePeriodPoint | undefined;
    let closeMinutes = pointMinutes(period.close);
    const closesAnotherDay = closePoint ? Number(closePoint.day) !== openDay : true;
    if (closeMinutes === null || closesAnotherDay || closeMinutes <= openMinutes) {
      closeMinutes = 23 * 60 + 59;
    }
    const dayName = DAY_NAMES[openDay];
    const existing = windows.get(dayName);
    if (existing) {
      existing.open = Math.min(existing.open, openMinutes);
      existing.close = Math.max(existing.close, closeMinutes);
    } else {
      windows.set(dayName, { open: openMinutes, close: closeMinutes });
    }
  }
  if (windows.size === 0) return null;

  return ORDERED_DAYS.map((day) => {
    const window = windows.get(day);
    return window
      ? { day, open: formatHhMm(window.open), close: formatHhMm(window.close), isClosed: false }
      : { day, open: "09:00", close: "17:00", isClosed: true };
  });
}
