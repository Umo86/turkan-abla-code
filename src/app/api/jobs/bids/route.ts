import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { publicErrorMessage } from "@/lib/publicError";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT, type TFunction } from "@/lib/i18n/t";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { timezoneForCountry } from "@/lib/markets";
import { venueSlotMillis, venueDays } from "@/lib/londonTime";
import {
  BID_MESSAGE_MAX,
  JOB_MAX_DAYS_AHEAD,
  bidsRemaining,
  canSendBids,
  canSeeJobs,
  isUuid,
  jobErrorCode,
  jobErrorStatus,
  jobMatchesBusiness,
  mayPerform,
  validateBidInput,
} from "@/lib/jobs";
import {
  JOB_FEED_COLUMNS,
  bidsUsedThisMonth,
  bookingStaffFor,
  loadBidderContext,
  notifyCustomerOfNewBid,
  ownBidView,
  publicJobView,
} from "@/lib/jobsServer";

/**
 * A business's own bids.
 *
 *   GET    "My bids" (status per bid, link to the booking once accepted) + allowance
 *   POST   { jobId, serviceId, priceMinor, date, time, message } - send or edit
 *   PATCH  { action: "withdraw", bidId }
 *
 * Business OWNERS on Small or Big only. The business id is always the
 * verified uid. The monthly limit and one-bid-per-job are enforced in the
 * database (place_job_bid + the unique constraint, migration 0037), so two
 * parallel requests cannot squeeze in an extra bid.
 */

type T = TFunction<typeof jobsMessages.en>;

async function requireBidder(request: Request, t: T) {
  await requireAppCheck(request);
  const user = await requireServerUser(request);
  if (user.role !== "business") {
    return { user: null, response: NextResponse.json({ error: t("jobs.api.ownerOnly") }, { status: 403 }) };
  }
  return { user, response: null };
}

function bidFieldError(t: T, field: string): string {
  if (field === "date") return t("jobs.api.invalid.date", { days: JOB_MAX_DAYS_AHEAD });
  if (field === "message") return t("jobs.api.invalid.message", { max: BID_MESSAGE_MAX });
  if (field === "job" || field === "service" || field === "price" || field === "time") return t(`jobs.api.invalid.${field}`);
  return t("jobs.api.bidFailed");
}

/**
 * The "you cannot quote" refusal: an upgrade to Silver/Gold unlocks it, in
 * every country.
 */
function jobsLockedBody(t: T): Record<string, unknown> {
  return { error: t("jobs.api.upgradeRequired"), upgradeRequired: true };
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    const { user, response } = await requireBidder(request, t);
    if (!user) return response;
    await enforceDurableRateLimit(`job-bids-read:${user.uid}`, 240, 60 * 60 * 1000);
    const admin = getSupabaseAdmin();
    const context = await loadBidderContext(admin, user.uid);
    if (!context || !canSeeJobs(context.tier)) return NextResponse.json({ access: "locked" });

    const used = await bidsUsedThisMonth(admin, user.uid);
    const { data: bids, error } = await admin
      .from("job_bids")
      .select("*")
      .eq("business_id", user.uid)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    const rows = ((bids ?? []) as Record<string, unknown>[]).filter((bid) => String(bid.business_id) === user.uid);
    const jobIds = [...new Set(rows.map((bid) => String(bid.job_id)))];
    const jobs = new Map<string, Record<string, unknown>>();
    if (jobIds.length > 0) {
      const { data: jobRows, error: jobsError } = await admin.from("job_posts").select(JOB_FEED_COLUMNS).in("id", jobIds);
      if (jobsError) throw new Error(jobsError.message);
      for (const job of (jobRows ?? []) as Record<string, unknown>[]) jobs.set(String(job.id), job);
    }
    return NextResponse.json({
      access: "open",
      allowance: { limit: context.limit, used, remaining: bidsRemaining(context.limit, used) },
      bids: rows
        .filter((bid) => jobs.has(String(bid.job_id)))
        .map((bid) => {
          const job = jobs.get(String(bid.job_id))!;
          return { ...ownBidView(bid, job), job: publicJobView(job) };
        }),
    });
  } catch (error: unknown) {
    console.error("job bids read error:", error);
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.loadFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    const { user, response } = await requireBidder(request, t);
    if (!user) return response;
    await enforceDurableRateLimit(`job-bid:${user.uid}`, 60, 60 * 60 * 1000);
    const admin = getSupabaseAdmin();
    const context = await loadBidderContext(admin, user.uid);
    if (!context || !canSendBids({ role: user.role, tier: context.tier })) {
      return NextResponse.json(jobsLockedBody(t), { status: 403 });
    }
    if (!context.published) return NextResponse.json({ error: t("jobs.api.notPublished") }, { status: 403 });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const timeZone = timezoneForCountry(context.country);
    const checked = validateBidInput(body, { today: venueDays(timeZone, 1)[0], timeZone });
    if (!checked.ok) return NextResponse.json({ error: bidFieldError(t, checked.field), field: checked.field }, { status: 400 });
    const input = checked.value;

    const { data: job, error: jobError } = await admin.from("job_posts").select(`${JOB_FEED_COLUMNS}, customer_id`).eq("id", input.jobId).maybeSingle();
    if (jobError) throw new Error(jobError.message);
    // A job the business could not see in its feed is treated as not there.
    // A held job (customer has not confirmed her email) is not in any feed.
    if (!job || job.held === true || !jobMatchesBusiness(job, context) || String(job.customer_id) === user.uid) {
      return NextResponse.json({ error: t("jobs.api.jobNotForYou") }, { status: 404 });
    }
    const { data: existing } = await admin.from("job_bids").select("id, status").eq("job_id", input.jobId).eq("business_id", user.uid).maybeSingle();
    const action = existing && existing.status === "pending" ? "editBid" : "bid";
    if (!mayPerform(action, { job, bid: existing ?? null, isBidder: Boolean(existing) })) {
      const code = !mayPerform("close", { job, isOwner: true }) ? "job_not_open" : "bid_locked";
      return NextResponse.json({ error: t(`jobs.api.err.${code}`) }, { status: 409 });
    }

    const service = context.services.find((s) => s.id === input.serviceId);
    if (!service || service.category !== job.category || !(service.durationMins > 0)) {
      return NextResponse.json({ error: t("jobs.api.serviceMismatch"), field: "service" }, { status: 400 });
    }

    // Refuse a time the diary already has taken - the customer would only hit
    // "slot taken" when accepting. accept_job_bid re-checks under a lock.
    const staff = await bookingStaffFor(admin, user.uid, context.businessName, service.staffIds);
    const start = venueSlotMillis(input.date, input.time, timeZone);
    if (!Number.isFinite(start) || start <= Date.now()) return NextResponse.json({error: bidFieldError(t, "time"), field: "time"}, {status: 400});
    const { data: conflict } = await admin.rpc("booking_slot_conflicts", {
      p_business: user.uid,
      p_staff: staff.id,
      p_date: input.date,
      p_start: start,
      p_end: start + service.durationMins * 60_000,
      p_exclude: null,
    });
    if (conflict === true) return NextResponse.json({ error: t("jobs.api.err.slot_taken"), field: "time" }, { status: 409 });

    const { data: bid, error } = await admin.rpc("place_job_bid", {
      p_job: input.jobId,
      p_business: user.uid,
      p_service: service.id,
      p_price: input.priceMinor,
      p_currency: context.currency,
      p_date: input.date,
      p_time: input.time,
      p_message: input.message,
      p_limit: context.limit,
    });
    if (error) {
      const code = jobErrorCode(error.message);
      if (code) {
        return NextResponse.json({ error: t(`jobs.api.err.${code}`, { limit: context.limit ?? 0 }), code }, { status: jobErrorStatus(code) });
      }
      throw new Error(error.message);
    }
    const bidRow = bid as Record<string, unknown>;
    if (!existing) await notifyCustomerOfNewBid(admin, job, context.businessName);

    const used = await bidsUsedThisMonth(admin, user.uid);
    return NextResponse.json({
      bid: ownBidView(bidRow, job),
      created: !existing,
      allowance: { limit: context.limit, used, remaining: bidsRemaining(context.limit, used) },
    });
  } catch (error: unknown) {
    console.error("job bid error:", error);
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.bidFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    const { user, response } = await requireBidder(request, t);
    if (!user) return response;
    await enforceDurableRateLimit(`job-bid:${user.uid}`, 60, 60 * 60 * 1000);
    const admin = getSupabaseAdmin();
    const context = await loadBidderContext(admin, user.uid);
    if (!context || !canSeeJobs(context.tier)) {
      return NextResponse.json(jobsLockedBody(t), { status: 403 });
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action !== "withdraw") return NextResponse.json({ error: t("jobs.api.unknownAction") }, { status: 400 });
    if (!isUuid(body.bidId)) return NextResponse.json({ error: t("jobs.api.err.bid_not_found") }, { status: 404 });

    const { data: bid } = await admin.from("job_bids").select("id, job_id, business_id, status").eq("id", body.bidId).eq("business_id", user.uid).maybeSingle();
    if (!bid || String(bid.business_id) !== user.uid) return NextResponse.json({ error: t("jobs.api.err.bid_not_found") }, { status: 404 });
    const { data: job } = await admin.from("job_posts").select("id, status, expires_at").eq("id", bid.job_id).maybeSingle();
    if (!job || !mayPerform("withdrawBid", { job, bid, isBidder: true })) {
      return NextResponse.json({ error: t("jobs.api.err.bid_locked") }, { status: 409 });
    }
    const { data: updated, error } = await admin
      .from("job_bids")
      .update({ status: "withdrawn", updated_at: new Date().toISOString() })
      .eq("id", body.bidId)
      .eq("business_id", user.uid)
      .eq("status", "pending")
      .select("id");
    if (error) throw new Error(error.message);
    if (!Array.isArray(updated) || updated.length === 0) return NextResponse.json({ error: t("jobs.api.err.bid_locked") }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const code = jobErrorCode(error instanceof Error ? error.message : "");
    if (code) return NextResponse.json({ error: t(`jobs.api.err.${code}`, { limit: 0 }) }, { status: jobErrorStatus(code) });
    console.error("job bid withdraw error:", error);
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.actionFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}
