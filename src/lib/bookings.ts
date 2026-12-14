import { createClient } from "@/utils/supabase/client";
import { startPolling } from "@/lib/polling";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { venueSlotMillis } from "@/lib/londonTime";
import { earliestBookableMillis } from "@/lib/bookingRules";
import {
  dayNameFor,
  formatHhMm,
  isOnTimeOff,
  resolveWorkingWindow,
  slotStartMinutes,
  type DayHours,
  type TimeOffRange,
} from "@/lib/availability";

export type { DayHours, TimeOffRange };

/**
 * An error whose message came from our own API, which already localises it from
 * the request locale. Anything else (network, Supabase, SDK) is English debris
 * and must be replaced with a translated fallback before it reaches a user.
 */
export class ApiError extends Error {
  /** Set when /api/bookings refused a pay-at-salon booking because a deposit is due online. */
  depositRequired?: boolean;
  /** Set when the account has no profile yet and must finish setting up first. */
  finishSetup?: boolean;
}

// Real booking engine (roadmap Phase 1). Bookings live in the top-level
// public.bookings table (see supabase/migrations/0001_initial_schema.sql) so
// both parties can query them (customer dashboard by customerId, business calendar
// by businessId). Times are stored as epoch millis (start_ms/end_ms) plus
// dateStr/time strings for querying and display. `channel` tags where the
// booking came from (Treatwell-style attribution) - it must be set at creation
// and never inferred later.
//
// PRIVACY / RULES NOTE: full booking rows are readable only by their parties
// (see RLS policies), so a customer computing availability for someone else's
// business cannot query them. Instead every booking write also maintains a
// PII-free mirror row in `booking_slots` (same id as its booking) holding only
// {businessId, staffId, dateStr, start, end, status} - readable by any
// signed-in user. Both rows are written server-side by /api/bookings.

export type BookingStatus = "booked" | "confirmed" | "completed" | "cancelled" | "no_show";
export type BookingChannel = "marketplace" | "widget" | "direct";

// Statuses that still occupy their time slot.
export const ACTIVE_STATUSES: BookingStatus[] = ["booked", "confirmed"];

export interface Booking {
  id: string;
  businessId: string;
  businessName: string;
  customerId: string; // "" when the business books a walk-in manually
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  staffId: string;
  staffName: string;
  serviceId?: string;
  serviceName: string;
  /** Price in MAJOR units, exact to the penny (priceMinor / 100). The legacy
   * `bookings.price` column is an integer of whole pounds and is only read as
   * a fallback for rows without price_minor. Sum money with bookingMinor(). */
  price: number;
  /** Exact price in minor units (pence/cents/kuruş). */
  priceMinor?: number;
  /** Upper-case booking currency (GBP / EUR / TRY). */
  currency?: string;
  durationMins: number;
  dateStr: string; // "yyyy-MM-dd"
  time: string; // "HH:mm"
  start: number; // epoch millis
  end: number; // epoch millis
  status: BookingStatus;
  channel: BookingChannel;
  createdAt: number;
  cancellationReason?: string;
  /** bookings.payment_status ("pending" = an unpaid deposit hold). Read-only. */
  paymentStatus?: string;
}

export type NewBooking = Omit<Booking, "id" | "createdAt" | "start" | "end" | "paymentStatus">;

// PII-free availability mirror of a booking (same id, `booking_slots` table).
export interface BookingSlot {
  businessId: string;
  staffId: string;
  dateStr: string;
  start: number;
  end: number;
  status: BookingStatus;
}

// A booking's amount in minor units - the only way business figures should
// add money up (QA C4). Lives in the import-free money module so it is tested.
export { bookingMinor } from "./money.ts";

function mapBooking(row: Record<string, unknown>): Booking {
  return {
    id: String(row.id),
    businessId: String(row.business_id ?? ""),
    businessName: String(row.business_name ?? ""),
    customerId: String(row.customer_id ?? ""),
    customerName: String(row.customer_name ?? ""),
    customerEmail: String(row.customer_email ?? ""),
    customerPhone: String(row.customer_phone ?? ""),
    staffId: String(row.staff_id ?? ""),
    staffName: String(row.staff_name ?? ""),
    serviceId: row.service_id ? String(row.service_id) : undefined,
    serviceName: String(row.service_name ?? ""),
    price: row.price_minor != null && Number.isFinite(Number(row.price_minor)) ? Number(row.price_minor) / 100 : Number(row.price ?? 0),
    priceMinor: row.price_minor != null ? Number(row.price_minor) : undefined,
    currency: row.currency ? String(row.currency).toUpperCase() : undefined,
    durationMins: Number(row.duration_mins ?? 0),
    dateStr: String(row.date_str ?? ""),
    time: String(row.time_str ?? ""),
    start: Number(row.start_ms ?? 0),
    end: Number(row.end_ms ?? 0),
    status: (row.status as BookingStatus) ?? "booked",
    channel: (row.channel as BookingChannel) ?? "direct",
    createdAt: Number(row.created_at ?? 0),
    cancellationReason: (row.cancellation_reason as string) || undefined,
    paymentStatus: row.payment_status ? String(row.payment_status) : undefined,
  };
}

/** Maps a raw bookings row (as returned by the booking API) to the client shape. */
export function bookingFromRow(row: Record<string, unknown>): Booking {
  return mapBooking(row);
}

function mapBookingSlot(row: Record<string, unknown>): BookingSlot & { id: string } {
  return {
    id: String(row.id),
    businessId: String(row.business_id ?? ""),
    staffId: String(row.staff_id ?? ""),
    dateStr: String(row.date_str ?? ""),
    start: Number(row.start_ms ?? 0),
    end: Number(row.end_ms ?? 0),
    status: (row.status as BookingStatus) ?? "booked",
  };
}

export function slotStartMillis(dateStr: string, time: string, timeZone = "Europe/London"): number {
  return venueSlotMillis(dateStr, time, timeZone);
}

function overlaps(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}

/**
 * Bookable time slots for one staff member on one date.
 *
 * The window itself (day-off handling, and narrowing staff hours by the
 * salon's) is resolved by the shared pure module so the server-side validator
 * applies exactly the same rules - see src/lib/availability.ts. A slot must
 * fit entirely inside that window, must not overlap an active booking for
 * this staff member, and (for today) must start in the future.
 */
export function getAvailableSlots(opts: {
  businessHours?: DayHours[];
  staffHours?: DayHours[];
  /** Annual leave and other dated absences - see migration 0016. */
  timeOff?: TimeOffRange[];
  dayBookings: Pick<Booking, "staffId" | "start" | "end" | "status">[];
  staffId: string;
  durationMins: number;
  dateStr: string;
  timeZone?: string;
  stepMins?: number;
  /** The service's minimum notice: no slot starts sooner than now + this. */
  leadTimeHours?: number;
  /** Injectable clock for tests. */
  nowMs?: number;
}): string[] {
  const { businessHours, staffHours, timeOff, dayBookings, staffId, durationMins, dateStr } = opts;
  const stepMins = opts.stepMins || 30;

  const dayName = dayNameFor(dateStr);
  if (!dayName) return [];
  // Away that day: nothing is bookable regardless of the weekly pattern.
  if (isOnTimeOff(dateStr, timeOff)) return [];
  const window = resolveWorkingWindow(businessHours, staffHours, dayName);
  if (!window) return [];

  const durationMillis = durationMins * 60 * 1000;
  const now = earliestBookableMillis(opts.nowMs ?? Date.now(), opts.leadTimeHours);
  const busy = dayBookings.filter(
    (b) => b.staffId === staffId && ACTIVE_STATUSES.includes(b.status)
  );

  const slots: string[] = [];
  for (const startMinutes of slotStartMinutes(window, durationMins, stepMins)) {
    const time = formatHhMm(startMinutes);
    const start = slotStartMillis(dateStr, time, opts.timeZone);
    if (!Number.isFinite(start) || start <= now) continue;
    if (busy.some((b) => overlaps(start, start + durationMillis, b.start, b.end))) continue;
    slots.push(time);
  }
  return slots;
}

// Availability reads go against the PII-free `booking_slots` mirror, which any
// signed-in user may read (full bookings are party-only).
export async function fetchSlotsForBusinessDay(
  businessId: string,
  dateStr: string
): Promise<(BookingSlot & { id: string })[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("booking_slots")
    .select("*")
    .eq("business_id", businessId)
    .eq("date_str", dateStr);
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapBookingSlot);
}

export function subscribeBusinessBookings(
  businessId: string,
  cb: (bookings: Booking[]) => void,
  onUnavailable?: () => void
): () => void {
  const supabase = createClient();

  const load = async () => {
    const { data, error } = await supabase.from("bookings").select("*").eq("business_id", businessId);
    // Surface failures instead of silently rendering an empty calendar - an
    // RLS/grant change that blocks this read must be visible, not "no bookings".
    if (error) {
      console.error("Business bookings load failed:", error.message);
      if (onUnavailable) { onUnavailable(); return; }
    }
    cb((data ?? []).map(mapBooking));
  };
  void load();

  // Neon has no Supabase-style postgres_changes feed, so the calendar polls:
  // every 60s while the tab is visible and the owner has used the page in the
  // last 10 minutes, and immediately on return/interaction. A diary left open
  // and untouched lets the database sleep (free-plan compute is limited).
  return startPolling(() => void load(), 60_000);
}

/**
 * A single booking by id, or null when it doesn't exist OR RLS hides it from
 * the signed-in user - the reschedule link treats both as "not found".
 */
export async function fetchBookingById(bookingId: string): Promise<Booking | null> {
  const supabase = createClient();
  const { data, error } = await supabase.from("bookings").select("*").eq("id", bookingId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? mapBooking(data) : null;
}

/**
 * The signed-in staff member's own appointments, via GET /api/bookings.
 * Staff have no client-side read policy on bookings (RLS only opens rows to
 * the customer and the business), so this goes through the server. No
 * realtime either for the same reason - callers refresh instead.
 */
export async function fetchBookingsForStaff(): Promise<Booking[]> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Please sign in to view your calendar.");
  const response = await fetch("/api/bookings", {
    headers: { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
  });
  const result = await response.json();
  if (!response.ok) throw result.error ? new ApiError(result.error) : new Error("Could not load your bookings.");
  return ((result.bookings ?? []) as Record<string, unknown>[]).map(mapBooking);
}

export async function fetchBookingsForCustomer(customerId: string): Promise<Booking[]> {
  const supabase = createClient();
  const { data, error } = await supabase.from("bookings").select("*").eq("customer_id", customerId);
  if (error) throw new Error(error.message);
  const bookings = (data ?? []).map(mapBooking);
  return bookings.sort((a, b) => b.start - a.start);
}

async function authedFetch(body: Record<string, unknown>) {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Please sign in to manage bookings.");
  const response = await fetch("/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) {
    if (!result.error) throw new Error("Could not update booking.");
    const apiError = new ApiError(result.error);
    if (result.depositRequired === true) apiError.depositRequired = true;
    if (result.finishSetup === true) apiError.finishSetup = true;
    throw apiError;
  }
  return result;
}

/**
 * Create a booking after a last-moment conflict re-check performed server-side
 * in /api/bookings. The booking and its booking_slots mirror are written
 * together there (service-role, bypassing RLS) so they can never diverge.
 */
export async function createBooking(data: NewBooking & { promotionCode?: string; policyAgreed?: boolean }): Promise<Booking> {
  const result = await authedFetch({ action: "create", booking: data });
  // MUST go through mapBooking. The route returns the raw snake_case row
  // straight from create_booking, and casting it to Booking was a lie the
  // compiler could not catch: `start` and `serviceName` came back undefined,
  // so the confirmation screen's format(new Date(undefined)) threw and the
  // customer got a crash page instead of "Booking Confirmed" - on a booking
  // that had in fact been saved. Every other read in this file already maps.
  return mapBooking(result.booking as Record<string, unknown>);
}

/**
 * Round 5 (G4): `notice` is set when the cancellation stood but the refund
 * must be made by the business (own Stripe keys no longer connected).
 */
export async function updateBookingStatus(
  booking: Booking,
  status: BookingStatus,
  cancellationReason?: string
): Promise<{ refundPending: boolean; notice: string }> {
  const result = (await authedFetch({ action: "status", bookingId: booking.id, status, cancellationReason })) as Record<string, unknown>;
  return { refundPending: result?.refundPending === true, notice: typeof result?.notice === "string" ? result.notice : "" };
}

// Business-side edit (client details, staff, service, time) - keeps the mirror in sync.
export async function updateBookingDetails(
  booking: Booking,
  fields: Partial<Booking>
): Promise<void> {
  await authedFetch({ action: "update", bookingId: booking.id, fields });
}

export async function deleteBooking(bookingId: string): Promise<void> {
  await authedFetch({ action: "status", bookingId, status: "cancelled", cancellationReason: "Cancelled by business" });
}

export async function rescheduleBooking(
  booking: Booking,
  dateStr: string,
  time: string
): Promise<void> {
  await authedFetch({ action: "reschedule", bookingId: booking.id, dateStr, time });
}

