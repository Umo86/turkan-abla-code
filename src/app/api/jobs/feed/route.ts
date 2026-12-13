import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { publicErrorMessage } from "@/lib/publicError";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { JOB_BIDS_PER_MONTH } from "@/lib/plans";
import { bidsRemaining, canSeeJobs, jobMatchesBusiness, londonToday, passesDateFilter, toFeedDateFilter } from "@/lib/jobs";
import { JOB_FEED_COLUMNS, bidCountsFor, bidsUsedThisMonth, loadBidderContext, ownBidView, publicJobView } from "@/lib/jobsServer";

/**
 * The dashboard Jobs tab: open jobs that match the CALLER's business (same
 * country and city, a category it has an active service in, mobile visits for
 * at-home jobs), newest first, with the bid count and the caller's own bid.
 *
 * Business OWNERS on Small or Big only (canSeeJobs). Staff and customers get
 * 403; any other business gets `{ access: "locked" }` and NOT ONE job row is
 * read - no content, no count. No customer field is ever selected
 * (JOB_FEED_COLUMNS has no customer_id), and other businesses' bids are only
 * counted, never returned.
 */
export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(jobsMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    if (user.role !== "business") {
      return NextResponse.json({ error: t("jobs.api.ownerOnly") }, { status: 403 });
    }
    await enforceDurableRateLimit(`jobs-feed:${user.uid}`, 240, 60 * 60 * 1000);
    const admin = getSupabaseAdmin();
    const context = await loadBidderContext(admin, user.uid);
    if (!context || !canSeeJobs(context.tier)) {
      return NextResponse.json({ access: "locked", plan: context?.plan ?? "free", country: context?.country ?? "GB", smallLimit: JOB_BIDS_PER_MONTH.small });
    }

    const params = new URL(request.url).searchParams;
    const categoryFilter = params.get("service") || "";
    const dateFilter = toFeedDateFilter(params.get("date"));
    const today = londonToday();
    const used = await bidsUsedThisMonth(admin, user.uid);
    const allowance = { limit: context.limit, used, remaining: bidsRemaining(context.limit, used) };

    const base = {
      access: "open" as const,
      published: context.published,
      hasCity: context.city !== "",
      categories: context.categories,
      services: context.services.filter((s) => s.durationMins > 0).map((s) => ({ id: s.id, name: s.name, category: s.category, priceMinor: s.priceMinor })),
      currency: context.currency,
      allowance,
    };
    if (!context.city || context.categories.length === 0) return NextResponse.json({ ...base, jobs: [] });

    const { data, error } = await admin
      .from("job_posts")
      .select(JOB_FEED_COLUMNS)
      .eq("country", context.country)
      .eq("status", "open")
      // A job from a customer who has not confirmed her email yet is held
      // (UNVERIFIED_JOB_VISIBILITY = "hold"): never in a business feed.
      .eq("held", false)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) throw new Error(error.message);

    const matching = ((data ?? []) as Record<string, unknown>[])
      .filter((job) => jobMatchesBusiness(job, context))
      .filter((job) => !categoryFilter || job.category === categoryFilter)
      .filter((job) => passesDateFilter(job, dateFilter, today))
      .slice(0, 100);
    const ids = matching.map((job) => String(job.id));
    const counts = await bidCountsFor(admin, ids);
    const own = new Map<string, Record<string, unknown>>();
    if (ids.length > 0) {
      const { data: mine, error: mineError } = await admin.from("job_bids").select("*").eq("business_id", user.uid).in("job_id", ids);
      if (mineError) throw new Error(mineError.message);
      for (const bid of (mine ?? []) as Record<string, unknown>[]) own.set(String(bid.job_id), bid);
    }

    return NextResponse.json({
      ...base,
      jobs: matching.map((job) => {
        const mine = own.get(String(job.id));
        return { ...publicJobView(job), bidCount: counts.get(String(job.id)) ?? 0, myBid: mine ? ownBidView(mine, job) : null };
      }),
    });
  } catch (error: unknown) {
    console.error("jobs feed error:", error);
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.loadFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}
