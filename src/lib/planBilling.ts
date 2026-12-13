/**
 * Self-serve Small/Big plan billing - the PURE half.
 *
 * The prices live in Stripe (STRIPE_PRICE_<PLAN>_<INTERVAL>) AND in plans.ts.
 * Checkout refuses a Stripe Price that does not match plans.ts, the same way
 * the Turkey membership is validated, so a stale env var can never bill a
 * business a different figure from the one every page advertises. Plan
 * changes (portal or in-app) are mapped back to plan_id by Price id.
 *
 * Dependency-free (relative .ts imports only) so node --test can pin it.
 */

import { priceMinorFor, type PlanId, type PlanInterval } from "./plans.ts";

/** Stripe metadata.purpose on plan subscriptions and their Checkout sessions. */
export const PLAN_SUBSCRIPTION_PURPOSE = "plan_subscription";

export type PaidPlanId = Exclude<PlanId, "free">;

export const PAID_PLANS: readonly PaidPlanId[] = ["small", "big"];
export const PLAN_INTERVALS: readonly PlanInterval[] = ["monthly", "annual"];

export type PlanPriceEnv = Partial<Record<string, string | undefined>>;

export function planPriceEnvKey(plan: PaidPlanId, interval: PlanInterval): string {
  return `STRIPE_PRICE_${plan.toUpperCase()}_${interval.toUpperCase()}`;
}

/** The configured Stripe Price id for a plan + interval, or "" when unset. */
export function planPriceIdFor(plan: PaidPlanId, interval: PlanInterval, env: PlanPriceEnv): string {
  return String(env[planPriceEnvKey(plan, interval)] || "").trim();
}

/** Which plan a Stripe Price id sells, from the configured env ids. */
export function planForPriceId(
  priceId: string | null | undefined,
  env: PlanPriceEnv
): { planId: PaidPlanId; interval: PlanInterval } | null {
  const id = String(priceId || "").trim();
  if (!id) return null;
  for (const planId of PAID_PLANS) {
    for (const interval of PLAN_INTERVALS) {
      if (planPriceIdFor(planId, interval, env) === id) return { planId, interval };
    }
  }
  return null;
}

/** True when this Price id is one of the configured plan prices. */
export function isPlanPriceId(priceId: string | null | undefined, env: PlanPriceEnv): boolean {
  return planForPriceId(priceId, env) !== null;
}

export interface PriceShape {
  active?: boolean | null;
  currency?: string | null;
  unit_amount?: number | null;
  type?: string | null;
  recurring?: { interval?: string | null; interval_count?: number | null } | null;
}

/**
 * Does this Stripe Price sell exactly what plans.ts says? GBP (every fee
 * charged to a business is GBP, in every market), the catalogue amount, and
 * one month or one year per period.
 */
export function priceMatchesPlan(price: PriceShape | null | undefined, plan: PaidPlanId, interval: PlanInterval): boolean {
  if (!price) return false;
  const expectedInterval = interval === "annual" ? "year" : "month";
  return (
    price.active !== false &&
    String(price.currency || "").toLowerCase() === "gbp" &&
    price.unit_amount === priceMinorFor(plan, interval) &&
    price.recurring?.interval === expectedInterval &&
    (price.recurring?.interval_count ?? 1) === 1
  );
}

export function parsePaidPlan(value: unknown): PaidPlanId | null {
  return value === "small" || value === "big" ? value : null;
}

export function parsePlanInterval(value: unknown): PlanInterval | null {
  return value === "monthly" || value === "annual" ? value : null;
}

const ENTITLED = new Set(["active", "trialing"]);
const ENDED = new Set(["canceled", "incomplete_expired"]);

export interface PlanSubscriptionState {
  subscriptionId: string;
  status: string;
  priceIds: string[];
}

export interface ExistingPlanRow {
  stripe_subscription_id?: string | null;
  plan_id?: string | null;
  plan_expires_at?: string | null;
}

export interface PlanColumnsPatch {
  plan_id: PlanId;
  plan_interval: PlanInterval | null;
  plan_expires_at: null;
}

/**
 * The plan columns a Stripe subscription event should write, or null to
 * leave them alone.
 *
 *  - no plan Price on the subscription: null (a TR membership / legacy seat
 *    event says nothing about the tier - see syncSubscriptionFromStripe);
 *  - live (any status but ended): the plan and interval the Price sells, with
 *    plan_expires_at cleared so Stripe's status decides entitlement - a
 *    past_due/unpaid row resolves to Free in resolveBusinessPlan until paid;
 *  - ended (canceled / incomplete_expired): back to Free, but ONLY when this
 *    subscription is the one the row tracks (or the row tracks none) and no
 *    admin-assigned fixed term is still running - an admin override made
 *    after the subscription ended is respected.
 */
export function planPatchFromSubscription(
  subscription: PlanSubscriptionState,
  env: PlanPriceEnv,
  existing: ExistingPlanRow | null | undefined,
  now: number = Date.now()
): PlanColumnsPatch | null {
  const planItem = subscription.priceIds.map((id) => planForPriceId(id, env)).find(Boolean) ?? null;
  if (!planItem) return null;

  if (!ENDED.has(subscription.status)) {
    return { plan_id: planItem.planId, plan_interval: planItem.interval, plan_expires_at: null };
  }

  const tracked = String(existing?.stripe_subscription_id || "");
  if (tracked && tracked !== subscription.subscriptionId) return null;
  const expiry = existing?.plan_expires_at ? Date.parse(String(existing.plan_expires_at)) : NaN;
  if (Number.isFinite(expiry) && expiry > now && existing?.plan_id && existing.plan_id !== "free") return null;
  return { plan_id: "free", plan_interval: null, plan_expires_at: null };
}

/** Is this status one that entitles the business to the plan right now? */
export function isEntitledStatus(status: unknown): boolean {
  return ENTITLED.has(String(status));
}
