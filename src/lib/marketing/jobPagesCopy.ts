// Numbers and routes for the two "Post a job" marketing pages:
//   /post-a-job                      (customers)
//   /business/features/customer-jobs (businesses)
//
// Every figure the copy mentions is computed here and passed to the
// dictionary (src/lib/i18n/messages/jobPages.ts) as a PLACEHOLDER, so the
// pages can never advertise a rate, price or quote allowance that the server
// does not apply. Reads only plans.ts and jobs.ts (the same modules the jobs
// routes enforce), with explicit ".ts" paths so tests/job-pages.test.mjs can
// load it under `node --test`.

import { JOB_BIDS_PER_MONTH, PLANS } from "../plans.ts";
import { JOB_LIFETIME_DAYS, JOB_MAX_PHOTOS as JOBS_MAX_PHOTOS, JOBS_ENABLED_COUNTRIES } from "../jobs.ts";

/** Fixed routes of the job-request feature. */
export const JOB_ROUTES = {
  customerPost: "/customer/jobs/new",
  customerJobs: "/customer/jobs",
  businessJobs: "/dashboard?tab=jobs",
  pricing: "/pricing",
  businessSignUp: "/business/start",
} as const;

/** The marketing pages themselves. */
export const JOB_PAGE_PATHS = {
  customer: "/post-a-job",
  business: "/business/features/customer-jobs",
} as const;

/**
 * Quote (bid) allowance per month, by plan, straight from JOB_BIDS_PER_MONTH
 * in plans.ts. null = unlimited, 0 = the plan does not see customer jobs at
 * all (owner rule 2026-11: Silver and Gold only - not Bronze, not the Turkey
 * membership, which these pages do not advertise).
 */
export const JOB_BID_LIMITS = {
  free: JOB_BIDS_PER_MONTH.free,
  small: JOB_BIDS_PER_MONTH.small,
  big: JOB_BIDS_PER_MONTH.big,
} as const;

/** A job closes this many days after it is posted (or once its date passes). */
export const JOB_OPEN_DAYS = JOB_LIFETIME_DAYS;

/** Most inspiration photos a customer can attach to a job. */
export const JOB_MAX_PHOTOS = JOBS_MAX_PHOTOS;

/** Countries where customers can post a job (every country since 5 Dec 2026). */
export const JOB_COUNTRIES = JOBS_ENABLED_COUNTRIES;

const gbp = (minor: number) => `£${minor % 100 === 0 ? minor / 100 : (minor / 100).toFixed(2)}`;

// No plan NAMES here: {freePlan} / {smallPlan} / {bigPlan} are filled in by the
// translation runtime in the reader's language (PLAN_NAMES in plans.ts).
export const JOB_VARS = {
  smallMonthly: gbp(PLANS.small.monthlyMinor),
  smallAnnual: gbp(PLANS.small.annualMinor),
  bigMonthly: gbp(PLANS.big.monthlyMinor),
  bigAnnual: gbp(PLANS.big.annualMinor),
  smallBids: JOB_BID_LIMITS.small,
  openDays: JOB_OPEN_DAYS,
  photos: JOB_MAX_PHOTOS,
};
