/**
 * Set-and-forget CRM automations: who is due today, and the idempotency key
 * that makes a second run (or an overlapping one) a no-op. Pure.
 *
 * The key is stored in crm_messages.idempotency_key under a unique index
 * (business_id, idempotency_key), so "never double-send" is enforced by the
 * database, not by this code remembering.
 */

import { birthdayDay, birthdayMonth } from "./core.ts";

export type AutomationKind = "birthday" | "winback" | "review_request";
export const AUTOMATION_KINDS: AutomationKind[] = ["birthday", "winback", "review_request"];

export function isAutomationKind(value: unknown): value is AutomationKind {
  return value === "birthday" || value === "winback" || value === "review_request";
}

/** Default "days" per automation: winback after 60 days, review 1 day after the visit. */
export const AUTOMATION_DEFAULT_DAYS: Record<AutomationKind, number> = { birthday: 0, winback: 60, review_request: 1 };

/** How far back a missed run may still catch up. */
export const BIRTHDAY_CATCH_UP_DAYS = 2;
/** A winback goes to people lapsed between `days` and `days + this`. */
export const WINBACK_WINDOW_DAYS = 90;
/** A review request goes out between `days` and `days + this` after the visit. */
export const REVIEW_WINDOW_DAYS = 3;
/** Most messages one automation sends for one business in one run. */
export const AUTOMATION_MAX_PER_RUN = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

/** yyyy-mm-dd of a date in a time zone. */
export function localDateString(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Is the birthday today, or in the last BIRTHDAY_CATCH_UP_DAYS days (a run
 * that failed yesterday still sends)? Feb 29 birthdays are celebrated on Feb
 * 28 in non-leap years. Returns the YEAR it is due for (the key), or null.
 */
export function birthdayDueYear(birthday: string | null | undefined, todayLocal: string): number | null {
  const month = birthdayMonth(birthday);
  const day = birthdayDay(birthday);
  if (!month || !day) return null;
  const [y, m, d] = todayLocal.split("-").map(Number);
  const today = Date.UTC(y, m - 1, d);
  for (const year of [y, y - 1]) {
    const effectiveDay = month === 2 && day === 29 && !isLeap(year) ? 28 : day;
    const date = Date.UTC(year, month - 1, effectiveDay);
    const diff = Math.round((today - date) / DAY_MS);
    if (diff >= 0 && diff <= BIRTHDAY_CATCH_UP_DAYS) return year;
  }
  return null;
}

export function birthdayKey(clientId: string, year: number): string {
  return `birthday:${clientId}:${year}`;
}

/**
 * Lapsed long enough (and not so long ago it is a stranger) with nothing
 * booked ahead. The key includes the last-visit day, so one lapse = one
 * message; a new visit followed by a new lapse earns a new one.
 */
export function winbackDue(lastVisitMs: number | null, hasUpcoming: boolean, days: number, nowMs: number): boolean {
  if (lastVisitMs === null || hasUpcoming) return false;
  const since = nowMs - lastVisitMs;
  return since > days * DAY_MS && since <= (days + WINBACK_WINDOW_DAYS) * DAY_MS;
}

export function winbackKey(clientId: string, lastVisitMs: number): string {
  return `winback:${clientId}:${new Date(lastVisitMs).toISOString().slice(0, 10)}`;
}

/** A completed visit that ended `days`..`days+REVIEW_WINDOW_DAYS` days ago. */
export function reviewDue(visitEndMs: number, days: number, nowMs: number): boolean {
  const since = nowMs - visitEndMs;
  return since >= days * DAY_MS && since <= (days + REVIEW_WINDOW_DAYS) * DAY_MS;
}

export function reviewKey(bookingId: string): string {
  return `review:${bookingId}`;
}
