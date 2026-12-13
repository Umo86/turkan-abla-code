import "server-only";

import type { AdminClient } from "@/lib/supabaseAdmin";
import { isCustomerCreated } from "@/lib/bookingRules";

/**
 * Server-side CRM capture: keeps public.clients in sync with real bookings.
 *
 * Until this existed, client rows were only written when the OWNER clicked a
 * status in the calendar (client-side recordClientOutcome, now removed) - an
 * online booking created no CRM record at all. /api/bookings now calls these
 * after its writes; both are best-effort and must never fail the booking.
 *
 * Conventions preserved from the old client-side path:
 * - clients are matched by lower-cased email (name-only for walk-ins);
 * - total_spent is an integer holding MAJOR units (pounds), because that is
 *   what every existing row already stores; total_spent_minor (0060) holds
 *   the exact figure and is what readers prefer;
 * - the oldest row wins when historical duplicates exist for an email.
 *
 * Idempotency: each counted outcome is recorded per booking id in
 * clients.data.crmOutcomes (the bookings table has no spare jsonb column -
 * jsonb_populate_record in create_booking silently drops unknown keys, so
 * nothing can ride on the booking row without a migration). Re-sending the
 * same status is a no-op; flipping (completed -> no_show) decrements the
 * previous outcome's counters before counting the new one. A create/status
 * race can still insert a duplicate client row - there is no unique index on
 * (business_id, lower(email)); a future migration is the durable fix.
 */

type BookingRow = Record<string, unknown>;

const OUTCOMES = ["completed", "cancelled", "no_show"] as const;
type Outcome = (typeof OUTCOMES)[number];

function bookingEmail(booking: BookingRow): string {
  return String(booking.customer_email || "").trim().toLowerCase();
}

async function findClientRow(admin: AdminClient, booking: BookingRow) {
  const businessId = String(booking.business_id || "");
  const email = bookingEmail(booking);
  const name = String(booking.customer_name || "").trim();
  if (!businessId || (!email && !name)) return { businessId, email, name, row: null as Record<string, unknown> | null };

  let query = admin.from("clients").select("*").eq("business_id", businessId);
  query = email ? query.ilike("email", email) : query.eq("name", name);
  const { data, error } = await query.order("created_at", { ascending: true }).limit(1);
  if (error) throw new Error(error.message);
  return { businessId, email, name, row: (data && data[0]) || null };
}

/** Ensures a clients row exists for the booking's customer; fills only
 * missing contact fields on an existing row (never overwrites owner edits). */
export async function upsertClientForBooking(
  admin: AdminClient,
  booking: BookingRow
): Promise<Record<string, unknown> | null> {
  const { businessId, email, name, row } = await findClientRow(admin, booking);
  if (!businessId || (!email && !name)) return null;

  if (!row) {
    const { data: inserted, error } = await admin
      .from("clients")
      .insert({
        business_id: businessId,
        name: name || email || "Customer",
        email,
        phone: String(booking.customer_phone || ""),
        status: "Active",
        // A booking the business typed in is not an online client (QA M11).
        data: { source: isCustomerCreated(booking) ? "Online" : "Manual", createdAt: new Date().toISOString().slice(0, 10) },
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return inserted as Record<string, unknown>;
  }

  const patch: Record<string, unknown> = {};
  if (!row.name && name) patch.name = name;
  if (!row.phone && booking.customer_phone) patch.phone = String(booking.customer_phone);
  if (Object.keys(patch).length > 0) {
    await admin.from("clients").update(patch).eq("id", row.id);
  }
  return row as Record<string, unknown>;
}

const COUNTER_OF: Record<Outcome, "visit_count" | "cancel_count" | "no_show_count"> = {
  completed: "visit_count",
  cancelled: "cancel_count",
  no_show: "no_show_count",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The exact starting spend of a legacy client row (total_spent_minor NULL),
 * by the same rule as migration 0061: when every booking recorded as completed
 * in crmOutcomes still exists for this business with a price_minor, and their
 * rounded prices add up to total_spent exactly, the exact figure is the sum of
 * their price_minor. Anything else (walk-in history, owner edits, a deleted
 * booking) keeps the whole-unit figure.
 */
async function legacySpendStartMinor(admin: AdminClient, businessId: string, outcomes: Record<string, string>, storedMajor: number): Promise<number> {
  const fallback = storedMajor * 100;
  const ids = Object.entries(outcomes).filter(([id, value]) => value === "completed" && UUID.test(id)).map(([id]) => id);
  if (Object.values(outcomes).filter((value) => value === "completed").length !== ids.length) return fallback;
  if (ids.length === 0) return storedMajor === 0 ? 0 : fallback;
  if (!businessId || ids.length > 500) return fallback;
  const { data, error } = await admin.from("bookings").select("id, price_minor").eq("business_id", businessId).in("id", ids);
  if (error || !data || data.length !== ids.length) return fallback;
  let rounded = 0;
  let exact = 0;
  for (const row of data as Record<string, unknown>[]) {
    const minor = Number(row.price_minor);
    if (row.price_minor == null || !Number.isFinite(minor)) return fallback;
    rounded += Math.round(minor / 100);
    exact += Math.round(minor);
  }
  return rounded === storedMajor ? Math.max(0, exact) : fallback;
}

/** Updates the client's lifetime counters for a booking outcome, exactly once
 * per booking (flips are corrected, repeats are no-ops). */
export async function recordClientOutcomeServer(
  admin: AdminClient,
  booking: BookingRow,
  outcome: Outcome
): Promise<void> {
  if (!OUTCOMES.includes(outcome)) return;
  const bookingId = String(booking.id || "");
  if (!bookingId) return;

  const client = await upsertClientForBooking(admin, booking);
  if (!client) return;

  const data = (client.data && typeof client.data === "object" ? client.data : {}) as Record<string, unknown>;
  const outcomes = (data.crmOutcomes && typeof data.crmOutcomes === "object" ? data.crmOutcomes : {}) as Record<string, string>;
  const previous = OUTCOMES.includes(outcomes[bookingId] as Outcome) ? (outcomes[bookingId] as Outcome) : null;
  if (previous === outcome) return;

  // Money is counted in MINOR units (QA C4): the old whole-pound arithmetic
  // turned a £35.50 visit into £36. total_spent_minor (migration 0060) is the
  // exact figure; total_spent stays as its rounded mirror for older readers.
  // Only written when the column exists (select * returns the key), so this
  // keeps working on a database without 0060.
  const priceMinor = booking.price_minor != null && Number.isFinite(Number(booking.price_minor))
    ? Math.max(0, Math.round(Number(booking.price_minor)))
    : Math.max(0, Math.round((Number(booking.price) || 0) * 100));
  const tracksMinor = "total_spent_minor" in client;
  const counters: Record<string, unknown> = {};
  const current = (column: string) => Math.max(0, Number(client[column]) || 0);
  // A legacy row (NULL) starts from its exact figure when its bookings prove
  // it (the 0061 rule), otherwise from its whole-unit figure. Starting from
  // total_spent * 100 alone froze the old rounding (a £35.50 visit stored as
  // £36) into the exact column at the next outcome, for good.
  let spendMinor = client.total_spent_minor != null && Number.isFinite(Number(client.total_spent_minor))
    ? Math.max(0, Number(client.total_spent_minor))
    : tracksMinor
      ? await legacySpendStartMinor(admin, String(booking.business_id || ""), outcomes, current("total_spent"))
      : current("total_spent") * 100;
  let spendChanged = false;

  if (previous) {
    counters[COUNTER_OF[previous]] = Math.max(0, current(COUNTER_OF[previous]) - 1);
    if (previous === "completed") {
      spendMinor = Math.max(0, spendMinor - priceMinor);
      spendChanged = true;
    }
  }
  counters[COUNTER_OF[outcome]] = Number(counters[COUNTER_OF[outcome]] ?? current(COUNTER_OF[outcome])) + 1;
  if (outcome === "completed") {
    spendMinor += priceMinor;
    spendChanged = true;
    counters.last_visit = String(booking.date_str || "");
  }
  if (spendChanged) {
    counters.total_spent = Math.round(spendMinor / 100);
    if (tracksMinor) counters.total_spent_minor = spendMinor;
  }

  // Counters + the per-booking outcome ledger in one write. `data` is merged
  // over the stored copy, mirroring the client-side rule in businessData.ts -
  // a wholesale replace here would wipe the owner's notes/tags.
  counters.data = { ...data, crmOutcomes: { ...outcomes, [bookingId]: outcome } };
  const { error: clientError } = await admin.from("clients").update(counters).eq("id", client.id);
  if (clientError) throw new Error(clientError.message);
}

/**
 * A booking the BUSINESS typed in had its customer renamed or re-numbered by
 * the business: the matching CRM record follows (QA M11). This is the owner's
 * own edit, so it may overwrite. Customer-made bookings never come here - a
 * customer's account details are theirs, and are not pushed into a business's
 * CRM.
 */
export async function syncClientContactFromBooking(
  admin: AdminClient,
  before: BookingRow,
  after: { customer_name: string; customer_phone: string }
): Promise<void> {
  const nameChanged = after.customer_name.trim() && after.customer_name.trim() !== String(before.customer_name || "").trim();
  const phoneChanged = after.customer_phone.trim() && after.customer_phone.trim() !== String(before.customer_phone || "").trim();
  if (!nameChanged && !phoneChanged) return;
  const { row } = await findClientRow(admin, before);
  if (!row) return;
  const patch: Record<string, unknown> = {};
  if (nameChanged) patch.name = after.customer_name.trim();
  if (phoneChanged) patch.phone = after.customer_phone.trim();
  const { error } = await admin.from("clients").update(patch).eq("id", row.id);
  if (error) throw new Error(error.message);
}

