import { bookingPaymentOptions, effectivePaymentMethodsForRow } from "@/lib/paymentMethods";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { publicErrorMessage } from "@/lib/publicError";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { UNVERIFIED_LIMITS } from "@/lib/verifyLater";
import { applyUnverifiedJobVisibility } from "@/lib/verifyLaterServer";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { localeFromRequest } from "@/utils/locale";
import { makeT, type TFunction } from "@/lib/i18n/t";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { marketOf, stripeCurrency } from "@/lib/markets";
import { sanitizeDepositConfig } from "@/lib/deposits";
import { bookingLimit, canTakeCashBalance, isOverBookingLimit } from "@/lib/plans";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { createBookingPaymentIntent } from "@/lib/paymentsServer";
import { noShowSnapshotFor } from "@/lib/bookingRules";
import { timezoneForCountry } from "@/lib/markets";
import { venueSlotMillis } from "@/lib/londonTime";
import { fetchStaffTimeOff } from "@/lib/staffScheduleServer";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { listImageUrl } from "@/lib/businessImages";
import { ratingAverage } from "@/lib/reviews";
import {
  BOOKABLE_BUSINESS_COLUMNS,
  bookingsThisMonth,
  expireStalePendingBookings,
  isOverCustomerFutureCap,
  notifyNewBooking,
} from "@/lib/bookingServer";
import {
  JOB_DESCRIPTION_MAX,
  JOB_DESCRIPTION_MIN,
  JOB_MAX_DAYS_AHEAD,
  JOB_MAX_PHOTOS,
  MAX_OPEN_JOBS_PER_CUSTOMER,
  isJobOpen,
  isUuid,
  jobErrorCode,
  jobErrorStatus,
  jobExpiresAt,
  londonToday,
  mayPerform,
  validateJobInput,
  type JobField,
} from "@/lib/jobs";
import { JOB_OWNER_COLUMNS, bidCountsFor, bookingStaffFor, checkJobDailyCap, jobPhotoFolder, publicJobView, releaseUnpaidJobBookings } from "@/lib/jobsServer";
import { jobDailyCapResponse, jobDailyLimitFor, jobPostAttemptLimit, jobPostUnverifiedIpLimit } from "@/lib/jobPostLimits";
import { withOwnCardStateFor } from "@/lib/businessStripeKeysServer";

/**
 * Customer side of "Post a job".
 *
 *   GET            the caller's own jobs (with live bid counts)
 *   GET ?id=<job>  one of the caller's own jobs with every bid on it
 *   POST           post a job
 *   PATCH          { action: "close" | "decline" | "accept" | "release", jobId, bidId? }
 *
 * Customer accounts only (role "customer"); businesses and staff get 403,
 * banned accounts are refused by requireServerUser. Every query is scoped to
 * customer_id = the verified uid, so one customer can never read or change
 * another's job. Accepting a bid creates a NORMAL booking through
 * create_booking inside accept_job_bid (migration 0037), then follows the
 * usual deposit (createBookingPaymentIntent) or pay-at-salon
 * (notifyNewBooking) path - the money logic is not duplicated here.
 */

type T = TFunction<typeof jobsMessages.en>;

function fieldError(t: T, field: JobField): string {
  switch (field) {
    case "description":
      return t("jobs.api.invalid.description", { min: JOB_DESCRIPTION_MIN, max: JOB_DESCRIPTION_MAX });
    case "when":
      return t("jobs.api.invalid.when", { days: JOB_MAX_DAYS_AHEAD });
    case "photos":
      return t("jobs.api.invalid.photos", { count: JOB_MAX_PHOTOS });
    default:
      return t(`jobs.api.invalid.${field}`);
  }
}

function jobErrorResponse(t: T, error: unknown): NextResponse | null {
  const code = jobErrorCode(error instanceof Error ? error.message : (error as { message?: unknown })?.message);
  if (!code) return null;
  return NextResponse.json({ error: t(`jobs.api.err.${code}`, { limit: 0 }), code }, { status: jobErrorStatus(code) });
}

async function requireCustomer(request: Request, t: T) {
  await requireAppCheck(request);
  const user = await requireServerUser(request);
  if (user.role !== "customer") {
    return { user: null, response: NextResponse.json({ error: t("jobs.api.customersOnly") }, { status: 403 }) };
  }
  return { user, response: null };
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    const { user, response } = await requireCustomer(request, t);
    if (!user) return response;
    await enforceDurableRateLimit(`jobs-read:${user.uid}`, 240, 60 * 60 * 1000);
    const admin = getSupabaseAdmin();
    const id = new URL(request.url).searchParams.get("id");

    if (id !== null) {
      if (!isUuid(id)) return NextResponse.json({ error: t("jobs.api.err.job_not_found") }, { status: 404 });
      const { data: job, error } = await admin.from("job_posts").select(JOB_OWNER_COLUMNS).eq("id", id).eq("customer_id", user.uid).maybeSingle();
      if (error) throw new Error(error.message);
      if (!job || String(job.customer_id) !== user.uid) {
        return NextResponse.json({ error: t("jobs.api.err.job_not_found") }, { status: 404 });
      }
      let row = job as Record<string, unknown>;
      if ((await releaseUnpaidJobBookings(admin, [row])).size > 0) {
        const { data: fresh } = await admin.from("job_posts").select(JOB_OWNER_COLUMNS).eq("id", id).eq("customer_id", user.uid).maybeSingle();
        if (fresh) row = fresh as Record<string, unknown>;
      }

      const { data: bids, error: bidsError } = await admin
        .from("job_bids")
        .select("id, job_id, business_id, service_id, price_minor, currency, proposed_date, proposed_time, message, status, booking_id, created_at")
        .eq("job_id", id)
        .neq("status", "withdrawn")
        .order("created_at", { ascending: true });
      if (bidsError) throw new Error(bidsError.message);
      const bidRows = (bids ?? []) as Record<string, unknown>[];
      const businessIds = [...new Set(bidRows.map((bid) => String(bid.business_id)))];
      const serviceIds = [...new Set(bidRows.map((bid) => bid.service_id).filter((value): value is string => typeof value === "string"))];
      const businesses = new Map<string, Record<string, unknown>>();
      const services = new Map<string, Record<string, unknown>>();
      if (businessIds.length > 0) {
        const { data } = await admin.from("businesses").select("id, business_name, company_name, slug, logo, rating_sum, rating_count").in("id", businessIds);
        for (const business of (data ?? []) as Record<string, unknown>[]) businesses.set(String(business.id), business);
      }
      if (serviceIds.length > 0) {
        const { data } = await admin.from("services").select("id, name, duration_minutes").in("id", serviceIds);
        for (const service of (data ?? []) as Record<string, unknown>[]) services.set(String(service.id), service);
      }

      const view = publicJobView(row);
      return NextResponse.json({
        job: { ...view, bookingId: row.status === "booked" && row.booking_id ? String(row.booking_id) : null },
        bids: bidRows.map((bid) => {
          const business = businesses.get(String(bid.business_id)) ?? {};
          const service = bid.service_id ? services.get(String(bid.service_id)) : undefined;
          return {
            id: String(bid.id),
            businessId: String(bid.business_id),
            businessName: String(business.business_name || business.company_name || ""),
            businessSlug: business.slug ? String(business.slug) : null,
            logo: listImageUrl(business.logo, String(bid.business_id), "logo"),
            rating: ratingAverage(Number(business.rating_sum) || 0, Number(business.rating_count) || 0),
            ratingCount: Number(business.rating_count) || 0,
            serviceName: service ? String(service.name || "") : "",
            durationMins: service ? Number(service.duration_minutes) || 0 : 0,
            priceMinor: Number(bid.price_minor) || 0,
            currency: String(bid.currency || view.currency),
            date: String(bid.proposed_date || "").slice(0, 10),
            time: String(bid.proposed_time || ""),
            message: String(bid.message || ""),
            status: String(bid.status),
          };
        }),
      });
    }

    const { data: jobs, error } = await admin
      .from("job_posts")
      .select(JOB_OWNER_COLUMNS)
      .eq("customer_id", user.uid)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    let rows = (jobs ?? []) as Record<string, unknown>[];
    if ((await releaseUnpaidJobBookings(admin, rows)).size > 0) {
      const { data: fresh } = await admin.from("job_posts").select(JOB_OWNER_COLUMNS).eq("customer_id", user.uid).order("created_at", { ascending: false }).limit(50);
      rows = (fresh ?? rows) as Record<string, unknown>[];
    }
    const counts = await bidCountsFor(admin, rows.map((job) => String(job.id)));
    return NextResponse.json({
      jobs: rows.map((job) => ({ ...publicJobView(job), bidCount: counts.get(String(job.id)) ?? 0 })),
    });
  } catch (error: unknown) {
    console.error("jobs read error:", error);
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.loadFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    const { user, response } = await requireCustomer(request, t);
    if (!user) return response;
    // Verify later: an unverified customer may post (the job is held or
    // marked, see UNVERIFIED_JOB_VISIBILITY) under tighter limits. She needs a
    // real profile row, never just a sign-up role.
    const unverified = user.verifyLater.unverified;
    if (!user.email_confirmed_at && !unverified && !isLocalContactVerificationBypassEnabled()) {
      return NextResponse.json({ error: t("jobs.api.verifyEmail") }, { status: 403 });
    }
    if (unverified && typeof user.profile.id !== "string") {
      return NextResponse.json({ error: t("jobs.api.customersOnly") }, { status: 403 });
    }
    // Raw attempts: a generous short-window limit against abuse only. The
    // daily cap below counts jobs actually created (QA C5).
    const attempts = await jobPostAttemptLimit(user.uid, t);
    if (attempts) return attempts;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const checked = validateJobInput(body, { today: londonToday(), photoFolder: jobPhotoFolder(user.uid) });
    if (!checked.ok) return NextResponse.json({ error: fieldError(t, checked.field), field: checked.field }, { status: 400 });
    const input = checked.value;

    const admin = getSupabaseAdmin();
    // Daily cap on jobs CREATED (QA C5), tighter while unverified (verify
    // later); the per-IP cap for unverified accounts is counted last, below.
    const dailyLimit = jobDailyLimitFor(unverified);
    const cap = await checkJobDailyCap(admin, user.uid, Date.now(), dailyLimit);
    if (!cap.allowed) return jobDailyCapResponse(cap.retryAtMs, t, locale, dailyLimit);
    const { data: open, error: openError } = await admin
      .from("job_posts")
      .select("id, status, expires_at")
      .eq("customer_id", user.uid)
      .eq("status", "open");
    if (openError) throw new Error(openError.message);
    const openCount = ((open ?? []) as Record<string, unknown>[]).filter((job) => isJobOpen(job)).length;
    if (openCount >= MAX_OPEN_JOBS_PER_CUSTOMER) {
      return NextResponse.json({ error: t("jobs.api.tooManyOpen", { count: MAX_OPEN_JOBS_PER_CUSTOMER }) }, { status: 409 });
    }
    if (unverified && openCount >= UNVERIFIED_LIMITS.openJobs) {
      return NextResponse.json({ error: makeT(verifyMessages, locale)("api.unverifiedOpenJob"), code: "unverified_open_job" }, { status: 409 });
    }
    if (unverified) {
      const ipLimited = await jobPostUnverifiedIpLimit(request, t);
      if (ipLimited) return ipLimited;
    }

    const now = Date.now();
    const { data: created, error } = await admin
      .from("job_posts")
      .insert({
        customer_id: user.uid,
        category: input.category,
        description: input.description,
        country: input.country,
        city: input.city,
        area: input.area,
        location_type: input.locationType,
        wanted_date: input.wantedDate,
        time_of_day: input.timeOfDay,
        flexible: input.flexible,
        currency: input.currency,
        budget_min_minor: input.budgetMinMinor,
        budget_max_minor: input.budgetMaxMinor,
        photos: input.photos,
        expires_at: new Date(jobExpiresAt(now, input.wantedDate)).toISOString(),
      })
      .select(JOB_OWNER_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    // The database trigger holds a job from an unverified customer; in
    // "show_marked" mode it is shown to businesses with a mark instead.
    if (unverified) await applyUnverifiedJobVisibility(admin, String((created as Record<string, unknown>).id));
    return NextResponse.json({ job: { ...publicJobView(created as Record<string, unknown>), bidCount: 0 } });
  } catch (error: unknown) {
    console.error("job create error:", error);
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.createFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    const { user, response } = await requireCustomer(request, t);
    if (!user) return response;
    await enforceDurableRateLimit(`job-action:${user.uid}`, 60, 60 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || "");
    const jobId = body.jobId;
    if (!isUuid(jobId)) return NextResponse.json({ error: t("jobs.api.err.job_not_found") }, { status: 404 });
    const admin = getSupabaseAdmin();

    // Ownership first: every action below is on the caller's own job only.
    const { data: job, error: jobError } = await admin.from("job_posts").select(JOB_OWNER_COLUMNS).eq("id", jobId).eq("customer_id", user.uid).maybeSingle();
    if (jobError) throw new Error(jobError.message);
    if (!job || String(job.customer_id) !== user.uid) {
      return NextResponse.json({ error: t("jobs.api.err.job_not_found") }, { status: 404 });
    }
    const jobRow = job as Record<string, unknown>;

    if (action === "close") {
      if (!mayPerform("close", { job: jobRow, isOwner: true })) {
        return NextResponse.json({ error: t("jobs.api.err.job_not_open") }, { status: 409 });
      }
      const { data: closed, error } = await admin
        .from("job_posts")
        .update({ status: "closed", closed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", jobId)
        .eq("customer_id", user.uid)
        .eq("status", "open")
        .select("id");
      if (error) throw new Error(error.message);
      if (!Array.isArray(closed) || closed.length === 0) return NextResponse.json({ error: t("jobs.api.err.job_not_open") }, { status: 409 });
      return NextResponse.json({ success: true });
    }

    if (action === "release") {
      // The customer backed out of the deposit step: free the unpaid hold now
      // (the same release the 30-minute sweep would do) and reopen the job.
      if (jobRow.status !== "booked" || typeof jobRow.booking_id !== "string") return NextResponse.json({ success: true });
      await expireStalePendingBookings(admin, { bookingId: jobRow.booking_id });
      const { data: released } = await admin.rpc("release_unpaid_job_booking", { p_job: jobId });
      return NextResponse.json({ success: true, released: released === true });
    }

    const bidId = body.bidId;
    if (!isUuid(bidId)) return NextResponse.json({ error: t("jobs.api.err.bid_not_found") }, { status: 404 });
    const { data: bid, error: bidError } = await admin
      .from("job_bids")
      .select("id, job_id, business_id, service_id, price_minor, currency, proposed_date, proposed_time, status")
      .eq("id", bidId)
      .eq("job_id", jobId)
      .maybeSingle();
    if (bidError) throw new Error(bidError.message);
    if (!bid || String(bid.job_id) !== jobId) return NextResponse.json({ error: t("jobs.api.err.bid_not_found") }, { status: 404 });
    const bidRow = bid as Record<string, unknown>;

    if (action === "decline") {
      if (!mayPerform("decline", { job: jobRow, bid: bidRow, isOwner: true })) {
        return NextResponse.json({ error: t("jobs.api.err.bid_not_pending") }, { status: 409 });
      }
      const { data: declined, error } = await admin
        .from("job_bids")
        .update({ status: "declined", updated_at: new Date().toISOString() })
        .eq("id", bidId)
        .eq("job_id", jobId)
        .eq("status", "pending")
        .select("id");
      if (error) throw new Error(error.message);
      if (!Array.isArray(declined) || declined.length === 0) return NextResponse.json({ error: t("jobs.api.err.bid_not_pending") }, { status: 409 });
      return NextResponse.json({ success: true });
    }

    if (action === "accept") {
      // The customer accepts the quote they SAW: the price, date and time the
      // page showed come back with the request, and a bid the business edited
      // in the meantime is refused instead of booked at the new terms.
      const seen = (body.expected && typeof body.expected === "object" ? body.expected : {}) as Record<string, unknown>;
      if (
        Number(seen.priceMinor) !== Number(bidRow.price_minor) ||
        String(seen.date ?? "") !== String(bidRow.proposed_date || "").slice(0, 10) ||
        String(seen.time ?? "") !== String(bidRow.proposed_time || "")
      ) {
        return NextResponse.json({ error: t("jobs.api.err.bid_changed"), code: "bid_changed" }, { status: 409 });
      }
      return await acceptBid({ request, t, user, admin, job: jobRow, bid: bidRow });
    }

    return NextResponse.json({ error: t("jobs.api.unknownAction") }, { status: 400 });
  } catch (error: unknown) {
    const mapped = jobErrorResponse(t, error);
    if (mapped) return mapped;
    console.error("job action error:", error);
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.actionFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}

/**
 * Accept: the bid becomes a normal booking. Same guards as the /book paths
 * (published business, email confirmed, future time, staff leave, per-customer
 * future cap, Free monthly allowance) with the price, date and time taken from
 * the BID ROW - never from the request.
 */
async function acceptBid(input: {
  request: Request;
  t: T;
  user: Awaited<ReturnType<typeof requireServerUser>>;
  admin: ReturnType<typeof getSupabaseAdmin>;
  job: Record<string, unknown>;
  bid: Record<string, unknown>;
}): Promise<NextResponse> {
  const { t, user, admin, job, bid } = input;
  if (!mayPerform("accept", { job, bid, isOwner: true })) {
    return NextResponse.json({ error: t(isJobOpen(job) ? "jobs.api.err.bid_not_pending" : "jobs.api.err.job_not_open") }, { status: 409 });
  }
  if (!user.email_confirmed_at && !isLocalContactVerificationBypassEnabled()) {
    return NextResponse.json({ error: t("jobs.api.verifyEmail") }, { status: 403 });
  }

  const businessId = String(bid.business_id);
  const { data: businessRow } = await admin
    .from("businesses")
    .select(`${BOOKABLE_BUSINESS_COLUMNS}, matching_profile, stripe_connect_charges_enabled, payment_methods`)
    .eq("id", businessId)
    .maybeSingle();
  // Own keys' card state from the USABLE saved keys (G1/G3).
  const business = businessRow ? await withOwnCardStateFor(businessId, businessRow) : null;
  if (!business || !isPublishedBusinessRow(business as Record<string, unknown>)) {
    return NextResponse.json({ error: t("jobs.api.bidUnbookable") }, { status: 409 });
  }
  const serviceId = typeof bid.service_id === "string" ? bid.service_id : "";
  const { data: service } = serviceId
    ? await admin.from("services").select("*").eq("id", serviceId).eq("business_id", businessId).maybeSingle()
    : { data: null };
  if (!service || service.active === false || !(Number(service.duration_minutes) > 0)) {
    return NextResponse.json({ error: t("jobs.api.bidUnbookable") }, { status: 409 });
  }

  const dateStr = String(bid.proposed_date || "").slice(0, 10);
  const time = String(bid.proposed_time || "");
  const durationMins = Number(service.duration_minutes);
  const start = venueSlotMillis(dateStr, time, timezoneForCountry((business.matching_profile as Record<string, unknown> | null)?.country));
  const end = start + durationMins * 60_000;
  if (!Number.isFinite(start) || start <= Date.now()) {
    return NextResponse.json({ error: t("jobs.api.bidUnbookable") }, { status: 409 });
  }

  const businessName = String(business.business_name || "");
  const staffIds = Array.isArray(service.staff_ids) ? (service.staff_ids as unknown[]).map(String) : [];
  const staff = await bookingStaffFor(admin, businessId, businessName, staffIds);
  if ((await fetchStaffTimeOff(admin, businessId, staff.id, dateStr)).length > 0) {
    return NextResponse.json({ error: t("jobs.api.staffAway") }, { status: 409 });
  }

  await expireStalePendingBookings(admin, { businessId, limit: 20 }).catch((sweepError) => console.error("pending booking sweep failed:", sweepError));
  if (await isOverCustomerFutureCap(admin, businessId, user.uid)) {
    return NextResponse.json({ error: t("jobs.api.tooManyFutureBookings") }, { status: 409 });
  }

  const plan = await resolveBusinessPlan(businessId);
  const market = marketOf(((business.matching_profile ?? {}) as Record<string, unknown>).country);
  const limit = bookingLimit(plan);
  if (limit !== null && isOverBookingLimit(plan, await bookingsThisMonth(admin, businessId))) {
    return NextResponse.json({ error: t("jobs.api.planLimitReached") }, { status: 409 });
  }

  // What is paid by card now: the SAME rule as the /book flow
  // (bookingPaymentOptions, src/lib/paymentMethods.ts) on the bid's price -
  // the service's deposit; or, for a business that takes card only, the full
  // price (it said its customers pay by card, so an accepted quote must not
  // slip through as pay-at-the-salon). Card only for a business whose own
  // Stripe account can take charges, in its market currency. Everyone else -
  // cash-only, "both" with no deposit, Stripe not ready - pays at the salon.
  const priceMinor = Number(bid.price_minor);
  const currency = stripeCurrency(market.bookingCurrency);
  const depositConfig = sanitizeDepositConfig((service.extra as Record<string, unknown> | null)?.deposit);
  const methods = effectivePaymentMethodsForRow(business);
  const currencyOk =
    String(bid.currency || "").toLowerCase() === currency &&
    String(service.currency || "GBP").toLowerCase() === currency;
  const options = bookingPaymentOptions({
    methods: currencyOk ? methods : { cash: true, card: false },
    deposit: depositConfig,
    priceMinor,
    currency,
    cashBalanceAllowedByPlan: canTakeCashBalance(plan),
  });
  const payPath: "deposit" | "full" | null = options.paths.includes("deposit")
    ? "deposit"
    : options.paths.includes("full") && !options.paths.includes("salon")
      ? "full"
      : null;
  const money =
    payPath === "full"
      ? { depositMinor: priceMinor, balanceDueMinor: 0, balanceMethod: "none" as const }
      : { depositMinor: options.deposit.depositMinor, balanceDueMinor: options.deposit.balanceDueMinor, balanceMethod: options.deposit.balanceMethod };
  const takeDeposit = payPath !== null;

  const bookingId = randomUUID();
  const bookingRow = {
    id: bookingId,
    business_id: businessId,
    business_name: businessName.slice(0, 120),
    customer_id: user.uid,
    customer_name: String(user.profile.display_name || "").slice(0, 120),
    customer_email: user.email,
    customer_phone: String(user.phone || user.profile.phone_number || ""),
    staff_id: staff.id,
    staff_name: staff.name,
    service_id: service.id,
    service_name: String(service.name).slice(0, 160),
    price_minor: priceMinor,
    price: Math.round(priceMinor / 100),
    currency: String(bid.currency || market.bookingCurrency).toLowerCase(),
    duration_mins: durationMins,
    date_str: dateStr,
    time_str: time,
    start_ms: start,
    end_ms: end,
    // A job is a marketplace lead (reporting only - no commission).
    channel: "marketplace",
    created_by: user.uid,
    policy_agreed_at: Date.now(),
    created_at: Date.now(),
    status: "booked",
    payment_status: takeDeposit ? "pending" : "not_required",
    extra: {
      job: { jobId: String(job.id), bidId: String(bid.id), locationType: job.location_type === "home" ? "home" : "salon" },
      ...(payPath === "full" ? { paidInFull: true } : {}),
      ...(takeDeposit
        ? { deposit: { depositMinor: money.depositMinor, balanceDueMinor: money.balanceDueMinor, balanceMethod: money.balanceMethod } }
        : {}),
      noShowSnapshot: noShowSnapshotFor((service.extra as Record<string, unknown> | null)?.deposit, priceMinor, String(service.currency || "GBP")),
    },
  };

  // Owner + open job + pending bid + booking, in ONE transaction.
  const { data: created, error } = await admin.rpc("accept_job_bid", {
    p_job: job.id,
    p_bid: bid.id,
    p_customer: user.uid,
    p_booking: bookingRow,
  });
  if (error) {
    const mapped = jobErrorResponse(t, error);
    if (mapped) return mapped;
    throw new Error(error.message);
  }
  const booking = created as Record<string, unknown>;

  if (!takeDeposit) {
    await notifyNewBooking(admin, booking);
    return NextResponse.json({ booking: { id: bookingId }, paid: false, priceMinor, currency });
  }

  try {
    const payment = await createBookingPaymentIntent({
      bookingId,
      businessId,
      customerId: user.uid,
      grossMinor: money.depositMinor, // the deposit, or the full price for a card-only business
      kind: payPath === "full" ? "full" : "deposit",
      channel: "marketplace",
      customerEmail: user.email,
      description: `${payPath === "full" ? "Payment" : "Deposit"} for ${service.name} at ${businessName || "Turkan Abla"}`,
    });
    return NextResponse.json({
      booking: { id: bookingId },
      clientSecret: payment.clientSecret,
      depositMinor: money.depositMinor,
      balanceDueMinor: money.balanceDueMinor,
      priceMinor,
      currency,
      klarnaAvailable: payment.klarnaAvailable,
      paidInFull: payPath === "full",
      // The business's own Stripe account (direct charge) or null.
      stripeAccount: payment.stripeAccount,
      // r58: the business's own publishable key (own Stripe keys), else null.
      publishableKey: payment.publishableKey,
    });
  } catch (paymentError) {
    // Booking written but unpayable: release the slot and reopen the job.
    await admin.from("bookings").update({ status: "cancelled", payment_status: "failed" }).eq("id", bookingId);
    await admin.from("booking_slots").delete().eq("id", bookingId);
    await admin.rpc("release_unpaid_job_booking", { p_job: job.id });
    throw paymentError;
  }
}
