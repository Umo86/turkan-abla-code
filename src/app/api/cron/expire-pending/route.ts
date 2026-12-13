import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isLocalDevEnvironment } from "@/lib/localEnvironment";
import { safeEqual } from "@/lib/serverAuth";
import { expireStalePendingBookings } from "@/lib/bookingServer";
import { cleanupExpiredJobDrafts } from "@/lib/jobDraftServer";
import { purgeExpiredRateLimits, retryPendingBlobCleanup, runUnverifiedCleanup } from "@/lib/verifyLaterServer";

// Releases deposit bookings whose payment was never completed (see
// expireStalePendingBookings), and marks expired customer jobs. Scheduled in vercel.json. The booking paths
// also sweep the business being booked, so a stale hold never blocks a slot
// for long even when this cron only runs daily (Vercel Hobby).
//
// Auth: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`.

export const dynamic = "force-dynamic";

function isAuthorized(request: Request): boolean {
  if (isLocalDevEnvironment()) return true;
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed in production if unconfigured
  const header = request.headers.get("authorization") || "";
  return safeEqual(header, `Bearer ${secret}`);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const admin = getSupabaseAdmin();
    const result = await expireStalePendingBookings(admin, { limit: 500 });
    // Customer jobs past their expiry (14 days, or the wanted day has gone).
    // Every read already treats them as expired (jobDisplayStatus); this just
    // makes the stored status agree.
    const { data: expiredJobs, error: jobsError } = await admin
      .from("job_posts")
      .update({ status: "expired", updated_at: new Date().toISOString() })
      .eq("status", "open")
      .lte("expires_at", new Date().toISOString())
      .select("id");
    if (jobsError) console.error("job expiry sweep failed:", jobsError.message);
    // Abandoned "Post a job" drafts (7 days after their last save) and their
    // photos. Its own try: a failure here must not fail the booking sweep.
    let jobDraftsRemoved = 0;
    try {
      jobDraftsRemoved = await cleanupExpiredJobDrafts(admin);
    } catch (draftError) {
      console.error("job draft cleanup failed:", draftError instanceof Error ? draftError.message : draftError);
    }
    // Verify later: customer accounts still unverified get ONE reminder
    // (day 2) and are removed with all their data on day 30, which frees
    // the address. Its own try, like the drafts.
    let unverified = { reminders: 0, removed: 0, failed: 0 };
    try {
      unverified = await runUnverifiedCleanup(admin);
    } catch (cleanupError) {
      console.error("unverified account cleanup failed:", cleanupError instanceof Error ? cleanupError.message : cleanupError);
    }
    // Photo folders an earlier clean-up could not finish (recorded, retried
    // here), and rate-limit counters long past their window (their ids are
    // hashes of keys that include email addresses). Each in its own try.
    let photoRetries = { retried: 0, done: 0 };
    try {
      photoRetries = await retryPendingBlobCleanup(admin);
    } catch (retryError) {
      console.error("photo clean-up retry failed:", retryError instanceof Error ? retryError.message : retryError);
    }
    let rateLimitsPurged = 0;
    try {
      rateLimitsPurged = await purgeExpiredRateLimits(admin);
    } catch (purgeError) {
      console.error("rate-limit purge failed:", purgeError instanceof Error ? purgeError.message : purgeError);
    }
    return NextResponse.json({ success: true, ...result, unverifiedReminders: unverified.reminders, unverifiedRemoved: unverified.removed, jobsExpired: Array.isArray(expiredJobs) ? expiredJobs.length : 0, jobDraftsRemoved, photoCleanupRetried: photoRetries.retried, photoCleanupDone: photoRetries.done, rateLimitsPurged });
  } catch (error: unknown) {
    console.error("expire-pending cron failed:", error);
    return NextResponse.json({ error: "Sweep failed." }, { status: 500 });
  }
}

export const POST = GET;
