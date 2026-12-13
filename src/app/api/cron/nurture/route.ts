import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isLocalDevEnvironment } from "@/lib/localEnvironment";
import { safeEqual } from "@/lib/serverAuth";
import { sendRebookReminderEmail, sendWinBackEmail } from "@/lib/bookingEmails";
import { readMarketingConsent } from "@/lib/marketingConsent";
import { withoutKeepConfirmPending } from "@/lib/keepConfirmGate";
import { unsubscribeUrl as buildUnsubscribeUrl } from "@/lib/marketingEmail";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com";

// Retention nurture clock (see vercel.json crons): rebook reminders + win-back
// for lapsed customers. For every customer with no upcoming appointment we look
// at their most recent completed visit and, depending on how long ago it was,
// send either a "time to rebook?" nudge or a "we miss you" win-back — each at
// most once, tracked by a marker stamped on that visit's booking row.
//
// Email only, so nothing here consumes SMS credits.
//
// Auth: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`.

const ACTIVE_STATUSES = ["booked", "confirmed"];
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const REBOOK_AFTER_MS = 6 * WEEK_MS; // ~6 weeks since last visit
const WINBACK_AFTER_MS = 60 * 24 * 60 * 60 * 1000; // ~60 days since last visit
/** Oldest visit worth chasing - beyond this a win-back has already been sent or missed. */
const LOOKBACK_MS = 180 * 24 * 60 * 60 * 1000;
const MAX_PER_SWEEP = 500;

function isAuthorized(request: Request): boolean {
  if (isLocalDevEnvironment()) return true;
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed in production if unconfigured
  const header = request.headers.get("authorization") || "";
  return safeEqual(header, `Bearer ${secret}`);
}

interface BookingRow {
  id: string;
  customer_id: string | null;
  customer_email: string | null;
  customer_name: string | null;
  business_id: string | null;
  business_name: string | null;
  service_name: string | null;
  staff_name: string | null;
  date_str: string | null;
  time_str: string | null;
  end_ms: number | null;
  rebook_nudge_sent_at: number | null;
  winback_nudge_sent_at: number | null;
}

const BOOKING_FIELDS =
  "id, customer_id, customer_email, customer_name, business_id, business_name, service_name, staff_name, date_str, time_str, end_ms, rebook_nudge_sent_at, winback_nudge_sent_at";

async function runNurtureSweep() {
  const admin = getSupabaseAdmin();
  const now = Date.now();

  // Only completed visits inside the nurture window, and only those that still
  // need one of the two nudges. The Firestore version fetched EVERY booking ever
  // written and grouped them in memory, which does not survive any real volume.
  const { data: candidates, error } = await admin
    .from("bookings")
    .select(BOOKING_FIELDS)
    .eq("status", "completed")
    .gte("end_ms", now - LOOKBACK_MS)
    .lte("end_ms", now - REBOOK_AFTER_MS)
    .or("rebook_nudge_sent_at.is.null,winback_nudge_sent_at.is.null")
    .order("end_ms", { ascending: false })
    .limit(MAX_PER_SWEEP);
  if (error) throw new Error(error.message);

  let rebook = 0;
  let winback = 0;
  let suppressed = 0;
  let skipped = 0;
  let failed = 0;

  // Most recent completed visit per customer anchors the decision.
  const latestByCustomer = new Map<string, BookingRow>();
  for (const row of (candidates ?? []) as BookingRow[]) {
    const customerId = String(row.customer_id || "");
    if (!customerId) continue;
    const existing = latestByCustomer.get(customerId);
    if (!existing || Number(row.end_ms) > Number(existing.end_ms)) latestByCustomer.set(customerId, row);
  }
  if (latestByCustomer.size === 0) {
    return { customersConsidered: 0, rebook, winback, suppressed, skipped, failed };
  }

  // Engaged customers (something still on the calendar) are left alone.
  const { data: upcoming, error: upcomingError } = await admin
    .from("bookings")
    .select("customer_id")
    .in("customer_id", [...latestByCustomer.keys()])
    .in("status", ACTIVE_STATUSES)
    .gt("start_ms", now);
  if (upcomingError) throw new Error(upcomingError.message);
  const engaged = new Set((upcoming ?? []).map((row) => String(row.customer_id)));

  // Marketing-consent gate. Rebook and win-back are marketing-nature emails, so
  // PECR/GDPR requires a consent (or soft-opt-in) basis. readMarketingConsent
  // honours both explicit consent and the legacy soft-opt-in; a customer with no
  // profile row or no email consent is skipped. Every sent email also carries a
  // one-click unsubscribe link (below).
  const { data: consentRows } = await admin
    .from("profiles")
    .select("id, extra")
    .in("id", [...latestByCustomer.keys()].filter(Boolean));
  const emailConsentByCustomer = new Map<string, boolean>();
  // "Is this you?" still unanswered: the consent may have been planted by
  // whoever pre-registered her address (keepConfirmGate) - treated as none.
  for (const row of await withoutKeepConfirmPending(admin, consentRows ?? [], (r) => r.id)) {
    const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
    emailConsentByCustomer.set(String(row.id), readMarketingConsent(extra)?.email === true);
  }

  for (const [customerId, last] of latestByCustomer) {
    if (engaged.has(customerId)) {
      skipped++;
      continue;
    }

    const age = now - Number(last.end_ms);
    let kind: "winback" | "rebook" | null = null;
    if (age >= WINBACK_AFTER_MS && !last.winback_nudge_sent_at) kind = "winback";
    else if (age >= REBOOK_AFTER_MS && age < WINBACK_AFTER_MS && !last.rebook_nudge_sent_at) kind = "rebook";

    if (!kind) {
      skipped++;
      continue;
    }

    // No marketing-email consent -> never send, and do NOT claim the marker, so a
    // later opt-in can still receive the nudge.
    if (!emailConsentByCustomer.get(customerId)) {
      skipped++;
      continue;
    }

    const marker = kind === "winback" ? "winback_nudge_sent_at" : "rebook_nudge_sent_at";

    // Claim first so overlapping runs can't double-send. The `is null` predicate
    // is what makes it atomic.
    const { data: claimed, error: claimError } = await admin
      .from("bookings")
      .update({ [marker]: Date.now() })
      .eq("id", last.id)
      .is(marker, null)
      .select("id")
      .maybeSingle();

    if (claimError) {
      console.error("Nurture claim failed for", last.id, claimError.message);
      failed++;
      continue;
    }
    if (!claimed) {
      skipped++;
      continue;
    }

    const payload = {
      businessId: String(last.business_id || ""),
      customerId,
      customerEmail: String(last.customer_email || ""),
      customerName: String(last.customer_name || ""),
      businessName: String(last.business_name || ""),
      serviceName: String(last.service_name || ""),
      staffName: String(last.staff_name || ""),
      dateStr: String(last.date_str || ""),
      time: String(last.time_str || ""),
      unsubscribeUrl: buildUnsubscribeUrl(APP_URL, customerId),
    };

    try {
      const result = kind === "winback" ? await sendWinBackEmail(payload) : await sendRebookReminderEmail(payload);
      if (result.sent) {
        if (kind === "winback") winback++;
        else rebook++;
      } else if (result.suppressed) {
        suppressed++;
      } else {
        skipped++;
      }
    } catch (err) {
      // Roll back the claim so a later run can retry.
      console.error("Nurture send failed for", last.id, err);
      failed++;
      const { error: rollbackError } = await admin.from("bookings").update({ [marker]: null }).eq("id", last.id);
      if (rollbackError) console.error("Nurture rollback failed for", last.id, rollbackError.message);
    }
  }

  return { customersConsidered: latestByCustomer.size, rebook, winback, suppressed, skipped, failed };
}

/**
 * Retention housekeeping, run on the same daily schedule: the privacy policy
 * commits to a retention table, and a commitment with no purge job is just
 * words. Deletes processed Stripe webhook receipts after 90 days and expired
 * rate-limit counters after 7. Booking/order records deliberately stay for
 * 6 years (UK tax law); profile erasure happens through account deletion.
 */
async function runRetentionPurge(): Promise<{ webhookEventsPurged: number; rateLimitsPurged: number }> {
  const admin = getSupabaseAdmin();
  const result = { webhookEventsPurged: 0, rateLimitsPurged: 0 };
  try {
    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const { data } = await admin
      .from("stripe_webhook_events")
      .delete()
      .lt("received_at", cutoff)
      .select("id");
    result.webhookEventsPurged = data?.length ?? 0;
  } catch (error) {
    console.error("Webhook-event purge failed:", error);
  }
  try {
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data } = await admin
      .from("rate_limits")
      .delete()
      .lt("reset_at", cutoff)
      .select("id");
    result.rateLimitsPurged = data?.length ?? 0;
  } catch (error) {
    console.error("Rate-limit purge failed:", error);
  }
  return result;
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorised." }, { status: 401 });
  }
  try {
    const summary = await runNurtureSweep();
    const retention = await runRetentionPurge();
    return NextResponse.json({ ok: true, ...summary, retention });
  } catch (error: unknown) {
    console.error("Nurture cron error:", error);
    const message = error instanceof Error ? error.message : "Nurture sweep failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// Allow POST too, for external schedulers that only POST.
export const POST = GET;
