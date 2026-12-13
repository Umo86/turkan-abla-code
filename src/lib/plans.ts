/**
 * The subscription tiers, and every limit that follows from them.
 *
 * ONE source of truth. The pricing page, the upgrade banner, the booking
 * quota and the staff cap all read from here, so the page can never advertise
 * a limit the server does not enforce.
 *
 * BUSINESS MODEL (owner decision, 5 Dec 2026): Turkan Abla earns from the
 * software and services it sells to businesses - these plans - and NEVER from
 * their customers. There is no commission on any booking, order or voucher,
 * anywhere. The same three plans, at the same GBP prices, apply in every
 * country in the world; there is no country-specific price.
 *
 * Deliberately dependency-free: `node --test` type-strips these modules and
 * cannot resolve `@/` aliases, so a top-level import here would make the file
 * untestable (same rule as availability.ts and onlineCharge.ts).
 */

export type PlanId = "free" | "small" | "big";
export type PlanInterval = "monthly" | "annual";
/** New or returning AT THIS BUSINESS - resolved by resolve_customer_tier. */
export type CustomerTier = "new" | "repeat";

export const PLAN_IDS: PlanId[] = ["free", "small", "big"];

/**
 * The plans' DISPLAY names - the ONE place they are written.
 *
 * Owner decision 2026-11: Free -> Bronze, Small business -> Silver, Big
 * business -> Gold. Only the label changed: the ids ("free" | "small" |
 * "big"), the database values, the STRIPE_PRICE_SMALL_* / STRIPE_PRICE_BIG_*
 * env names and every price, rate and limit below are untouched. Bronze is
 * still the free plan.
 *
 * Every surface reads these: `PLANS[id].name` (English), `planName(id, locale)`
 * in components, and the `{freePlan}` / `{smallPlan}` / `{bigPlan}` tokens,
 * which the translation runtime (src/lib/i18n/t.ts) fills in for EVERY
 * dictionary in the reader's language - so a sentence never types a plan name.
 * Turkish is translated and capitalised as Turkish ("Altın", dotless ı), so
 * never render these through CSS `uppercase` without `lang` set to the locale.
 *
 * Keyed by locale code rather than importing Locale from i18n/config.ts: this
 * file stays dependency-free (see the note at the top).
 */
export type PlanNameLocale = "en" | "tr";

export const PLAN_NAMES: Record<PlanNameLocale, Record<PlanId, string>> = {
  en: { free: "Bronze", small: "Silver", big: "Gold" },
  tr: { free: "Bronz", small: "Gümüş", big: "Altın" },
};

/** A plan's display name in the reader's language. Unknown ids read as Bronze (free). */
export function planName(plan: PlanId | string | null | undefined, locale: string = "en"): string {
  const id: PlanId = plan === "small" || plan === "big" ? plan : "free";
  return PLAN_NAMES[locale === "tr" ? "tr" : "en"][id];
}

/**
 * The plan-name interpolation tokens, `{freePlan}` `{smallPlan}` `{bigPlan}`.
 * The translation runtime supplies these to every message by default.
 */
export function planNameVars(locale: string = "en"): { freePlan: string; smallPlan: string; bigPlan: string } {
  return {
    freePlan: planName("free", locale),
    smallPlan: planName("small", locale),
    bigPlan: planName("big", locale),
  };
}

export interface PlanDefinition {
  id: PlanId;
  /** English display name, from PLAN_NAMES. Use planName(id, locale) on screen. */
  name: string;
  /** Monthly price in minor units. Free is 0. */
  monthlyMinor: number;
  /** Annual price in minor units - cheaper than 12x monthly. */
  annualMinor: number;
  /** Bookings allowed per calendar month, or null for unlimited. */
  bookingsPerMonth: number | null;
  /** Team members allowed INCLUDING the owner, or null for unlimited. */
  staffLimit: number | null;
  /** Can sell physical products / gift cards through the storefront. */
  store: boolean;
  /** SMS appointment reminders (gated here; sending is still switched off). */
  sms: boolean;
  /**
   * Text reminders INCLUDED each calendar month, spent before any prepaid
   * credit. Zero on a plan without SMS. Does not roll over - it is counted
   * from the ledger, never stored, so there is no monthly reset to run.
   */
  smsPerMonth: number;
  /** Special offers allowed per calendar month, 0 = none, null = unlimited. */
  offersPerMonth: number | null;
  /** Longest an offer may run, in days. 0 when offers are not allowed. */
  offerMaxDays: number;
  /** May pin an offer to the top of the deals page. */
  featuredOffers: boolean;
  /**
   * May advertise "pay the balance in cash at your appointment" on services
   * that take a card deposit. The deposit itself is available on every plan
   * (it is just an online payment); the cash-balance OPTION is the paid perk.
   */
  cashBalance: boolean;
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: PLAN_NAMES.en.free,
    monthlyMinor: 0,
    annualMinor: 0,
    bookingsPerMonth: 50,
    staffLimit: 5,
    store: false,
    sms: false,
    smsPerMonth: 0,
    offersPerMonth: 0,
    offerMaxDays: 0,
    featuredOffers: false,
    cashBalance: false,
  },
  small: {
    id: "small",
    name: PLAN_NAMES.en.small,
    monthlyMinor: 2000,
    annualMinor: 20000,
    bookingsPerMonth: null,
    staffLimit: 5,
    store: true,
    sms: true,
    smsPerMonth: 50,
    offersPerMonth: 5,
    offerMaxDays: 7,
    featuredOffers: false,
    cashBalance: true,
  },
  big: {
    id: "big",
    name: PLAN_NAMES.en.big,
    monthlyMinor: 3500,
    annualMinor: 30000,
    bookingsPerMonth: null,
    staffLimit: null,
    store: true,
    sms: true,
    smsPerMonth: 100,
    offersPerMonth: null,
    offerMaxDays: 30,
    featuredOffers: true,
    cashBalance: true,
  },
};

/**
 * Customer job requests ("Post a job"): quotes (bids) a business may send per
 * calendar month (Europe/London). null = unlimited, 0 = NO ACCESS - the
 * business sees no job content at all, only a locked upgrade card.
 *
 * Owner decision 2026-11: Silver and Gold only - in every country.
 * The ONE place to change these: every jobs route asks canSeeJobs() in
 * src/lib/jobs.ts, the server passes the number into place_job_bid (migration
 * 0037), the dashboard shows "x of N bids left", and the pricing page reads it.
 */
export const JOB_BIDS_PER_MONTH = {
  free: 0,
  small: 10,
  big: null,
} as const satisfies Record<PlanId, number | null>;

/**
 * CRM marketing emails INCLUDED each calendar month (Europe/London), spent
 * before any prepaid email credit. Does not roll over - counted from the
 * email credit ledger, never stored (migration 0038, email_allowance_used).
 *
 * Owner decision 2026-11: every account type gets the full CRM and pays per
 * message; Silver includes 500 a month, Gold 2,000, Bronze none. The ONE
 * place to change these: the server passes the number into crm_fund, and the
 * Credits page and pricing page read it.
 */
export const EMAIL_PER_MONTH = {
  free: 0,
  small: 500,
  big: 2000,
} as const satisfies Record<PlanId, number>;

/** Included CRM emails a month for this plan. */
export function emailAllowance(plan: PlanId | string): number {
  return EMAIL_PER_MONTH[toPlanId(plan)];
}

/** Included CRM emails still unspent this month. Never negative. */
export function emailAllowanceRemaining(plan: PlanId | string, usedThisMonth: number): number {
  const used = Number.isFinite(usedThisMonth) ? Math.max(0, usedThisMonth) : 0;
  return Math.max(0, emailAllowance(plan) - used);
}

/**
 * Free trial on the paid plans (owner decision, 5 Dec 2026): the first
 * Silver or Gold subscription a business starts is free for two calendar
 * months, then billed at the plan price. Read by startPlanCheckout
 * (subscriptionsServer.ts) and every page that advertises the trial.
 */
export const PAID_PLAN_TRIAL_MONTHS = 2;

/**
 * When a trial that starts at `startMs` ends, in unix SECONDS (Stripe's
 * unit): the same day-of-month two calendar months later, clamped to the
 * month's last day (31 Dec -> 28/29 Feb), at the same UTC time of day.
 */
export function trialEndUnix(startMs: number, months: number = PAID_PLAN_TRIAL_MONTHS): number {
  const start = new Date(startMs);
  const targetMonthIndex = start.getUTCMonth() + months;
  const year = start.getUTCFullYear() + Math.floor(targetMonthIndex / 12);
  const month = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(start.getUTCDate(), lastDay);
  const end = Date.UTC(year, month, day, start.getUTCHours(), start.getUTCMinutes(), start.getUTCSeconds());
  return Math.floor(end / 1000);
}

/** Anything unrecognised is treated as Free - never as a paid plan. */
export function toPlanId(value: unknown): PlanId {
  return value === "small" || value === "big" ? value : "free";
}

export function planOf(plan: PlanId | string | null | undefined): PlanDefinition {
  return PLANS[toPlanId(plan)];
}

export function priceMinorFor(plan: PlanId, interval: PlanInterval): number {
  const def = planOf(plan);
  return interval === "annual" ? def.annualMinor : def.monthlyMinor;
}

/** Months effectively free on the annual price, for marketing copy. */
export function annualMonthsFree(plan: PlanId): number {
  const def = planOf(plan);
  if (def.monthlyMinor <= 0) return 0;
  return Math.round((def.monthlyMinor * 12 - def.annualMinor) / def.monthlyMinor);
}

// ---------------------------------------------------------------------------
// Entitlement predicates. Every gate in the app should ask one of these
// rather than comparing plan ids inline, so a plan change is one edit here.
// ---------------------------------------------------------------------------

export function bookingLimit(plan: PlanId | string): number | null {
  return planOf(plan).bookingsPerMonth;
}

/** Would this booking exceed the plan's monthly allowance? */
export function isOverBookingLimit(plan: PlanId | string, bookingsThisMonth: number): boolean {
  const limit = bookingLimit(plan);
  return limit !== null && bookingsThisMonth >= limit;
}

export function staffLimit(plan: PlanId | string): number | null {
  return planOf(plan).staffLimit;
}

/** Would adding one more team member exceed the plan? */
export function isOverStaffLimit(plan: PlanId | string, currentSeats: number): boolean {
  const limit = staffLimit(plan);
  return limit !== null && currentSeats >= limit;
}

export function canUseStore(plan: PlanId | string): boolean {
  return planOf(plan).store;
}

export function canUseSms(plan: PlanId | string): boolean {
  return planOf(plan).sms;
}

/**
 * Texts included with the plan each calendar month. Spent BEFORE prepaid
 * credits, so nobody burns money they paid for while free messages sit unused.
 *
 * The server passes this number into consume_sms_allowance_or_credit, which is
 * why the database holds no allowance constant of its own: change it here and
 * the next send obeys the new figure.
 */
export function smsAllowance(plan: PlanId | string): number {
  return planOf(plan).smsPerMonth;
}

/** Included texts still unspent this month. Never negative. */
export function smsAllowanceRemaining(plan: PlanId | string, usedThisMonth: number): number {
  const used = Number.isFinite(usedThisMonth) ? Math.max(0, usedThisMonth) : 0;
  return Math.max(0, smsAllowance(plan) - used);
}

export function canCreateOffers(plan: PlanId | string): boolean {
  const quota = planOf(plan).offersPerMonth;
  return quota === null || quota > 0;
}

/** The cheapest plan that includes special offers - what a locked offers tab names (QA H7). */
export function firstPlanWithOffers(): PlanId | null {
  for (const id of ["free", "small", "big"] as PlanId[]) if (canCreateOffers(id)) return id;
  return null;
}

export function offerQuota(plan: PlanId | string): number | null {
  return planOf(plan).offersPerMonth;
}

export function isOverOfferQuota(plan: PlanId | string, offersThisMonth: number): boolean {
  const quota = offerQuota(plan);
  if (quota === null) return false;
  return offersThisMonth >= quota;
}

export function offerMaxDays(plan: PlanId | string): number {
  return planOf(plan).offerMaxDays;
}

/** Clamps a requested offer length to what the plan allows. */
export function clampOfferDays(plan: PlanId | string, requestedDays: number): number {
  const max = offerMaxDays(plan);
  if (max <= 0) return 0;
  if (!Number.isFinite(requestedDays) || requestedDays < 1) return max;
  return Math.min(Math.floor(requestedDays), max);
}

export function canFeatureOffers(plan: PlanId | string): boolean {
  return planOf(plan).featuredOffers;
}

/** "Deposit by card, balance in cash at the appointment" - the paid-plan perk. */
export function canTakeCashBalance(plan: PlanId | string): boolean {
  return planOf(plan).cashBalance;
}

/** The next tier up, or null at the top. Drives every upgrade prompt. */
export function nextPlanUp(plan: PlanId | string): PlanId | null {
  const id = toPlanId(plan);
  if (id === "free") return "small";
  if (id === "small") return "big";
  return null;
}
