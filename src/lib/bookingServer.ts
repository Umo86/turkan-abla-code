import { recordFailure } from "@/lib/notificationFailures";
import "server-only";
import { stripeForLedger } from "@/lib/businessStripeKeysServer";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { londonSlotMillis } from "@/lib/londonTime";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { upsertClientForBooking } from "@/lib/clientsServer";
import { canUseSms } from "@/lib/plans";
import { ownerTakesAppointments } from "@/lib/bookableTeam";
import { resolveOwnerName } from "@/lib/ownerName";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { consumeSmsAllowanceOrCredit, releaseSmsSend } from "@/lib/entitlements";
import { isKeepConfirmPending } from "@/lib/keepConfirmGate";
import {
  sendBookingConfirmationEmail,
  sendBookingConfirmationSms,
  sendBusinessBookingNotification,
  sendWaitlistOpeningEmail,
} from "@/lib/bookingEmails";
import {
  DASHBOARD_CONTACT_MESSAGES_PER_DAY,
  MAX_FUTURE_BOOKINGS_PER_CUSTOMER,
  PENDING_PAYMENT_TTL_MS,
  UNSETTLED_PAYMENT_STATUSES,
  isCustomerCreated,
} from "@/lib/bookingRules";

/**
 * Database-backed booking guards shared by /api/bookings and
 * /api/payments/booking-intent. Pure rules live in bookingRules.ts.
 */

type AdminClient = ReturnType<typeof getSupabaseAdmin>;

/** Columns isPublishedBusinessRow needs, plus what the booking paths read. */
// `extra` carries the explicit test-record flag isPublishedBusinessRow reads (QA H8).
export const BOOKABLE_BUSINESS_COLUMNS = "id, business_name, company_name, slug, listing_status, trust_state, extra";

/**
 * Does this account have a profiles row yet? A customer whose email was
 * confirmed on another device starts fresh (verify-later wipe) and has no
 * profile until they finish setting up. A booking for them would break the
 * bookings -> profiles foreign key and surface as a generic 500 (round-3 T1),
 * so the booking routes ask first and send them to finish setting up.
 */
export async function customerProfileExists(admin: AdminClient, uid: string): Promise<boolean> {
  const { data, error } = await admin.from("profiles").select("id").eq("id", uid).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

/** The current London month's first instant, as epoch millis. */
export function londonMonthStartMillis(now: Date = new Date()): number {
  // Year and month on the LONDON calendar: taking them from the UTC date
  // counted the previous month for the first hour of the 1st during BST.
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit" })
    .format(now)
    .split("-");
  return londonSlotMillis(`${year}-${month}-01`, "00:00");
}

/**
 * Bookings this business has taken in the current London month that count
 * toward the plan allowance (see countsTowardPlanLimit): not cancelled, and
 * not an unpaid, still-settling or failed deposit hold.
 */
export async function bookingsThisMonth(admin: AdminClient, businessId: string): Promise<number> {
  const { count, error } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .gte("created_at", londonMonthStartMillis())
    .neq("status", "cancelled")
    .not("payment_status", "in", `(${UNSETTLED_PAYMENT_STATUSES.join(",")})`);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Live future bookings this customer holds at this business. */
export async function futureBookingsForCustomer(admin: AdminClient, businessId: string, customerId: string): Promise<number> {
  const { count, error } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .eq("customer_id", customerId)
    .in("status", ["booked", "confirmed"])
    .gt("start_ms", Date.now());
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function isOverCustomerFutureCap(admin: AdminClient, businessId: string, customerId: string): Promise<boolean> {
  return (await futureBookingsForCustomer(admin, businessId, customerId)) >= MAX_FUTURE_BOOKINGS_PER_CUSTOMER;
}

function profileName(row: Record<string, unknown> | null | undefined): string {
  if (!row) return "";
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  return String(row.display_name || `${extra.firstName || ""} ${extra.lastName || ""}`.trim() || "").slice(0, 120);
}

/**
 * Is `staffId` someone a booking at `businessId` may be assigned to, and what
 * is their display name? Allowed: the owner themselves (a solo business books
 * against its own id), or a staff profile still linked to this business whose
 * seat is active. A pending (invited, not accepted) or released seat is not
 * bookable; a linked profile with no seat row at all predates seats and is
 * accepted. The name always comes from the database, never the request.
 */
export async function resolveBookableStaff(
  admin: AdminClient,
  businessId: string,
  staffId: string,
  businessName: string,
  options: { customerBooking?: boolean } = {}
): Promise<{ ok: true; name: string } | { ok: false }> {
  if (!businessId || !staffId) return { ok: false };
  if (staffId === businessId) {
    const [{ data: owner }, { data: business }] = await Promise.all([
      admin.from("profiles").select("display_name, extra").eq("id", businessId).maybeSingle(),
      admin.from("businesses").select("settings, extra").eq("id", businessId).maybeSingle(),
    ]);
    const ownerExtra = (owner?.extra && typeof owner.extra === "object" ? owner.extra : {}) as Record<string, unknown>;
    const businessExtra = (business?.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
    const settings = (business?.settings && typeof business.settings === "object" ? business.settings : {}) as Record<string, unknown>;
    // "I take appointments myself" off (QA H1): customers cannot book the
    // owner while there is a team to book instead. With no staff the business
    // itself always stays bookable. The dashboard (owner/staff) may still
    // assign the owner. Same staff query as the public profile.
    if (options.customerBooking && !ownerTakesAppointments(settings)) {
      const { data: team, error: teamError } = await admin.from("profiles").select("id").eq("role", "staff").eq("extra->>businessId", businessId).limit(1);
      if (teamError) throw new Error(teamError.message);
      if ((team ?? []).length > 0) return { ok: false };
    }
    // First name only, as on the public profile: this name is stored on the
    // booking and shown to the customer (emails, My bookings) - never the
    // owner's surname.
    const first = resolveOwnerName({
      savedFirst: businessExtra.ownerFirstName,
      savedLast: businessExtra.ownerLastName,
      signupFirst: ownerExtra.firstName,
      signupLast: ownerExtra.lastName,
      displayName: owner?.display_name,
    }).firstName;
    return { ok: true, name: (first || businessName).slice(0, 120) };
  }
  const { data: staffRow } = await admin
    .from("profiles")
    .select("id, role, display_name, extra")
    .eq("id", staffId)
    .maybeSingle();
  const extra = (staffRow?.extra && typeof staffRow.extra === "object" ? staffRow.extra : {}) as Record<string, unknown>;
  if (!staffRow || staffRow.role !== "staff" || String(extra.businessId || "") !== businessId) return { ok: false };

  const { data: seats, error } = await admin
    .from("business_seats")
    .select("status")
    .eq("business_id", businessId)
    .eq("staff_profile_id", staffId);
  if (error) throw new Error(error.message);
  const rows = (seats ?? []) as Array<{ status: string }>;
  if (rows.length > 0 && !rows.some((seat) => seat.status === "active")) return { ok: false };
  return { ok: true, name: profileName(staffRow as Record<string, unknown>) || "Staff" };
}

/**
 * May the platform email/text the contact on this booking?
 *
 * A customer-created booking carries the customer's own verified address -
 * always yes. A booking typed in from the dashboard carries whatever the
 * business entered, so an unpublished or untrusted business could otherwise
 * use our sender to spam arbitrary addresses and numbers. Those messages are
 * only sent for a published (or verified) business, and at most
 * DASHBOARD_CONTACT_MESSAGES_PER_DAY a day per business. Never throws: a
 * refused message must not fail the booking change it describes.
 */
export async function mayMessageBookingContact(
  admin: AdminClient,
  booking: Record<string, unknown>,
  options: { countAgainstCap?: boolean } = {}
): Promise<boolean> {
  if (isCustomerCreated(booking)) return true;
  try {
    const businessId = String(booking.business_id || "");
    if (!businessId) return false;
    const { data: business } = await admin.from("businesses").select(BOOKABLE_BUSINESS_COLUMNS).eq("id", businessId).maybeSingle();
    if (!business) return false;
    const row = business as Record<string, unknown>;
    const trusted = row.trust_state === "verified" || isPublishedBusinessRow(row);
    if (!trusted || ["rejected", "suspended"].includes(String(row.trust_state))) return false;
    // `countAgainstCap: false` checks trust only - for a second channel
    // (SMS) of a booking whose first message already spent the allowance.
    if (options.countAgainstCap !== false) {
      await enforceDurableRateLimit(
        `dashboard-contact-messages:${businessId}`,
        DASHBOARD_CONTACT_MESSAGES_PER_DAY,
        24 * 60 * 60 * 1000
      );
    }
    return true;
  } catch (error) {
    console.warn("dashboard booking message suppressed:", error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Releases deposit bookings whose payment was never completed.
 *
 * booking-intent writes the booking (and holds the slot) BEFORE the customer
 * pays, so an abandoned checkout held the slot for ever. After
 * PENDING_PAYMENT_TTL_MS a booking still in payment_status 'pending' has its
 * PaymentIntent cancelled (so a late payment cannot land on a freed slot),
 * and is cancelled with the slot released - the same writes as a failed
 * payment (markPaymentCanceled). A 'processing' payment (Klarna settling) is
 * left alone: the webhook decides it.
 *
 * Scoped to one business when `businessId` is given (called lazily on the
 * booking paths), otherwise a bounded global sweep (the cron). With
 * `bookingId` it releases that one unpaid hold straight away, whatever its
 * age (the customer backed out of the payment step).
 */
export async function expireStalePendingBookings(
  admin: AdminClient,
  options: { businessId?: string; bookingId?: string; limit?: number; now?: number } = {}
): Promise<{ expired: number; skipped: number }> {
  const now = options.now ?? Date.now();
  let query = admin
    .from("bookings")
    .select("id")
    .eq("payment_status", "pending")
    .in("status", ["booked", "confirmed"]);
  query = options.bookingId
    ? query.eq("id", options.bookingId)
    : query.lt("created_at", now - PENDING_PAYMENT_TTL_MS);
  query = query.order("created_at", { ascending: true }).limit(options.limit ?? 200);
  if (options.businessId) query = query.eq("business_id", options.businessId);
  const { data: stale, error } = await query;
  if (error) throw new Error(error.message);

  let expired = 0;
  let skipped = 0;
  for (const row of (stale ?? []) as Array<{ id: string }>) {
    const { data: payments } = await admin
      .from("booking_payments")
      .select("id, business_id, status, stripe_payment_intent_id, stripe_direct_account")
      .eq("booking_id", row.id);
    const list = (payments ?? []) as Array<{ id: string; business_id?: string | null; status: string; stripe_payment_intent_id: string | null; stripe_direct_account?: string | null }>;
    // Money already moving or moved: never cancel under it.
    if (list.some((p) => ["processing", "succeeded", "partially_refunded", "refunded"].includes(p.status))) {
      skipped += 1;
      continue;
    }
    let cancelOk = true;
    for (const payment of list) {
      if (!payment.stripe_payment_intent_id || payment.status === "canceled") continue;
      // On the business's own Stripe account for a direct charge, or with the
      // business's own key (r58). Keys gone: not cancellable from here.
      const where = await stripeForLedger(payment.stripe_direct_account, payment.business_id).catch(() => null);
      try {
        if (!where) throw new Error("payment keys unavailable");
        await where.stripe.paymentIntents.cancel(payment.stripe_payment_intent_id, {}, where.requestOptions);
      } catch (cancelError) {
        // An intent that already succeeded or is processing refuses to cancel:
        // leave the booking for the webhook rather than freeing a paid slot.
        const intent = where ? await where.stripe.paymentIntents.retrieve(payment.stripe_payment_intent_id, {}, where.requestOptions).catch(() => null) : null;
        if (!intent || !["canceled", "requires_payment_method"].includes(intent.status)) {
          console.warn("pending booking expiry: intent not cancellable", payment.stripe_payment_intent_id, cancelError);
          cancelOk = false;
        }
      }
      if (cancelOk) await admin.from("booking_payments").update({ status: "canceled" }).eq("id", payment.id);
    }
    if (!cancelOk) {
      skipped += 1;
      continue;
    }
    // Guarded on payment_status so a webhook that confirmed the payment a
    // moment ago wins the race.
    const { data: cancelled } = await admin
      .from("bookings")
      .update({ status: "cancelled", payment_status: "failed", cancellation_reason: "Payment not completed in time" })
      .eq("id", row.id)
      .eq("payment_status", "pending")
      .select("id");
    if (Array.isArray(cancelled) && cancelled.length > 0) {
      await admin.from("booking_slots").delete().eq("id", row.id);
      expired += 1;
    } else {
      skipped += 1;
    }
  }
  return { expired, skipped };
}

/**
 * A cancellation frees up a slot: the earliest-joined waitlist entry for the
 * same business and date is marked notified and emailed ("a slot opened").
 * public.waitlist has no staff_id column, so this is business+date scoped
 * rather than per staff member. Shared by an in-app cancel (/api/bookings) and
 * a customer's account deletion (r58 round 7, J1), so both send the same alert.
 * `excludeCustomerId`: the person whose cancellation freed the slot is never
 * the one alerted (an account being deleted may still sit on that waitlist).
 * Throws on a database or email failure; callers treat it as best effort.
 */
export async function notifyWaitlistOfOpening(
  admin: AdminClient,
  booking: Record<string, unknown>,
  options: { excludeCustomerId?: string } = {}
): Promise<boolean> {
  const exclude = String(options.excludeCustomerId || "");
  const { data: waiting } = await admin
    .from("waitlist")
    .select("*")
    .eq("business_id", booking.business_id)
    .eq("date_str", booking.date_str)
    .eq("status", "waiting")
    .order("created_at", { ascending: true })
    .limit(exclude ? 20 : 1);
  const next = ((waiting ?? []) as Array<Record<string, unknown>>).find((entry) => !exclude || String(entry.customer_id || "") !== exclude);
  if (!next) return false;
  await admin
    .from("waitlist")
    .update({ status: "notified", extra: { ...((next.extra || {}) as Record<string, unknown>), notifiedAt: Date.now() } })
    .eq("id", next.id);
  await sendWaitlistOpeningEmail({
    businessId: String(booking.business_id || ""),
    customerId: String(next.customer_id || ""),
    customerEmail: String(next.customer_email || ""),
    customerName: String(next.customer_name || ""),
    businessName: String(booking.business_name || ""),
    serviceName: String((next.extra as Record<string, unknown> | null)?.serviceName || next.service_id || ""),
    dateStr: String(booking.date_str || ""),
  });
  return true;
}

/** Every field the new-booking messages need, read off a bookings row. */
export function newBookingEmailPayload(booking: Record<string, unknown>) {
  return {
    businessId: String(booking.business_id || ""),
    bookingId: String(booking.id || ""),
    customerId: String(booking.customer_id || ""),
    customerEmail: String(booking.customer_email || ""),
    customerName: String(booking.customer_name || ""),
    customerPhone: String(booking.customer_phone || ""),
    businessName: String(booking.business_name || ""),
    serviceName: String(booking.service_name || ""),
    staffName: String(booking.staff_name || ""),
    dateStr: String(booking.date_str || ""),
    time: String(booking.time_str || ""),
  };
}

/**
 * Everything that follows a freshly created pay-at-salon booking: the client
 * record, the customer's confirmation email and (plan-gated, metered) text,
 * and the salon's new-booking email. Used by /api/bookings and by an accepted
 * job bid (/api/jobs), so both paths behave identically. Deposit bookings are
 * NOT sent through here: they are announced by the payment webhook once the
 * money lands (notifyPaidBooking in paymentsServer.ts).
 *
 * Never throws - a booking that already committed must not fail because a
 * message did.
 */
export async function notifyNewBooking(admin: AdminClient, created: Record<string, unknown>): Promise<void> {
  // CRM capture: every real booking creates/refreshes the business's
  // client record, so the Clients tab reflects online customers too - not
  // just the ones the owner typed in by hand. Best-effort like the emails.
  try {
    await upsertClientForBooking(admin, created as Record<string, unknown>);
  } catch (crmError) {
    console.error("Client record upsert failed:", crmError);
  }

  // A dashboard booking carries a contact the business typed in. Messages
  // to it go out only for a published/verified business and within a
  // daily cap, so our sender cannot be used to spam arbitrary people.
  const mayMessageCustomer = await mayMessageBookingContact(admin, created as Record<string, unknown>);

  // Best-effort confirmation email + SMS - never let a messaging failure
  // (or missing RESEND/SMS config) break the booking that already
  // committed.
  try {
    if (mayMessageCustomer) await sendBookingConfirmationEmail(newBookingEmailPayload(created));
  } catch (mailError) {
    await recordFailure(String(created.business_id),String(created.id),"confirmation");
    console.error("Booking confirmation email failed:", mailError);
  }
  // The salon needs to know too - a booking they never see is worse than
  // no booking at all.
  try {
    const result=await sendBusinessBookingNotification(newBookingEmailPayload(created), "created");
    if(!result.sent&&!result.suppressed)await recordFailure(String(created.business_id),String(created.id),"business");
  } catch (mailError) {
    await recordFailure(String(created.business_id),String(created.id),"business");
    console.error("Business new-booking notification failed:", mailError);
  }
  // Confirmation text. Gated and metered exactly like the two reminder
  // paths: without this, EVERY booking on EVERY tier - Free included -
  // would send a text at the platform's expense, uncapped, the moment an
  // Infobip key existed. That contradicts canUseSms("free") === false and
  // was the largest cost exposure in the SMS integration.
  //
  // Wrapped whole: a booking must never fail because a text did.
  try {
    const smsBusinessId = String(created.business_id || "");
    const plan = smsBusinessId ? await resolveBusinessPlan(smsBusinessId) : "free";
    // "Is this you?" still unanswered: the number came from a profile whose
    // phone may have been planted by whoever pre-registered her address
    // (keepConfirmGate). The email above goes to her proved address.
    const phoneUnconfirmed = Boolean(created.customer_id) && (await isKeepConfirmPending(admin, created.customer_id));
    if (mayMessageCustomer && smsBusinessId && canUseSms(plan) && !phoneUnconfirmed) {
      // Included allowance first, prepaid credit after - one atomic RPC
      // decides and records it, debiting BEFORE dispatch.
      const spent = await consumeSmsAllowanceOrCredit(smsBusinessId, plan, "reminder", String(created.id));
      if (spent) {
        try {
          const sms = await sendBookingConfirmationSms(
            newBookingEmailPayload(created),
            String(created.customer_phone || "")
          );
          if (sms.sent) {
            // nothing to do - the debit already stands
          } else {
            // Never dispatched, so give the message back to whichever pot paid.
            if (sms.skipped && sms.skipped !== "sms-not-configured") {
              console.warn("Booking confirmation SMS skipped:", sms.skipped);
            }
            await releaseSmsSend(smsBusinessId, spent, String(created.id));
          }
        } catch (smsError) {
          console.error("Booking confirmation SMS failed:", smsError);
          await releaseSmsSend(smsBusinessId, spent, String(created.id));
        }
      }
    }
  } catch (smsError) {
    console.error("Booking confirmation SMS gating failed:", smsError);
  }
}

/**
 * Creates the booking, counting the plan's monthly allowance in the SAME
 * database call (create_booking_capped, migration 0066 - L1): a business at
 * 49 of 50 can no longer take five parallel bookings. `limit` null = no
 * allowance (paid plans), straight create_booking. Before 0066 falls back
 * to create_booking (the route's own count stays as the soft check).
 */
export async function createBookingWithinPlan(
  admin: AdminClient,
  row: Record<string, unknown>,
  limit: number | null
): Promise<{ data: unknown; error: { message: string; code?: string } | null; planLimitReached: boolean }> {
  if (limit !== null) {
    const capped = await admin.rpc("create_booking_capped", {
      p_booking: row,
      p_limit: limit,
      p_month_start_ms: londonMonthStartMillis(),
      p_pending_ttl_ms: PENDING_PAYMENT_TTL_MS,
    });
    if (!capped.error) return { data: capped.data, error: null, planLimitReached: false };
    if (/plan_limit_reached/.test(capped.error.message)) return { data: null, error: capped.error, planLimitReached: true };
    if (capped.error.code !== "PGRST202") return { data: null, error: capped.error, planLimitReached: false };
  }
  const plain = await admin.rpc("create_booking", { p_booking: row });
  return { data: plain.data, error: plain.error, planLimitReached: false };
}
