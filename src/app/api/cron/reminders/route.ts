import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isLocalDevEnvironment } from "@/lib/localEnvironment";
import { safeEqual } from "@/lib/serverAuth";
import { sendAppointmentReminderEmail } from "@/lib/bookingEmails";
import { isSmsConfigured, sendSms, smsReminderLeadMs } from "@/lib/infobip";
import { consumeSmsAllowanceOrCredit, releaseSmsSend, type SmsSpendSource } from "@/lib/entitlements";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { canUseSms, type PlanId } from "@/lib/plans";
import { mayMessageBookingContact } from "@/lib/bookingServer";
import { isKeepConfirmPending } from "@/lib/keepConfirmGate";
import { makeT } from "@/lib/i18n/t";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { DEFAULT_LOCALE, toLocale, type Locale } from "@/lib/i18n/config";

/** The recipient's own language, from wherever the switcher stored it. */
async function customerLocale(email: string): Promise<Locale> {
  const address = String(email || "").trim().toLowerCase();
  if (!address) return DEFAULT_LOCALE;
  try {
    const { data } = await getSupabaseAdmin()
      .from("profiles")
      .select("extra")
      .eq("email", address)
      .maybeSingle();
    const extra = (data?.extra && typeof data.extra === "object" ? data.extra : {}) as Record<string, unknown>;
    return toLocale(extra.locale);
  } catch {
    return DEFAULT_LOCALE;
  }
}

// Automated appointment-reminder clock (see vercel.json crons).
//
// TWO sweeps, with different windows and different claim columns, because the
// two channels promise different things:
//
//   EMAIL - every active booking starting within the next ~24h, claimed by
//           stamping reminder_sent_at. Free, so no plan gate and no credit.
//   SMS   - only bookings falling inside the LEAD WINDOW (default 2h, see
//           SMS_REMINDER_LEAD_HOURS), claimed by stamping sms_reminder_sent_at.
//           Gated on the business's PLAN first, then paid for out of the plan's
//           monthly included allowance, and only once that is spent out of
//           prepaid credits. Either way the debit happens before dispatch and
//           is refunded - to the pot it came from - if Infobip rejects it.
//
// Each channel needs its OWN claim column: sharing reminder_sent_at would mean
// the email claim silently suppressed the SMS - or, once the windows differ,
// that the SMS re-sent on every sweep, which is worse because it costs money.
//
// ---------------------------------------------------------------------------
// Scheduled every 15 minutes. Each channel claims its own reminder once.
//
// Auth: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`.

const ACTIVE_STATUSES = ["booked", "confirmed"];
/** The email reminder's unchanged "next 24 hours" horizon. */
const EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Bounds a single sweep so one run can't fan out unboundedly. */
const MAX_PER_SWEEP = 500;

const BOOKING_COLUMNS =
  "id, business_id, customer_id, created_by, business_name, customer_email, customer_name, customer_phone, service_name, staff_name, date_str, time_str";

function isAuthorized(request: Request): boolean {
  if (isLocalDevEnvironment()) return true;
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed in production if unconfigured
  const header = request.headers.get("authorization") || "";
  return safeEqual(header, `Bearer ${secret}`);
}

/**
 * One plan lookup per business per sweep. A salon with twenty appointments in
 * the window costs one query, not twenty.
 */
function planResolver(): (businessId: string) => Promise<PlanId> {
  const cache = new Map<string, Promise<PlanId>>();
  return (businessId: string) => {
    const hit = cache.get(businessId);
    if (hit) return hit;
    const pending = resolveBusinessPlan(businessId);
    cache.set(businessId, pending);
    return pending;
  };
}

interface EmailSummary {
  scanned: number;
  sent: number;
  suppressed: number;
  skipped: number;
  failed: number;
}

async function runEmailSweep(now: number): Promise<EmailSummary> {
  const admin = getSupabaseAdmin();

  const { data: due, error } = await admin
    .from("bookings")
    .select(BOOKING_COLUMNS)
    .gte("start_ms", now)
    .lte("start_ms", now + EMAIL_WINDOW_MS)
    .in("status", ACTIVE_STATUSES)
    .is("reminder_sent_at", null)
    .limit(MAX_PER_SWEEP);
  if (error) throw new Error(error.message);

  const summary: EmailSummary = { scanned: due?.length ?? 0, sent: 0, suppressed: 0, skipped: 0, failed: 0 };

  for (const booking of due ?? []) {
    // Claim it. The `is null` predicate makes this atomic: a concurrent worker
    // updating the same row first will match zero rows here and get nothing
    // back, which replaces the old Firestore transaction.
    const { data: claimed, error: claimError } = await admin
      .from("bookings")
      .update({ reminder_sent_at: Date.now() })
      .eq("id", booking.id)
      .is("reminder_sent_at", null)
      .select("id")
      .maybeSingle();

    if (claimError) {
      console.error("Reminder claim failed for", booking.id, claimError.message);
      summary.failed++;
      continue;
    }
    if (!claimed) {
      summary.skipped++;
      continue;
    }

    // A contact the business typed in by hand is only messaged for a
    // published/verified business and within its daily allowance (same rule
    // as the booking routes); a customer's own booking always is. The claim
    // stays stamped, so a refused reminder is not retried every sweep.
    if (!(await mayMessageBookingContact(admin, booking as Record<string, unknown>))) {
      summary.suppressed++;
      continue;
    }

    try {
      const result = await sendAppointmentReminderEmail({
        businessId: String(booking.business_id || ""),
        customerEmail: String(booking.customer_email || ""),
        customerName: String(booking.customer_name || ""),
        businessName: String(booking.business_name || ""),
        serviceName: String(booking.service_name || ""),
        staffName: String(booking.staff_name || ""),
        dateStr: String(booking.date_str || ""),
        time: String(booking.time_str || ""),
      });
      if (result.sent) summary.sent++;
      else if (result.suppressed) summary.suppressed++;
      else summary.skipped++;
    } catch (err) {
      // Roll back the claim so a later run can retry this reminder.
      console.error("Reminder send failed for", booking.id, err);
      summary.failed++;
      const { error: rollbackError } = await admin
        .from("bookings")
        .update({ reminder_sent_at: null })
        .eq("id", booking.id);
      if (rollbackError) console.error("Reminder rollback failed for", booking.id, rollbackError.message);
    }
  }

  return summary;
}

interface SmsSummary {
  /** Echoed back so a sweep that sent nothing says which window it looked at. */
  smsLeadHours: number;
  smsConfigured: boolean;
  smsScanned: number;
  smsSent: number;
  /** Of smsSent, how many came out of the plan's included allowance... */
  smsSentFromAllowance: number;
  /** ...and how many had to be paid for with a prepaid credit. */
  smsSentFromCredit: number;
  /** Business is on a tier without SMS. Never debited - the gate runs first. */
  smsSkippedPlan: number;
  /** Allowance spent for the month AND no prepaid credit left. */
  smsSkippedNoCredit: number;
  smsSkippedNoPhone: number;
  /** Another worker claimed the row first. */
  smsSkippedClaimed: number;
  /** Hand-entered contact of an unpublished/unverified business. */
  smsSkippedUntrusted: number;
  /** Customer's "Is this you?" still unanswered (keepConfirmGate). */
  smsSkippedUnconfirmed: number;
  smsFailed: number;
}

/** Releases an SMS claim so a later sweep inside the same window can retry. */
async function clearSmsClaim(bookingId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("bookings")
    .update({ sms_reminder_sent_at: null })
    .eq("id", bookingId);
  if (error) console.error("SMS reminder claim rollback failed for", bookingId, error.message);
}

async function runSmsSweep(now: number, planFor: (businessId: string) => Promise<PlanId>): Promise<SmsSummary> {
  const leadMs = smsReminderLeadMs();
  const summary: SmsSummary = {
    smsLeadHours: leadMs / (60 * 60 * 1000),
    smsConfigured: isSmsConfigured(),
    smsScanned: 0,
    smsSent: 0,
    smsSentFromAllowance: 0,
    smsSentFromCredit: 0,
    smsSkippedPlan: 0,
    smsSkippedNoCredit: 0,
    smsSkippedNoPhone: 0,
    smsSkippedClaimed: 0,
    smsSkippedUntrusted: 0,
    smsSkippedUnconfirmed: 0,
    smsFailed: 0,
  };
  if (!summary.smsConfigured) return summary;

  const admin = getSupabaseAdmin();
  const { data: due, error } = await admin
    .from("bookings")
    .select(BOOKING_COLUMNS)
    .gte("start_ms", now)
    .lte("start_ms", now + leadMs)
    .in("status", ACTIVE_STATUSES)
    .is("sms_reminder_sent_at", null)
    .limit(MAX_PER_SWEEP);
  if (error) throw new Error(error.message);
  summary.smsScanned = due?.length ?? 0;

  for (const booking of due ?? []) {
    const businessId = String(booking.business_id || "");
    // bookings.customer_phone is stored without the leading + (447...).
    const rawPhone = String(booking.customer_phone || "").trim();
    if (!businessId || !rawPhone) {
      summary.smsSkippedNoPhone++;
      continue;
    }

    // PLAN GATE FIRST. A Free business must never be debited a credit for a
    // message its tier does not include - which is exactly what happened while
    // canUseSms() existed but nothing ever called it. No claim is stamped
    // either, so upgrading part-way through the window still gets the text.
    const plan = await planFor(businessId);
    if (!canUseSms(plan)) {
      summary.smsSkippedPlan++;
      continue;
    }

    // "Is this you?" still unanswered: the number on the booking came from a
    // profile whose phone may have been planted by whoever pre-registered her
    // address (keepConfirmGate). No claim, no debit: a later sweep texts it
    // once she has said the details are hers.
    if (booking.customer_id && (await isKeepConfirmPending(admin, booking.customer_id))) {
      summary.smsSkippedUnconfirmed++;
      continue;
    }

    // Trust gate (not counted: the email reminder already spent the daily
    // allowance for this booking). No claim, no debit.
    if (!(await mayMessageBookingContact(admin, booking as Record<string, unknown>, { countAgainstCap: false }))) {
      summary.smsSkippedUntrusted++;
      continue;
    }

    // Claim before spending anything - same atomic `is null` trick as email.
    const { data: claimed, error: claimError } = await admin
      .from("bookings")
      .update({ sms_reminder_sent_at: Date.now() })
      .eq("id", booking.id)
      .is("sms_reminder_sent_at", null)
      .select("id")
      .maybeSingle();
    if (claimError) {
      console.error("SMS reminder claim failed for", booking.id, claimError.message);
      summary.smsFailed++;
      continue;
    }
    if (!claimed) {
      summary.smsSkippedClaimed++;
      continue;
    }

    // The row is now CLAIMED, so from here to the end of the iteration every
    // exit path must either send or put the claim back. The debit is inside the
    // try for exactly that reason: consumeSmsAllowanceOrCredit throws when the
    // RPC errors, and an escaping throw used to leave sms_reminder_sent_at
    // stamped on a booking that was never texted and never charged - the
    // customer then got no reminder at all, on any later sweep, forever.
    let spent: SmsSpendSource | null = null;
    try {
      // Included allowance first, prepaid credit second - decided and recorded
      // in one atomic RPC so two overlapping sweeps cannot both spend the 50th
      // included message. `spent` says which pot paid, which is what the refund
      // below has to give back.
      spent = await consumeSmsAllowanceOrCredit(businessId, plan, "reminder", booking.id);
      if (!spent) {
        // Nothing was spent, so give the row back: a top-up while the window is
        // still open should still produce the text.
        summary.smsSkippedNoCredit++;
        await clearSmsClaim(booking.id);
        continue;
      }

      // The recipient's own language, same key the manual "send reminder"
      // button uses. Without this a Turkish customer got a Turkish email and
      // an English text for the same appointment.
      //
      // Cost note: Turkish characters push a message out of GSM-7 into UCS-2,
      // which cuts the single-segment limit from 160 characters to 70. The
      // copy is written short enough to stay in one segment either way.
      const smsLocale = await customerLocale(String(booking.customer_email || ""));
      const tSms = makeT(emailMessages, smsLocale);
      const smsResult = await sendSms(
        rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`,
        tSms("sms.reminder", {
          name: String(booking.customer_name || "").trim() || tSms("shell.defaultName"),
          service: String(booking.service_name || "").trim() || tSms("value.appointment"),
          business: String(booking.business_name || "").trim() || "Turkan Abla",
          date: String(booking.date_str || ""),
          time: String(booking.time_str || ""),
        }).slice(0, 160)
      );
      if (smsResult.sent) {
        summary.smsSent++;
        if (spent === "allowance") summary.smsSentFromAllowance++;
        else summary.smsSentFromCredit++;
      } else {
        // Never dispatched (unusable number, provider switched off) - refund
        // whatever was spent and unclaim so nothing is silently swallowed.
        summary.smsFailed++;
        await releaseSmsSend(businessId, spent, booking.id);
        await clearSmsClaim(booking.id);
      }
    } catch (smsErr) {
      // Infobip refused it, the network did, or the debit RPC itself failed.
      // Give back whatever paid for it - an included message if it came from
      // the allowance, never a credit - and always release the claim. One bad
      // booking must not abort the rest of the sweep either, so this does not
      // rethrow: neither releaseSmsSend nor clearSmsClaim throws, they log.
      console.error("Reminder SMS failed for", booking.id, smsErr);
      summary.smsFailed++;
      if (spent) await releaseSmsSend(businessId, spent, booking.id);
      await clearSmsClaim(booking.id);
    }
  }

  return summary;
}

async function runReminderSweep() {
  const now = Date.now();
  const planFor = planResolver();
  // Email first: it is free, always allowed, and an SMS problem must never
  // hold it up. The two sweeps read different rows, so order is otherwise moot.
  const email = await runEmailSweep(now);
  const sms = await runSmsSweep(now, planFor);
  return { ...email, ...sms };
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorised." }, { status: 401 });
  }
  try {
    const summary = await runReminderSweep();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error: unknown) {
    console.error("Reminder cron error:", error);
    const message = error instanceof Error ? error.message : "Reminder sweep failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// Allow POST too, so it can be triggered by external schedulers that only POST.
export const POST = GET;
