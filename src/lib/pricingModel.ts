/**
 * What a business PAYS the platform - the same everywhere.
 *
 * Owner decision (5 Dec 2026): one model in every country. Bronze (free),
 * Silver and Gold (src/lib/plans.ts), at the same prices, always billed in
 * GBP, in every country alike. No commission on any booking,
 * anywhere. (Turkey's old flat monthly membership is retired; see
 * supabase/migrations/0064_payment_methods.sql for what happened to the
 * businesses that were on it.)
 *
 * What still differs by country is NOT the price:
 *   - the currency the business's own prices and customer payments are in
 *     (GBP / EUR / TRY - src/lib/markets.ts), and
 *   - whether customers can pay by card online at all: that needs the
 *     business's own Stripe account, only possible in a Stripe Connect
 *     country (STRIPE_CONNECT_COUNTRY_CODES).
 *
 * EVERY surface that shows a business its plan, a limit or an upgrade asks
 * this module, so no page or route carries its own `country === "TR"` rule.
 *
 * Dependency-free on purpose (relative .ts imports only) so `node --test` can
 * load the real module - the same rule as markets.ts, plans.ts and payouts.ts.
 */

import {
  BUSINESS_BILLING_CURRENCY,
  MARKETS,
  isSupportedCountry,
  marketForCountry,
  normalizeCountry,
  takesOnlinePayments,
  type MarketId,
  type SupportedCurrency,
} from "./markets.ts";
import { PLAN_IDS, PLANS, canUseStore, nextPlanUp, planOf, toPlanId, type PlanId } from "./plans.ts";

export interface PricingModel {
  market: MarketId;
  /** The registered country, clamped to one the platform operates in. */
  country: string;
  /** False when the stored country was missing or unsupported and fell back to GB. */
  countrySupported: boolean;
  /** Every fee the platform charges a business is billed in this currency (GBP). */
  billingCurrency: typeof BUSINESS_BILLING_CURRENCY;
  /** The currency the business's own prices and customer payments are in. */
  bookingCurrency: SupportedCurrency;
  /**
   * Customers can pay by card online once the business connects its own
   * Stripe account. False outside the Stripe Connect countries (src/lib/markets.ts):
   * customers pay at the business.
   */
  onlinePayments: boolean;
  /** The tiers on sale, in order - the same in every market. */
  planIds: readonly PlanId[];
  /** Plan fees (GBP) are in a different currency from the business's own prices. */
  feesInDifferentCurrency: boolean;
}

/** Anything that carries a business's registered country. */
export type PricingSubject =
  | string
  | null
  | undefined
  | {
      country?: unknown;
      matching_profile?: unknown;
      matchingProfile?: unknown;
    };

/** The registered country out of a business row, a profile shape or a bare code. */
export function registeredCountryOf(subject: PricingSubject): unknown {
  if (subject === null || subject === undefined || typeof subject === "string") return subject;
  if (typeof subject !== "object") return undefined;
  const profile = subject.matching_profile ?? subject.matchingProfile;
  if (profile && typeof profile === "object" && "country" in profile) {
    return (profile as { country?: unknown }).country;
  }
  return subject.country;
}

export function pricingModelForMarket(market: MarketId, country?: unknown): PricingModel {
  const definition = MARKETS[market];
  return {
    market,
    country: country === undefined ? (market === "EU" ? "EU" : market) : normalizeCountry(country),
    countrySupported: country === undefined ? true : isSupportedCountry(country),
    billingCurrency: BUSINESS_BILLING_CURRENCY,
    bookingCurrency: definition.bookingCurrency,
    // Card online only in a Stripe Connect country (src/lib/markets.ts). With
    // no country, the market's home country stands in (GB / an EU country / TR).
    onlinePayments: country === undefined ? market !== "TR" : takesOnlinePayments(country),
    planIds: PLAN_IDS,
    feesInDifferentCurrency: definition.bookingCurrency !== BUSINESS_BILLING_CURRENCY,
  };
}

/** The pricing model for a registered country (ISO code, any case). */
export function pricingModelForCountry(country: unknown): PricingModel {
  // `undefined` means "no country" here: pass null so a missing country is
  // reported as unsupported (and gets the UK model).
  return pricingModelForMarket(marketForCountry(country), country === undefined ? null : country);
}

/**
 * THE helper: the pricing model for a business. Accepts a business row
 * (`matching_profile.country`), a profile shape (`matchingProfile.country`),
 * `{ country }` or a bare country code. A missing or unsupported country is
 * the UK model - the same fail-safe as normalizeCountry.
 */
export function pricingModelFor(business: PricingSubject): PricingModel {
  return pricingModelForCountry(registeredCountryOf(business));
}

// ---------------------------------------------------------------------------
// Limits and prompts
// ---------------------------------------------------------------------------

export interface EffectiveLimits {
  /** Bookings a month, null = no cap. */
  bookingsPerMonth: number | null;
  /** Team size including the owner, null = unlimited. */
  staff: number | null;
}

/** The caps that apply: the plan's, in every market. */
export function effectiveLimits(plan: PlanId | string): EffectiveLimits {
  const definition = planOf(plan);
  return { bookingsPerMonth: definition.bookingsPerMonth, staff: definition.staffLimit };
}

/** The tier an upgrade prompt may name, or null at the top. */
export function upgradeTargetFor(plan: PlanId | string): PlanId | null {
  return nextPlanUp(plan);
}

// ---------------------------------------------------------------------------
// The online shop
// ---------------------------------------------------------------------------

/**
 * The plans that include the online shop, in order - read from the `store`
 * flag in plans.ts (Silver and Gold; never Bronze). Nothing compares plan ids.
 */
export function plansWithStore(): PlanId[] {
  return PLAN_IDS.filter((id) => PLANS[id].store);
}

/** The cheapest plan that includes the shop - what a Bronze upgrade prompt offers. */
export function firstPlanWithStore(): PlanId | null {
  return plansWithStore()[0] ?? null;
}

/**
 * What the dashboard shows for the online shop:
 *
 *   open         the plan includes the shop: products can be created and sold
 *   upgrade      a plan without the shop (Bronze): locked, with a prompt naming
 *                the plans that include it. Products saved before a downgrade
 *                are kept, hidden from customers, and come back on upgrade
 *   unavailable  the shop is paid for online, and card payments are not
 *                possible here (outside the Stripe Connect countries): the dashboard has no shop
 *
 * The server enforces the same flag (canUseStore) on /api/products, the public
 * profile, the product list and the checkout; this only decides what to draw.
 */
export type StoreAccess = "open" | "upgrade" | "unavailable";

export function storeAccess(model: PricingModel, plan: PlanId | string | null | undefined): StoreAccess {
  if (!model.onlinePayments) return "unavailable";
  return canUseStore(toPlanId(plan)) ? "open" : "upgrade";
}

/** Are a business's products shown to (and purchasable by) customers? The plan's `store` flag, nothing else. */
export function shopVisibleToCustomers(plan: PlanId | string | null | undefined): boolean {
  return canUseStore(toPlanId(plan));
}
