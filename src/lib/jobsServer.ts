import "server-only";

import React from "react";
import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { normalizeCountry, currencyForCountry, type SupportedCurrency } from "@/lib/markets";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { resolveBookableStaff } from "@/lib/bookingServer";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { LifecycleEmail } from "@/emails/LifecycleEmail";
import { DEFAULT_LOCALE, toLocale, type Locale } from "@/lib/i18n/config";
import { makeT } from "@/lib/i18n/t";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import type { PlanId } from "@/lib/plans";
import { isKeepConfirmPending } from "@/lib/keepConfirmGate";
import {
  bidDisplayStatus,
  canSeeJobs,
  countsAsLiveBid,
  jobBidLimit,
  jobBidTier,
  jobDailyCap,
  jobDisplayStatus,
  JOB_POST_WINDOW_MS,
  JOB_POSTS_PER_DAY,
  type JobBidTier,
} from "@/lib/jobs";

/**
 * Database-backed helpers for /api/jobs/**. Pure rules live in src/lib/jobs.ts.
 *
 * PRIVACY: nothing built here for a business carries the customer's id, name,
 * email or phone. Businesses get the job (service, description, when, city,
 * area, budget, photos) and the bid COUNT; only after the customer accepts do
 * the normal booking details apply.
 */

type AdminClient = ReturnType<typeof getSupabaseAdmin>;

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com";

/** One-way folder name for a customer's job photos, so a photo URL never carries their id. */
export function jobPhotoFolder(uid: string): string {
  return createHash("sha256").update(`job-photos:${uid}`).digest("hex").slice(0, 32);
}

export interface BidderService {
  id: string;
  name: string;
  category: string;
  durationMins: number;
  priceMinor: number;
  currency: string;
  staffIds: string[];
  extra: Record<string, unknown>;
}

export interface BidderContext {
  businessId: string;
  businessName: string;
  country: string;
  city: string;
  mobile: boolean;
  published: boolean;
  plan: PlanId;
  tier: JobBidTier | null;
  /** null = unlimited. 0 = no access to jobs at all. */
  limit: number | null;
  currency: SupportedCurrency;
  services: BidderService[];
  categories: string[];
}

/**
 * Everything the feed and the bid route need about the CALLER's business. The
 * id is always the verified uid - never a request parameter.
 */
export async function loadBidderContext(admin: AdminClient, businessId: string): Promise<BidderContext | null> {
  const { data: business, error } = await admin
    .from("businesses")
    .select("id, business_name, company_name, slug, listing_status, trust_state, matching_profile, borough, extra")
    .eq("id", businessId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!business) return null;
  const profile = ((business.matching_profile ?? {}) as Record<string, unknown>);
  const country = normalizeCountry(profile.country);
  const plan = await resolveBusinessPlan(businessId);
  const tier = jobBidTier({ plan });

  let services: BidderService[] = [];
  if (canSeeJobs(tier)) {
    const { data: rows, error: servicesError } = await admin
      .from("services")
      .select("id, name, category, duration_minutes, price_minor, currency, staff_ids, extra, active")
      .eq("business_id", businessId)
      .eq("active", true);
    if (servicesError) throw new Error(servicesError.message);
    services = ((rows ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      name: String(row.name || ""),
      category: String(row.category || ""),
      durationMins: Number(row.duration_minutes) || 0,
      priceMinor: Number(row.price_minor) || 0,
      currency: String(row.currency || "GBP").toUpperCase(),
      staffIds: Array.isArray(row.staff_ids) ? (row.staff_ids as unknown[]).map(String) : [],
      extra: (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>,
    }));
  }
  const deliveryModes = Array.isArray(profile.deliveryModes) ? (profile.deliveryModes as unknown[]).map(String) : [];
  return {
    businessId,
    businessName: String(business.business_name || business.company_name || ""),
    country,
    city: String(profile.city || business.borough || "").trim(),
    mobile: deliveryModes.includes("mobile"),
    published: isPublishedBusinessRow(business as Record<string, unknown>),
    plan,
    tier,
    limit: jobBidLimit(tier),
    currency: currencyForCountry(country),
    services,
    categories: [...new Set(services.filter((s) => s.durationMins > 0).map((s) => s.category).filter(Boolean))],
  };
}

export async function bidsUsedThisMonth(admin: AdminClient, businessId: string): Promise<number> {
  const { data, error } = await admin.rpc("job_bids_used_this_month", { p_business: businessId });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/**
 * Who a job booking is assigned to: the service's first assigned team member
 * when they are still bookable, otherwise the owner (a business always books
 * against its own id when solo).
 */
export async function bookingStaffFor(
  admin: AdminClient,
  businessId: string,
  businessName: string,
  staffIds: string[],
): Promise<{ id: string; name: string }> {
  for (const staffId of staffIds.slice(0, 5)) {
    const resolved = await resolveBookableStaff(admin, businessId, staffId, businessName);
    if (resolved.ok) return { id: staffId, name: resolved.name };
  }
  const owner = await resolveBookableStaff(admin, businessId, businessId, businessName);
  return { id: businessId, name: owner.ok ? owner.name : businessName.slice(0, 120) };
}

const JOB_PUBLIC_COLUMNS =
  "id, category, description, country, city, area, location_type, wanted_date, time_of_day, flexible, currency, budget_min_minor, budget_max_minor, photos, status, expires_at, created_at, held, poster_unverified";

export const JOB_OWNER_COLUMNS = `${JOB_PUBLIC_COLUMNS}, customer_id, accepted_bid_id, booking_id, closed_at`;
export const JOB_FEED_COLUMNS = JOB_PUBLIC_COLUMNS;

function dateOnly(value: unknown): string | null {
  const text = typeof value === "string" ? value.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function photoList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((url): url is string => typeof url === "string").slice(0, 3) : [];
}

/** The job as any viewer may see it - NO customer fields. */
export function publicJobView(row: Record<string, unknown>, now: number = Date.now()) {
  return {
    id: String(row.id),
    category: String(row.category || ""),
    description: String(row.description || ""),
    country: String(row.country || ""),
    city: String(row.city || ""),
    area: row.area ? String(row.area) : null,
    locationType: row.location_type === "home" ? ("home" as const) : ("salon" as const),
    wantedDate: dateOnly(row.wanted_date),
    timeOfDay: String(row.time_of_day || "any"),
    flexible: row.flexible === true,
    currency: String(row.currency || "GBP"),
    budgetMinMinor: row.budget_min_minor === null || row.budget_min_minor === undefined ? null : Number(row.budget_min_minor),
    budgetMaxMinor: row.budget_max_minor === null || row.budget_max_minor === undefined ? null : Number(row.budget_max_minor),
    photos: photoList(row.photos),
    status: jobDisplayStatus(row, now),
    expiresAt: String(row.expires_at || ""),
    createdAt: String(row.created_at || ""),
    // Verify later (migration 0043). `held`: the poster has not confirmed her
    // email yet, so it is not shown to businesses. `emailUnconfirmed`: the
    // small mark businesses see in "show_marked" mode. Neither says WHO.
    held: row.held === true,
    emailUnconfirmed: row.poster_unverified === true,
  };
}

export type PublicJobView = ReturnType<typeof publicJobView>;

/** A bid as its OWN business sees it. */
export function ownBidView(bid: Record<string, unknown>, job: Record<string, unknown>, now: number = Date.now()) {
  return {
    id: String(bid.id),
    jobId: String(bid.job_id),
    serviceId: bid.service_id ? String(bid.service_id) : null,
    priceMinor: Number(bid.price_minor) || 0,
    currency: String(bid.currency || "GBP"),
    date: dateOnly(bid.proposed_date) ?? "",
    time: String(bid.proposed_time || ""),
    message: String(bid.message || ""),
    status: bidDisplayStatus(bid, job, now),
    bookingId: bid.status === "accepted" && bid.booking_id ? String(bid.booking_id) : null,
    createdAt: String(bid.created_at || ""),
  };
}

export type OwnBidView = ReturnType<typeof ownBidView>;

/** Live (non-withdrawn) bid counts per job. */
export async function bidCountsFor(admin: AdminClient, jobIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (jobIds.length === 0) return counts;
  const { data, error } = await admin.from("job_bids").select("job_id, status").in("job_id", jobIds);
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    if (!countsAsLiveBid(row)) continue;
    const id = String(row.job_id);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/**
 * A job whose accepted booking was cancelled because its deposit was never
 * paid goes back to open (release_unpaid_job_booking, migration 0037). Run
 * lazily whenever the customer's jobs are read. Returns the ids released.
 */
export async function releaseUnpaidJobBookings(admin: AdminClient, jobs: Record<string, unknown>[]): Promise<Set<string>> {
  const released = new Set<string>();
  const booked = jobs.filter((job) => job.status === "booked");
  if (booked.length === 0) return released;
  const bookingIds = booked.map((job) => job.booking_id).filter((id): id is string => typeof id === "string");
  const unpaid = new Set<string>();
  if (bookingIds.length > 0) {
    const { data } = await admin.from("bookings").select("id, status, payment_status").in("id", bookingIds);
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      if (row.status === "cancelled" && row.payment_status === "failed") unpaid.add(String(row.id));
    }
  }
  for (const job of booked) {
    const missing = !job.booking_id;
    if (!missing && !unpaid.has(String(job.booking_id))) continue;
    const { data } = await admin.rpc("release_unpaid_job_booking", { p_job: job.id });
    if (data === true) released.add(String(job.id));
  }
  return released;
}

/**
 * Emails the customer that a NEW bid arrived. Best-effort and quiet: skipped
 * on a local run with contact verification bypassed (the preview-safe switch
 * every booking email honours), and at most one email per job every 3 hours,
 * so ten bids in an evening send one email, not ten. Never throws.
 */
export async function notifyCustomerOfNewBid(admin: AdminClient, job: Record<string, unknown>, businessName: string): Promise<void> {
  try {
    if (isLocalContactVerificationBypassEnabled()) return;
    if (!process.env.RESEND_API_KEY) return;
    const jobId = String(job.id || "");
    const customerId = String(job.customer_id || "");
    if (!jobId || !customerId) return;
    try {
      await enforceDurableRateLimit(`job-bid-email:${jobId}`, 1, 3 * 60 * 60 * 1000);
    } catch {
      return;
    }
    const { data: profile } = await admin.from("profiles").select("email, display_name, extra, email_verified").eq("id", customerId).maybeSingle();
    const email = String(profile?.email || "");
    if (!email) return;
    // Verify later: nothing but the verification email ever goes to an
    // address that has not been confirmed ("show_marked" jobs can get bids).
    if (profile?.email_verified !== true || job.poster_unverified === true) return;
    const extra = (profile?.extra && typeof profile.extra === "object" ? profile.extra : {}) as Record<string, unknown>;
    const locale: Locale = extra.locale ? toLocale(extra.locale) : DEFAULT_LOCALE;
    const t = makeT(jobsMessages, locale);
    const tHome = makeT(homeMessages, locale);
    const categoryKey = categoryLabelKey(String(job.category || ""));
    const service = categoryKey ? tHome(categoryKey) : String(job.category || "");
    // "Is this you?" still unanswered: the stored name may have been planted by
    // whoever pre-registered her address (keepConfirmGate) - greet neutrally.
    const nameUnconfirmed = await isKeepConfirmPending(admin, customerId);
    const name = (nameUnconfirmed ? "" : String(profile?.display_name || "").split(/\s+/)[0]) || t("jobs.email.defaultName");
    const business = businessName || "Turkan Abla";
    await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [email],
      subject: t("jobs.email.subject", { service }),
      react: React.createElement(LifecycleEmail, {
        locale,
        previewText: t("jobs.email.preview", { business, service }),
        heroImage: "vogue_booking_confirm.jpg",
        heroAlt: t("jobs.email.heroAlt"),
        eyebrow: t("jobs.email.eyebrow"),
        heading: t("jobs.email.heading"),
        subheading: t("jobs.email.subheading", { name }),
        greetingName: name,
        intro: t("jobs.email.intro", { business, service }),
        ctaLabel: t("jobs.email.cta"),
        ctaUrl: `${APP_URL}/customer/jobs/${encodeURIComponent(jobId)}`,
        outro: t("jobs.email.outro"),
      }),
    });
  } catch (error) {
    console.error("[jobs] new-bid email failed:", error instanceof Error ? error.message : error);
  }
}

/**
 * The customer's daily posting cap, counted from jobs she actually created
 * (QA C5). Shared by POST /api/jobs and the draft submit route, so a draft is
 * not a way round it.
 */
export async function checkJobDailyCap(admin: AdminClient, customerId: string, now: number = Date.now(), limit: number = JOB_POSTS_PER_DAY) {
  const { data, error } = await admin
    .from("job_posts")
    .select("created_at")
    .eq("customer_id", customerId)
    .gte("created_at", new Date(now - JOB_POST_WINDOW_MS).toISOString())
    .limit(50);
  if (error) throw new Error(error.message);
  return jobDailyCap(((data ?? []) as Record<string, unknown>[]).map((row) => Date.parse(String(row.created_at))), now, limit);
}

