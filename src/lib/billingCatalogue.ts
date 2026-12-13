// What the platform sells ON TOP of a plan. Pure data + formatting - safe to
// import from server routes and client components alike.
//
// The plan is the product: src/lib/plans.ts holds every tier and limit, and
// STAFF SEATS AND OFFERS ARE INCLUDED IN IT. There was
// once an £8/month per-seat charge here; it is gone, because a plan that
// promises "5 team members" and then invoices per head is not one price.
//
// What is still metered, and therefore still lives here:
//
//   * SMS                                                   — prepaid credits
//   * Booking/transactional email                           — free, unmetered
//   * CRM marketing email                                   — prepaid credits
//   * Same-day payouts (legacy Express accounts only)       — a fee per payout
//
// EVERY fee here is charged in GBP, to businesses in every country - see
// src/lib/markets.ts. Only customer payments follow the
// business's own currency, and they go to the business in full: there is no
// commission on any booking (src/lib/onlineCharge.ts).

/**
 * Stripe Checkout `metadata.purpose` for a credit-pack purchase.
 *
 * Lives here rather than in the route file because Next.js route modules may
 * only export HTTP method handlers and a fixed set of config keys — exporting
 * anything else fails the build's route type check.
 */
export const SMS_CREDITS_PURPOSE = "sms_credits";

/**
 * The owner's own seat, which has no business_seats row of its own.
 *
 * Every seat costs nothing - the plan's staffLimit decides how many a business
 * may have (see plans.ts). This constant exists purely so team-size arithmetic
 * counts the owner, who is a team member without a seat row.
 */
export const OWNER_SEAT = 1;

/**
 * Legacy Stripe metadata purpose of the old Turkey membership (a flat monthly
 * fee, retired 5 Dec 2026 - Turkey is on the same Bronze / Silver / Gold
 * plans as everywhere else). Nothing new is ever created with it; it is kept
 * only so the webhook still recognises - and mirrors the status of - the
 * memberships that were live when it was retired (subscriptionsServer.ts).
 */
export const TR_BASE_SUBSCRIPTION_PURPOSE = "tr_base_subscription";

/**
 * What a retired Turkey membership was billed at (GBP pence), for the admin
 * revenue estimate ONLY while such subscriptions are still live. Nothing is
 * sold at this price any more.
 */
export const LEGACY_TR_MEMBERSHIP_MONTHLY_MINOR = 4000;

export interface SmsPack {
  id: SmsPackId;
  credits: number;
  priceMinor: number;
  /** Env var holding the Stripe Price id for this pack. */
  envVar: string;
  /**
   * The Stripe product name. This is DATA, not display copy: it is sent as
   * `product_data.name` from /api/billing/sms-credits and lands on the vendor's
   * card statement and invoice, so it stays English. On-screen labels come from
   * SMS_PACK_LABEL_KEYS below.
   */
  label: string;
}

export type SmsPackId = "sms_500" | "sms_2000" | "sms_5000";

/**
 * Prepaid SMS packs. Infobip costs roughly 2-4p per UK message, so the per-credit
 * price falls with volume while keeping margin at every size. Sending stops at a
 * zero balance - there is no overage and no invoice to chase. Every account type
 * may buy packs (owner decision 2026-11) and spend them on CRM marketing texts;
 * appointment-reminder texts still need a plan with SMS (canUseSms).
 */
export const SMS_PACKS: Record<SmsPackId, SmsPack> = {
  sms_500: { id: "sms_500", credits: 500, priceMinor: 2000, envVar: "STRIPE_PRICE_SMS_500", label: "500 texts" },
  sms_2000: { id: "sms_2000", credits: 2000, priceMinor: 7000, envVar: "STRIPE_PRICE_SMS_2000", label: "2,000 texts" },
  sms_5000: { id: "sms_5000", credits: 5000, priceMinor: 15000, envVar: "STRIPE_PRICE_SMS_5000", label: "5,000 texts" },
};

export const SMS_PACK_ORDER: SmsPackId[] = ["sms_500", "sms_2000", "sms_5000"];

/**
 * Display labels for the packs, looked up in the `people` namespace.
 *
 * Declared here rather than imported from src/lib/i18n so this module stays
 * dependency-free (it is imported by Node route handlers and by the pricing
 * page alike). The key strings are pinned by the parity test either way.
 */
export const SMS_PACK_LABEL_KEYS: Record<SmsPackId, "smsPack.500" | "smsPack.2000" | "smsPack.5000"> = {
  sms_500: "smsPack.500",
  sms_2000: "smsPack.2000",
  sms_5000: "smsPack.5000",
};

export function isSmsPackId(value: unknown): value is SmsPackId {
  return typeof value === "string" && Object.hasOwn(SMS_PACKS, value);
}

/** Per-credit cost in pence, for "from Xp per text" copy. */
export function pencePerCredit(pack: SmsPack): number {
  return pack.priceMinor / pack.credits;
}

/** The cheapest per-credit rate across all packs. */
export function cheapestPencePerCredit(): number {
  return Math.min(...SMS_PACK_ORDER.map((id) => pencePerCredit(SMS_PACKS[id])));
}

/** Stripe Checkout `metadata.purpose` for an email credit-pack purchase. */
export const EMAIL_CREDITS_PURPOSE = "email_credits";

export type EmailPackId = "email_1000" | "email_5000" | "email_20000";

export interface EmailPack {
  id: EmailPackId;
  credits: number;
  priceMinor: number;
  /** Env var holding the Stripe Price id; inline price_data is used when unset. */
  envVar: string;
  /** Stripe product name - DATA (lands on the card statement), stays English. */
  label: string;
}

/**
 * Prepaid CRM email packs (owner decision 2026-11). One credit = one marketing
 * email to one client. Spent AFTER the plan's monthly included emails
 * (EMAIL_PER_MONTH in plans.ts). Credits never expire; sending stops at zero.
 */
export const EMAIL_PACKS: Record<EmailPackId, EmailPack> = {
  email_1000: { id: "email_1000", credits: 1000, priceMinor: 500, envVar: "STRIPE_PRICE_EMAIL_1000", label: "1,000 marketing emails" },
  email_5000: { id: "email_5000", credits: 5000, priceMinor: 2000, envVar: "STRIPE_PRICE_EMAIL_5000", label: "5,000 marketing emails" },
  email_20000: { id: "email_20000", credits: 20000, priceMinor: 6000, envVar: "STRIPE_PRICE_EMAIL_20000", label: "20,000 marketing emails" },
};

export const EMAIL_PACK_ORDER: EmailPackId[] = ["email_1000", "email_5000", "email_20000"];

export function isEmailPackId(value: unknown): value is EmailPackId {
  return typeof value === "string" && Object.hasOwn(EMAIL_PACKS, value);
}

/** Price of one email in pence (fractional), for "from Xp per email" copy. */
export function pencePerEmail(pack: EmailPack): number {
  return pack.priceMinor / pack.credits;
}

/** Pence shown in copy: "3" not "3.0", "1.5" stays. */
function penceLabel(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

/**
 * Price tokens for CRM copy (pricing page, /business, help), read from the
 * packs above so no page ever types a price. `formatCount` lets the caller
 * group the number in its own locale.
 */
export function crmPriceVars(formatCount: (n: number) => string = (n) => n.toLocaleString("en-GB")) {
  const first = EMAIL_PACKS[EMAIL_PACK_ORDER[0]];
  return {
    emailPack: formatGbp(first.priceMinor),
    emailCount: formatCount(first.credits),
    smsPerText: penceLabel(cheapestPencePerCredit()),
  };
}

/**
 * Platform fee for a same-day payout, on top of Stripe's own instant-payout cost.
 * Billed as an invoice item on the vendor's next invoice - it cannot be netted
 * off the payout itself, because the funds sit in the connected account.
 */
export const INSTANT_PAYOUT_FEE_RATE = 0.01;
export const INSTANT_PAYOUT_MIN_FEE_MINOR = 50;
/** Below this a same-day payout isn't worth the fixed cost to either side. */
export const INSTANT_PAYOUT_MIN_AMOUNT_MINOR = 1000;

export function instantPayoutFeeMinor(amountMinor: number): number {
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) return 0;
  return Math.max(INSTANT_PAYOUT_MIN_FEE_MINOR, Math.round(amountMinor * INSTANT_PAYOUT_FEE_RATE));
}

/**
 * Sterling in en-GB grouping, for the callers that predate the i18n layer.
 *
 * Kept working byte for byte (pricing page, the instant-payout route, the
 * pricing copy builder). NEW call sites should prefer `formatMoneyGbp` from
 * src/lib/i18n/format.ts, which is the same output plus an `alwaysPence`
 * option - money stays en-GB in Turkish too, so there is no locale argument.
 */
export function formatGbp(minor: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

// ---------------------------------------------------------------------------
// r58: "We set up Stripe for you" - a one-off paid service (platform revenue)
// ---------------------------------------------------------------------------

/** Stripe Checkout `metadata.purpose` for the Stripe set-up service. */
export const STRIPE_SETUP_SERVICE_PURPOSE = "stripe_setup_service";

/**
 * £9 one-off, bought on the PLATFORM Stripe account (never a business's own
 * key or Connect). Any plan may buy it; it is not a plan feature. The Price
 * id is read ONLY from the env var; without it the offer is hidden.
 */
export const STRIPE_SETUP_SERVICE = {
  envVar: "STRIPE_PRICE_STRIPE_SETUP",
  priceMinor: 900,
  currency: "gbp",
  /** Stripe product name - DATA (card statement), stays English. */
  label: "Turkan Abla Stripe setup service",
} as const;

/** The configured Price id, or null (then the banner is hidden). */
export function stripeSetupPriceId(env: Record<string, string | undefined> = process.env): string | null {
  const value = String(env[STRIPE_SETUP_SERVICE.envVar] || "").trim();
  return /^price_[0-9A-Za-z]+$/.test(value) ? value : null;
}

/** A Price is the right one for this service: active, one-time, GBP 9.00. */
export function isStripeSetupPrice(price: { active?: unknown; type?: unknown; currency?: unknown; unit_amount?: unknown } | null | undefined): boolean {
  return Boolean(
    price &&
      price.active === true &&
      price.type === "one_time" &&
      String(price.currency || "").toLowerCase() === STRIPE_SETUP_SERVICE.currency &&
      price.unit_amount === STRIPE_SETUP_SERVICE.priceMinor
  );
}

/** Should the owner see the £9 banner? */
export function showStripeSetupOffer(input: { priceConfigured: boolean; ownKeysConnected: boolean; openRequest: boolean }): boolean {
  return input.priceConfigured && !input.ownKeysConnected && !input.openRequest;
}
