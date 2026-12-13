import { SMS_PACKS, cheapestPencePerCredit, formatGbp } from "@/lib/billingCatalogue";
import { EMAIL_PER_MONTH, JOB_BIDS_PER_MONTH, PAID_PLAN_TRIAL_MONTHS, PLANS, annualMonthsFree, planName } from "@/lib/plans";
import { JOB_LIFETIME_DAYS } from "@/lib/jobs";
import type { PricingCard } from "@/components/PlanCard";
import type { TFunction, Vars } from "@/lib/i18n/t";
import type { marketingMessages } from "@/lib/i18n/messages/marketing";

// Promotion prices as advertised. platformPricing.ts is server-only (it reads
// platform_config), so these mirror DEFAULT_PLATFORM_PRICING; live surfaces
// that must always be exact (OffersManager, checkout) read /api/pricing/boosts.
const OFFER_BOOST_PRICE = "£5";
const EMAIL_BLAST_PRICE = "£50";
const OFFER_BOOST_DAYS = 7;

/**
 * Public pricing copy, derived from src/lib/plans.ts so the marketing pages
 * can never advertise a limit the server does not enforce.
 *
 * This has drifted badly before (deleted tiers still listed, an £8/seat
 * charge, commission rates the code did not charge). Every number below is
 * computed, and every translated sentence takes them as PLACEHOLDERS - see
 * src/lib/i18n/messages/marketing.ts.
 *
 * NO COMMISSION (owner decision, 5 Dec 2026): there is no rate to advertise.
 * The same plans and GBP prices apply in every country, so there is one set
 * of cards and no market switch.
 */
const perMonth = (plan: keyof typeof PLANS) => formatGbp(PLANS[plan].monthlyMinor);
const perYear = (plan: keyof typeof PLANS) => formatGbp(PLANS[plan].annualMinor);

/** The marketing dictionary's `t`, so this module stays copy-free. */
export type MarketingT = TFunction<typeof marketingMessages.en>;

export const FREE_BOOKING_LIMIT = PLANS.free.bookingsPerMonth ?? 0;
export const FREE_STAFF_LIMIT = PLANS.free.staffLimit ?? 0;
export const SMALL_STAFF_LIMIT = PLANS.small.staffLimit ?? 0;
export const SMALL_MONTHLY = perMonth("small");
export const SMALL_ANNUAL = perYear("small");
export const BIG_MONTHLY = perMonth("big");
export const BIG_ANNUAL = perYear("big");
export const SMALL_MONTHS_FREE = annualMonthsFree("small");
export const BIG_MONTHS_FREE = annualMonthsFree("big");

/**
 * Every plan number the marketing copy can mention, in one bag.
 *
 * Call sites spread this into `t(...)` so a sentence that names two plans and
 * three rates needs no per-page arithmetic. Unused tokens are simply left
 * un-substituted by the interpolator, so passing the whole bag is safe.
 */
// Plan NAMES are deliberately absent: {freePlan}, {smallPlan} and {bigPlan}
// are filled in by the translation runtime in the reader's language (see
// PLAN_NAMES in src/lib/plans.ts), so they must not be pinned to English here.
export const PLAN_VARS: Vars = {
  freeBookings: FREE_BOOKING_LIMIT,
  freeStaff: FREE_STAFF_LIMIT,
  smallMonthly: SMALL_MONTHLY,
  smallAnnual: SMALL_ANNUAL,
  smallMonths: SMALL_MONTHS_FREE,
  smallStaff: SMALL_STAFF_LIMIT,
  smallOffers: PLANS.small.offersPerMonth ?? 0,
  smallOfferDays: PLANS.small.offerMaxDays,
  smallDays: PLANS.small.offerMaxDays,
  bigMonthly: BIG_MONTHLY,
  bigAnnual: BIG_ANNUAL,
  bigMonths: BIG_MONTHS_FREE,
  bigOfferDays: PLANS.big.offerMaxDays,
  bigDays: PLANS.big.offerMaxDays,
  // The free trial on a business's first Silver/Gold plan.
  trialMonths: PAID_PLAN_TRIAL_MONTHS,
  boostDays: OFFER_BOOST_DAYS,
  // Customer job requests: quotes per month on Small (Big is unlimited, Free
  // has none) and how long a job stays open.
  smallBids: JOB_BIDS_PER_MONTH.small,
  jobDays: JOB_LIFETIME_DAYS,
};

/** The three cards on /pricing and the preview strip on /business. */
/**
 * The highlighted "Customer job requests" line on each card, read from
 * JOB_BIDS_PER_MONTH so the card can never promise quotes the server refuses.
 */
export function jobRequestsFeature(t: MarketingT, plan: keyof typeof PLANS): NonNullable<PricingCard["featured"]> {
  const limit = JOB_BIDS_PER_MONTH[plan];
  const badge = t("pricing.jobs.badge");
  if (limit === 0) return { text: t("pricing.jobs.free"), included: false, badge };
  if (limit === null) return { text: t("pricing.jobs.big"), included: true, badge };
  return { text: t("pricing.jobs.small", { count: limit }), included: true, badge };
}

/** The value cell of the comparison table's highlighted job-requests row. */
function jobRequestsCell(t: MarketingT, plan: keyof typeof PLANS, none: string): string {
  const limit = JOB_BIDS_PER_MONTH[plan];
  if (limit === 0) return none;
  if (limit === null) return t("pricing.value.jobsUnlimited");
  return t("pricing.value.jobsSmall", { count: limit });
}

export function businessPricingCards(t: MarketingT, locale: string): PricingCard[] {
  return [
    {
      planId: "free",
      name: planName("free", locale),
      nameNote: t("pricing.card.free.nameNote"),
      price: formatGbp(PLANS.free.monthlyMinor),
      priceSuffix: t("pricing.suffix.forever"),
      tagline: t("pricing.card.free.tagline"),
      featured: jobRequestsFeature(t, "free"),
      highlights: [
        t("pricing.card.free.h1", { count: FREE_BOOKING_LIMIT }),
        t("pricing.card.free.h2", { count: FREE_STAFF_LIMIT }),
        t("pricing.card.free.h3"),
        t("pricing.card.free.h4"),
        t("pricing.card.free.h5"),
        t("pricing.card.free.h6"),
        t("pricing.card.free.h7"),
        t("pricing.card.free.h8"),
      ],
    },
    {
      planId: "small",
      name: planName("small", locale),
      price: SMALL_MONTHLY,
      priceSuffix: t("pricing.suffix.perMonth"),
      tagline: t("pricing.card.small.tagline", { annual: SMALL_ANNUAL, months: SMALL_MONTHS_FREE, trialMonths: PAID_PLAN_TRIAL_MONTHS }),
      mostPopular: true,
      featured: jobRequestsFeature(t, "small"),
      highlights: [
        t("pricing.card.small.h1"),
        t("pricing.card.small.h2"),
        t("pricing.card.small.h3", { count: SMALL_STAFF_LIMIT }),
        t("pricing.card.small.h4"),
        t("pricing.card.small.h5"),
        t("pricing.card.small.h6", {
          count: PLANS.small.offersPerMonth ?? 0,
          days: PLANS.small.offerMaxDays,
        }),
        t("pricing.card.small.h7"),
      ],
    },
    {
      planId: "big",
      name: planName("big", locale),
      price: BIG_MONTHLY,
      priceSuffix: t("pricing.suffix.perMonth"),
      tagline: t("pricing.card.big.tagline", { annual: BIG_ANNUAL, months: BIG_MONTHS_FREE, trialMonths: PAID_PLAN_TRIAL_MONTHS }),
      featured: jobRequestsFeature(t, "big"),
      highlights: [
        t("pricing.card.big.h1"),
        t("pricing.card.big.h2"),
        t("pricing.card.big.h3", { days: PLANS.big.offerMaxDays }),
        t("pricing.card.big.h4"),
        t("pricing.card.big.h6", { plan: planName("small", locale) }),
      ],
    },
  ];
}

export interface PricingRow {
  label: string;
  free: string;
  small: string;
  big: string;
  /** Drawn in brand gold with a "New" badge (customer job requests). */
  highlight?: { badge: string };
}

/** Rows for the "what does it cost" table on /pricing. */
export function pricingRows(t: MarketingT, locale: string = "en"): PricingRow[] {
  const count = (value: number) => new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-GB").format(value);
  const none = t("pricing.value.none");
  const included = t("pricing.value.included");
  const unlimited = t("pricing.value.unlimited");

  return [
    {
      label: t("pricing.row.monthly"),
      free: formatGbp(PLANS.free.monthlyMinor),
      small: SMALL_MONTHLY,
      big: BIG_MONTHLY,
    },
    {
      label: t("pricing.row.yearly"),
      free: formatGbp(PLANS.free.annualMinor),
      small: SMALL_ANNUAL,
      big: BIG_ANNUAL,
    },
    {
      // No commission on any plan (src/lib/onlineCharge.ts).
      label: t("pricing.row.commission"),
      free: t("pricing.value.noCommission"),
      small: t("pricing.value.noCommission"),
      big: t("pricing.value.noCommission"),
    },
    {
      label: t("pricing.row.jobs"),
      free: jobRequestsCell(t, "free", none),
      small: jobRequestsCell(t, "small", none),
      big: jobRequestsCell(t, "big", none),
      highlight: { badge: t("pricing.jobs.badge") },
    },
    { label: t("pricing.row.bookings"), free: String(FREE_BOOKING_LIMIT), small: unlimited, big: unlimited },
    {
      label: t("pricing.row.team"),
      free: String(FREE_STAFF_LIMIT),
      small: String(SMALL_STAFF_LIMIT),
      big: unlimited,
    },
    { label: t("pricing.row.listing"), free: included, small: included, big: included },
    { label: t("pricing.row.emails"), free: included, small: included, big: included },
    { label: t("pricing.row.cards"), free: included, small: included, big: included },
    {
      label: t("pricing.row.shop"),
      free: PLANS.free.store ? included : none,
      small: PLANS.small.store ? included : none,
      big: PLANS.big.store ? included : none,
    },
    {
      // The paid tiers include a fixed number of texts each month and only
      // charge for what goes beyond it, so a bare tick would undersell them.
      label: t("pricing.row.sms"),
      free: PLANS.free.sms ? included : none,
      small: PLANS.small.sms ? t("pricing.value.smsIncluded", { count: PLANS.small.smsPerMonth }) : none,
      big: PLANS.big.sms ? t("pricing.value.smsIncluded", { count: PLANS.big.smsPerMonth }) : none,
    },
    {
      // The CRM is on every plan; paid plans add free monthly emails (plans.ts EMAIL_PER_MONTH).
      label: t("pricing.row.crm"),
      free: included,
      small: EMAIL_PER_MONTH.small > 0 ? t("pricing.value.crmEmails", { count: count(EMAIL_PER_MONTH.small) }) : included,
      big: EMAIL_PER_MONTH.big > 0 ? t("pricing.value.crmEmails", { count: count(EMAIL_PER_MONTH.big) }) : included,
    },
    {
      label: t("pricing.row.offers"),
      free: none,
      small: t("pricing.value.offersSmall", {
        count: PLANS.small.offersPerMonth ?? 0,
        days: PLANS.small.offerMaxDays,
      }),
      big: t("pricing.value.offersBig", { days: PLANS.big.offerMaxDays }),
    },
    {
      label: t("pricing.row.featured"),
      free: PLANS.free.featuredOffers ? included : none,
      small: PLANS.small.featuredOffers ? included : none,
      big: PLANS.big.featuredOffers ? included : none,
    },
  ];
}

/**
 * Extras anyone can buy on top of their plan.
 *
 * Deliberately short. The £8/month staff seat and the £7 seven-day offer
 * listing fee used to sit here; both are gone - seats and offers are part of
 * the plan now (see PLANS.staffLimit and PLANS.offersPerMonth), so charging for
 * them again would double-bill. Only genuinely metered things belong here.
 */
export function addOnRows(t: MarketingT): { label: string; value: string }[] {
  return [
    {
      label: t("pricing.addon.sms.label"),
      value: t("pricing.addon.sms.value", { price: cheapestPencePerCredit().toFixed(1) }),
    },
    {
      label: t("pricing.addon.boost.label"),
      value: t("pricing.addon.boost.value", { price: OFFER_BOOST_PRICE, days: OFFER_BOOST_DAYS }),
    },
    {
      label: t("pricing.addon.email.label"),
      value: t("pricing.addon.email.value", { price: EMAIL_BLAST_PRICE }),
    },
  ];
}

export { SMS_PACKS };
