/**
 * Booking authorisation and money rules - the PURE half.
 *
 * Dependency-free (relative .ts imports only) so `node --test` can pin them,
 * same rule as deposits.ts / onlineCharge.ts. The server half that reads the
 * database lives in bookingServer.ts.
 */

import { depositMinorFor, sanitizeDepositConfig, type DepositConfig } from "./deposits.ts";

/** A business that moves a booking this close to its start cannot bill a no-show for it. */
export const BUSINESS_MOVE_NO_SHOW_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Live future bookings one customer may hold at one business at a time. */
export const MAX_FUTURE_BOOKINGS_PER_CUSTOMER = 3;

/** Emails/texts a business may trigger to hand-typed customer contacts per day. */
export const DASHBOARD_CONTACT_MESSAGES_PER_DAY = 50;

/** How long an unpaid deposit booking may hold its slot before the cron releases it. */
export const PENDING_PAYMENT_TTL_MS = 30 * 60 * 1000;

/**
 * May this booking be put against this staff member for this service?
 *
 * A service open to any staff (no staff_ids) takes anyone; one tied to named
 * staff takes only them - EXCEPT that the owner (staff id = business id)
 * booking from their own dashboard may always take any of their services: it
 * is their salon, and a service tied only to a team member who has not
 * accepted an invite yet must not leave the owner unable to book it.
 * Customer bookings always respect the assignment.
 */
export function staffMayTakeService(input: {
  staffId: string;
  businessId: string;
  assignedStaff: unknown;
  dashboardBooking: boolean;
}): boolean {
  const assigned = Array.isArray(input.assignedStaff) ? input.assignedStaff.map(String) : [];
  if (assigned.length === 0) return true;
  if (assigned.includes(input.staffId)) return true;
  return input.dashboardBooking && input.staffId === input.businessId;
}

/**
 * Lead time ("minimum notice"): the earliest instant a CUSTOMER may book a
 * service. Never earlier than now. Junk or negative hours count as zero.
 */
/**
 * When a business may record an outcome (QA H3). Completed and No-show are
 * facts about an appointment that has happened, so both are refused before
 * the appointment's START time; from the start time on they are allowed
 * (the visit may finish early or the customer may not turn up at all).
 * Completion is what awards loyalty points and unlocks the customer's
 * review, so neither can now happen for a future date.
 */
export function outcomeAllowedNow(status: string, startMs: unknown, nowMs: number = Date.now()): boolean {
  if (status !== "completed" && status !== "no_show") return true;
  const start = Number(startMs);
  return Number.isFinite(start) && start <= nowMs;
}

export function earliestBookableMillis(nowMs: number, leadTimeHours: unknown): number {
  const hours = Number(leadTimeHours);
  const safe = Number.isFinite(hours) && hours > 0 ? Math.min(hours, 2160) : 0;
  return nowMs + safe * 60 * 60 * 1000;
}

export type BookingActor = "owner" | "staff" | "customer" | null;

export interface ActorUser {
  uid: string;
  role: string | null;
  /** profile.businessId - the business a staff member belongs to. */
  businessId?: unknown;
}

export interface ActorBooking {
  business_id?: unknown;
  staff_id?: unknown;
  customer_id?: unknown;
}

/**
 * Who the caller is in relation to this booking.
 *
 *  - owner:    a business account whose uid IS the booking's business
 *  - staff:    a staff account that still belongs to the booking's business
 *              AND is the staff member the booking is assigned to
 *  - customer: the booking's own customer
 *
 * Matching a raw id against [customer_id, business_id, staff_id] - the old
 * check - let a customer whose uid happened to be the staff id, or a removed
 * staff member, act through the business path.
 */
export function resolveBookingActor(user: ActorUser, booking: ActorBooking): BookingActor {
  const uid = String(user.uid || "");
  if (!uid) return null;
  const businessId = String(booking.business_id || "");
  if (user.role === "business" && uid === businessId) return "owner";
  if (
    user.role === "staff" &&
    businessId !== "" &&
    String(user.businessId || "") === businessId &&
    String(booking.staff_id || "") === uid
  ) {
    return "staff";
  }
  if (booking.customer_id && uid === String(booking.customer_id)) return "customer";
  return null;
}

/** True when the customer made this booking themselves (not typed in by the business). */
export function isCustomerCreated(booking: { created_by?: unknown; customer_id?: unknown }): boolean {
  return Boolean(booking.customer_id) && String(booking.created_by || "") === String(booking.customer_id);
}

/**
 * The no-show terms frozen onto a booking when the customer agreed to them.
 * The fee is computed ONCE, from the price they actually booked at and the
 * deposit config the service had at that moment - never re-read later, so a
 * business cannot raise a deposit or reprice a service after the fact and
 * bill the higher figure.
 */
export interface NoShowSnapshot {
  deposit: DepositConfig;
  priceMinor: number;
  feeMinor: number;
  currency: string;
  capturedAt: number;
}

export function noShowSnapshotFor(
  rawDepositConfig: unknown,
  priceMinor: number,
  currency: string,
  now: number = Date.now()
): NoShowSnapshot {
  const deposit = sanitizeDepositConfig(rawDepositConfig);
  const price = Number.isFinite(priceMinor) && priceMinor > 0 ? Math.round(priceMinor) : 0;
  return {
    deposit,
    priceMinor: price,
    feeMinor: depositMinorFor(deposit, price),
    currency: String(currency || "").toLowerCase(),
    capturedAt: now,
  };
}

/**
 * The fee a no-show may be billed, read from the snapshot only. 0 (do not
 * charge) for a booking without a well-formed snapshot - legacy rows included -
 * and never more than the snapshot price.
 */
export function noShowFeeFromSnapshot(extra: unknown): { feeMinor: number; currency: string } {
  const snap = extra && typeof extra === "object" ? (extra as Record<string, unknown>).noShowSnapshot : null;
  if (!snap || typeof snap !== "object") return { feeMinor: 0, currency: "" };
  const s = snap as Record<string, unknown>;
  const fee = Number(s.feeMinor);
  const price = Number(s.priceMinor);
  if (!Number.isFinite(fee) || fee <= 0 || !Number.isFinite(price) || price <= 0) return { feeMinor: 0, currency: "" };
  return { feeMinor: Math.min(Math.round(fee), Math.round(price)), currency: String(s.currency || "").toLowerCase() };
}

/**
 * Did the business (owner or staff) move this booking within 24h of the
 * start time it ended up with? A customer cannot be held to a time they had
 * less than a day's notice of, so no-show fees are refused for it.
 */
export function businessMovedTooLate(extra: unknown, startMs: number): boolean {
  const movedAt = extra && typeof extra === "object" ? Number((extra as Record<string, unknown>).businessMovedAt) : NaN;
  if (!Number.isFinite(movedAt) || movedAt <= 0) return false;
  return Number(startMs) - movedAt < BUSINESS_MOVE_NO_SHOW_WINDOW_MS;
}

/**
 * Bookings that count toward a plan's monthly allowance: anything not
 * cancelled whose payment is either not needed or already taken. An unpaid
 * (pending), still-settling (processing) or failed deposit booking is not a
 * booking yet.
 */
export const UNSETTLED_PAYMENT_STATUSES: readonly string[] = ["pending", "processing", "failed"];

export function countsTowardPlanLimit(row: { status?: unknown; payment_status?: unknown }): boolean {
  if (String(row.status || "") === "cancelled") return false;
  return !UNSETTLED_PAYMENT_STATUSES.includes(String(row.payment_status || ""));
}

/**
 * Deposit refund owed when a booking is cancelled.
 *  - the business cancels: always the full refundable amount
 *  - the customer cancels inside the published policy (no cutoff, or more
 *    notice than the cutoff): the full refundable amount
 *  - the customer cancels late: nothing - the deposit is the late-cancel fee
 */
export function cancellationRefundMinor(input: {
  cancelledBy: "business" | "customer";
  refundableMinor: number;
  startMs: number;
  nowMs: number;
  policyCutoffMs: number;
}): number {
  const refundable = Number.isFinite(input.refundableMinor) ? Math.max(0, Math.round(input.refundableMinor)) : 0;
  if (refundable <= 0) return 0;
  if (input.cancelledBy === "business") return refundable;
  const cutoff = Number.isFinite(input.policyCutoffMs) ? Math.max(0, input.policyCutoffMs) : 0;
  if (cutoff === 0) return refundable;
  return input.startMs - input.nowMs >= cutoff ? refundable : 0;
}

/**
 * The hidden starting value the profile editor used to send with EVERY save
 * (BusinessContext useState(2)) - r54 E8. A stored 2 that sits next to a
 * set-up preset is therefore not an owner choice.
 */
export const LEGACY_HIDDEN_NOTICE_DAYS = 2;

/** Which screen set the notice period last (extra.noticeDaysSource). */
export type NoticeDaysSource = "profile" | "setup";

/**
 * Days of notice the business asks for before a customer cancels or moves an
 * appointment. THE single source of truth: cancel, reschedule, refunds, the
 * public page (/api/businesses noticeDays), the booking modal and the profile
 * editor all read this function.
 *
 * Two screens can set it: the set-up checklist's preset
 * (`extra.policies.cancellationPreset`: "24h" = 1 day, "48h" = 2 days,
 * "free"/"custom" = none) and the profile editor's number
 * (`extra.rescheduleDaysAllowed`). Since r54 each write also stores
 * `extra.noticeDaysSource`, and the screen the owner used LAST wins - the
 * owner's explicit choice, never a default.
 *
 * Rows written before r54 have no source:
 *  - a preset and no number, or the hidden default 2: the preset decides
 *    (the owner chose "24 hours"; the 2 was never theirs - E8);
 *  - a preset and another number the owner typed: the stricter of the two
 *    (both were real choices; we cannot tell which came last);
 *  - no preset: the number, as before.
 */
export function cancellationNoticeDays(extra: unknown): number {
  const record = extra && typeof extra === "object" ? (extra as Record<string, unknown>) : {};
  const rawDays = record.rescheduleDaysAllowed;
  const hasDays = rawDays !== undefined && rawDays !== null && rawDays !== "" && Number.isFinite(Number(rawDays));
  const days = hasDays ? Math.max(0, Math.min(30, Math.round(Number(rawDays)))) : 0;
  const policies = record.policies && typeof record.policies === "object" ? (record.policies as Record<string, unknown>) : {};
  const preset = String(policies.cancellationPreset || "");
  const hasPreset = ["24h", "48h", "free", "custom"].includes(preset);
  const presetDays = preset === "48h" ? 2 : preset === "24h" ? 1 : 0;
  const source = record.noticeDaysSource;
  if (source === "profile" && hasDays) return days;
  if (source === "setup" && hasPreset) return presetDays;
  if (hasPreset) {
    if (!hasDays || days === LEGACY_HIDDEN_NOTICE_DAYS) return presetDays;
    return Math.max(days, presetDays);
  }
  return days;
}

/**
 * The notice period in the unit the policy line uses (r56 R4): 1 and 2 days
 * are said as "24 hours" and "48 hours" (noticeLineKey), longer periods in
 * days. Refusals and warnings use this, so they match the policy line.
 */
export function noticePeriodAmount(noticeDays: number): { unit: "hours" | "days"; count: number } {
  const days = Math.max(0, Math.round(Number(noticeDays) || 0));
  if (days === 1 || days === 2) return { unit: "hours", count: days * 24 };
  return { unit: "days", count: days };
}

/** True when a customer can no longer cancel or move a booking online. */
export function insideNoticePeriod(noticeDays: number, startMs: number, nowMs: number = Date.now()): boolean {
  const days = Math.max(0, Number(noticeDays) || 0);
  return days > 0 && Number(startMs) - nowMs < days * 24 * 60 * 60 * 1000;
}

/**
 * Which sentence states the notice period to a customer (the booking dialog
 * and the public page say the same thing - r54 E6). null: nothing to state.
 */
export function noticeLineKey(
  noticeDays: number,
  preset: string,
): { key: "profile.cancellationPreset.24h" | "profile.cancellationPreset.48h" | "profile.cancellationPreset.free" | "profile.cancellationNoticeDays"; vars?: { count: number } } | null {
  const days = Math.max(0, Math.round(Number(noticeDays) || 0));
  if (days === 1) return { key: "profile.cancellationPreset.24h" };
  if (days === 2) return { key: "profile.cancellationPreset.48h" };
  if (days > 2) return { key: "profile.cancellationNoticeDays", vars: { count: days } };
  return preset === "free" ? { key: "profile.cancellationPreset.free" } : null;
}

type NoticeLineT = (key: "profile.cancellationPreset.24h" | "profile.cancellationPreset.48h" | "profile.cancellationPreset.free" | "profile.cancellationNoticeDays", vars?: Record<string, string | number>) => string;

/**
 * The public "Cancellation policy" text: the business's own words, plus the
 * notice the server enforces (N1). One source for /business/<id> and the
 * /<slug> booking link page (r56 R10).
 */
export function cancellationPolicyText(custom: string, noticeDays: number, preset: string, t: NoticeLineT): string {
  const line = noticeLineKey(noticeDays, custom ? "" : preset);
  const notice = line ? t(line.key, line.vars) : "";
  if (!custom) return notice;
  return noticeDays > 0 && notice ? `${custom}\n${notice}` : custom;
}
