import "server-only";

import { NextResponse } from "next/server";
import { clientIp, enforceDurableRateLimit } from "@/lib/serverAuth";
import { UNVERIFIED_LIMITS } from "@/lib/verifyLater";
import type { TFunction } from "@/lib/i18n/t";
import type { jobsMessages } from "@/lib/i18n/messages/jobs";
import { JOB_POSTS_PER_DAY, JOB_POST_ATTEMPTS_PER_HOUR, formatJobRetryAt } from "@/lib/jobs";

type T = TFunction<typeof jobsMessages.en>;

/**
 * Posting limits shared by POST /api/jobs and POST /api/jobs/draft/submit
 * (QA C5). The DAILY cap counts jobs actually created (checkJobDailyCap in
 * src/lib/jobsServer.ts) and is checked only after validation passes; this
 * limiter only counts raw attempts, generously, in a one-hour window.
 */
export async function jobPostAttemptLimit(uid: string, t: T): Promise<NextResponse | null> {
  try {
    await enforceDurableRateLimit(`job-post-attempt:${uid}`, JOB_POST_ATTEMPTS_PER_HOUR, 60 * 60 * 1000);
    return null;
  } catch (error) {
    if (error instanceof Error && /too many requests/i.test(error.message)) {
      return NextResponse.json({ error: t("jobs.api.tooManyAttempts"), code: "too_many_attempts" }, { status: 429, headers: { "Retry-After": "3600" } });
    }
    throw error;
  }
}

/**
 * The daily cap for this customer: jobs CREATED in the last 24 h (QA C5),
 * limited to JOB_POSTS_PER_DAY, or UNVERIFIED_LIMITS.jobPostsPerDay while her
 * email is not confirmed (verify later). One count, one limit: never both.
 */
export function jobDailyLimitFor(unverified: boolean): number {
  return unverified ? UNVERIFIED_LIMITS.jobPostsPerDay : JOB_POSTS_PER_DAY;
}

/**
 * Verify later: at most UNVERIFIED_LIMITS.jobPostsPerIpPerDay posts a day from
 * one IP across unverified accounts. Counted only for a post that has passed
 * validation and the per-account cap (the same point C5 counts at), so a
 * refused form costs no slot; job rows carry no IP, hence a durable counter.
 */
export async function jobPostUnverifiedIpLimit(request: Request, t: T): Promise<NextResponse | null> {
  try {
    await enforceDurableRateLimit(`job-post-unverified-ip:${clientIp(request)}`, UNVERIFIED_LIMITS.jobPostsPerIpPerDay, 24 * 60 * 60 * 1000);
    return null;
  } catch (error) {
    if (error instanceof Error && /too many requests/i.test(error.message)) {
      return NextResponse.json({ error: t("jobs.api.unverifiedIpLimit"), code: "daily_limit_ip" }, { status: 429, headers: { "Retry-After": String(24 * 60 * 60) } });
    }
    throw error;
  }
}

/** The 429 for the daily cap, saying when she can post again. */
export function jobDailyCapResponse(retryAtMs: number, t: T, locale: string, count: number = JOB_POSTS_PER_DAY): NextResponse {
  const seconds = Math.max(60, Math.ceil((retryAtMs - Date.now()) / 1000));
  return NextResponse.json(
    {
      error: t("jobs.api.dailyLimit", { count, when: formatJobRetryAt(retryAtMs, locale) }),
      code: "daily_limit",
      retryAt: new Date(retryAtMs).toISOString(),
    },
    { status: 429, headers: { "Retry-After": String(seconds) } }
  );
}
