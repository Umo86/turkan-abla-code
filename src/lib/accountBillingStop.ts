/**
 * Stops every Stripe subscription of a BUSINESS that deletes its account
 * (r57, security run-2 lifecycle note). Import-free so `node --test` can run it
 * against a fake Stripe client.
 *
 * WHAT BILLS A BUSINESS ON A SCHEDULE (all on the platform Stripe account, all
 * on the vendor's one billing customer from getOrCreateStripeCustomer):
 *   - the plan subscription (and any legacy seat / Turkey membership one):
 *     vendor_subscriptions.stripe_subscription_id, customer in
 *     vendor_subscriptions.stripe_customer_id;
 *   - priority search placement ("search boost"): businesses.extra.searchBoost
 *     .subscriptionId (wiped when the business row is anonymised - so this
 *     must run BEFORE that).
 * Homepage/category placements, offer boosts and SMS/email credits are
 * one-off payments (Checkout mode "payment"): nothing recurs.
 *
 * HOW
 *   Every subscription the database knows of, PLUS every subscription Stripe
 *   lists for each known customer id (status "all", paginated) - so a
 *   subscription the database lost track of is still found. Each one that has
 *   not already ended is cancelled at once (no proration credit, no final
 *   invoice), with an idempotency key per business + subscription + deletion
 *   request, so a network retry cannot double-act and a later retry is not
 *   handed a stored failure. An already-ended subscription, or a
 *   customer/subscription Stripe no longer has, counts as stopped.
 *
 * FAILURE
 *   Every subscription is attempted; if ANY could not be confirmed stopped,
 *   BillingStopError is thrown and the caller must not delete the account (the
 *   owner retries: already-cancelled ones are skipped next time).
 */

/** Statuses after which Stripe will never bill again. Everything else is cancelled. */
export const ENDED_SUBSCRIPTION_STATUSES: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

export interface SubscriptionLike {
  id: string;
  status: string;
}

export interface SubscriptionListPage {
  data: SubscriptionLike[];
  has_more: boolean;
}

/** The slice of the Stripe SDK this module uses (the real client satisfies it). */
export interface StripeSubscriptionsClient {
  subscriptions: {
    retrieve(id: string): Promise<SubscriptionLike>;
    list(params: { customer: string; status: "all"; limit: number; starting_after?: string }): Promise<SubscriptionListPage>;
    cancel(
      id: string,
      params: { invoice_now: boolean; prorate: boolean; cancellation_details: { comment: string } },
      options: { idempotencyKey: string }
    ): Promise<SubscriptionLike>;
  };
}

export interface BusinessBillingSources {
  businessId: string;
  /** Subscription ids the database holds (plan row, search boost). Blanks ignored. */
  subscriptionIds: ReadonlyArray<string | null | undefined>;
  /** Stripe customer ids the database holds for this business. Blanks ignored. */
  customerIds: ReadonlyArray<string | null | undefined>;
  /**
   * One id per deletion REQUEST, added to the idempotency keys. Stripe stores
   * the first answer for a key for 24 hours - errors included - so a key that
   * never changed would replay a failed cancel to every retry that day. Within
   * one request the key is fixed (the SDK's network retries reuse it); a new
   * request gets a fresh one and lists the subscriptions again, so anything
   * already cancelled is skipped rather than cancelled twice.
   */
  attempt?: string;
}

export interface BillingStopResult {
  /** Cancelled by this run. */
  cancelled: string[];
  /** Already ended (or gone from Stripe): nothing to do. */
  alreadyEnded: string[];
}

export class BillingStopError extends Error {
  readonly failures: ReadonlyArray<{ id: string; message: string }>;
  readonly partial: BillingStopResult;
  constructor(failures: Array<{ id: string; message: string }>, partial: BillingStopResult) {
    super(`Could not stop ${failures.length} Stripe billing item(s): ${failures.map((f) => f.id).join(", ")}`);
    this.name = "BillingStopError";
    this.failures = failures;
    this.partial = partial;
  }
}

export const CANCELLATION_COMMENT = "Business account deleted";

/** Stable per business + subscription (+ deletion request, when given). */
export function cancelIdempotencyKey(businessId: string, subscriptionId: string, attempt?: string): string {
  const base = `account-delete:${businessId}:cancel-subscription:${subscriptionId}`;
  return attempt ? `${base}:${attempt}` : base;
}

function cleanIds(ids: ReadonlyArray<string | null | undefined>): string[] {
  return [...new Set(ids.map((id) => (typeof id === "string" ? id.trim() : "")).filter(Boolean))];
}

/** Is there anything in Stripe to look at for this business? (No call is made otherwise.) */
export function hasBillingToStop(sources: BusinessBillingSources): boolean {
  return cleanIds(sources.subscriptionIds).length > 0 || cleanIds(sources.customerIds).length > 0;
}

/** Stripe's "no such object" (deleted customer, unknown subscription). */
export function isStripeMissing(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, statusCode } = error as { code?: unknown; statusCode?: unknown };
  return code === "resource_missing" || statusCode === 404;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function stopBusinessBilling(
  stripe: StripeSubscriptionsClient,
  sources: BusinessBillingSources
): Promise<BillingStopResult> {
  const result: BillingStopResult = { cancelled: [], alreadyEnded: [] };
  const failures: Array<{ id: string; message: string }> = [];
  const found = new Map<string, SubscriptionLike>();

  // 1. Everything Stripe lists for the business's customers.
  for (const customer of cleanIds(sources.customerIds)) {
    try {
      let startingAfter: string | undefined;
      for (let page = 0; page < 50; page += 1) {
        const listed = await stripe.subscriptions.list({
          customer,
          status: "all",
          limit: 100,
          ...(startingAfter ? { starting_after: startingAfter } : {}),
        });
        for (const subscription of listed.data) found.set(subscription.id, subscription);
        if (!listed.has_more || listed.data.length === 0) break;
        startingAfter = listed.data[listed.data.length - 1].id;
      }
    } catch (error) {
      // A customer Stripe no longer has bills nobody.
      if (!isStripeMissing(error)) failures.push({ id: customer, message: messageOf(error) });
    }
  }

  // 2. Ids the database holds that the listing did not return.
  for (const id of cleanIds(sources.subscriptionIds)) {
    if (found.has(id)) continue;
    try {
      found.set(id, await stripe.subscriptions.retrieve(id));
    } catch (error) {
      if (isStripeMissing(error)) result.alreadyEnded.push(id);
      else failures.push({ id, message: messageOf(error) });
    }
  }

  // 3. Cancel whatever can still bill.
  for (const subscription of found.values()) {
    if (ENDED_SUBSCRIPTION_STATUSES.has(subscription.status)) {
      result.alreadyEnded.push(subscription.id);
      continue;
    }
    try {
      const cancelled = await stripe.subscriptions.cancel(
        subscription.id,
        { invoice_now: false, prorate: false, cancellation_details: { comment: CANCELLATION_COMMENT } },
        { idempotencyKey: cancelIdempotencyKey(sources.businessId, subscription.id, sources.attempt) }
      );
      if (cancelled && !ENDED_SUBSCRIPTION_STATUSES.has(cancelled.status)) {
        failures.push({ id: subscription.id, message: `still ${cancelled.status} after cancel` });
      } else {
        result.cancelled.push(subscription.id);
      }
    } catch (error) {
      // The cancel may have landed before the error (a timeout): ask again.
      try {
        const now = await stripe.subscriptions.retrieve(subscription.id);
        if (ENDED_SUBSCRIPTION_STATUSES.has(now.status)) {
          result.cancelled.push(subscription.id);
          continue;
        }
      } catch (recheck) {
        if (isStripeMissing(recheck)) {
          result.alreadyEnded.push(subscription.id);
          continue;
        }
      }
      failures.push({ id: subscription.id, message: messageOf(error) });
    }
  }

  if (failures.length > 0) throw new BillingStopError(failures, result);
  return result;
}
