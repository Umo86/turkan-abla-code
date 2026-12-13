import "server-only";

import type Stripe from "stripe";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { toPlanId, trialEndUnix, type PlanId, type PlanInterval } from "@/lib/plans";
import {
  PLAN_SUBSCRIPTION_PURPOSE,
  isPlanPriceId,
  planPatchFromSubscription,
  planPriceEnvKey,
  planPriceIdFor,
  priceMatchesPlan,
  type PaidPlanId,
  type PlanPriceEnv,
} from "@/lib/planBilling";
import { TR_BASE_SUBSCRIPTION_PURPOSE } from "@/lib/billingCatalogue";

/**
 * Vendor recurring billing: the Bronze / Silver / Gold plans (the same in
 * every country, billed in GBP), the leftovers of the retired Turkey
 * membership, and the removal of the old staff-seat line item.
 *
 * THE TURKEY MEMBERSHIP IS RETIRED (5 Dec 2026). Nothing here sells it any
 * more. Memberships that were live are still RECOGNISED (by Price id -
 * STRIPE_PRICE_TR_BASE / STRIPE_PRICE_TR_BASE_LEGACY must stay set until the
 * last one ends) so their webhooks keep mirroring status, and migration 0064
 * moved those businesses onto Gold: while the old subscription stays active
 * the business is on Gold; when it ends, the business falls back to Bronze
 * like any lapsed plan. Moving or cancelling the live Stripe subscriptions
 * themselves is a deliberate owner step in the Stripe Dashboard - no deploy
 * touches anyone's billing.
 *
 * There USED to be an £8/month seat item whose quantity tracked a vendor's
 * chargeable seats. Seats are included in the plan now (see plans.ts), so no
 * seat item is ever created again - and any that still exists on a live Stripe
 * subscription is actively DELETED by releaseLegacySeatBilling below. Ignoring
 * it would not stop the charge; Stripe keeps invoicing an item nobody touches.
 *
 * Items are resolved BY PRICE ID, never by position. A retired Turkey
 * membership item is recognised by STRIPE_PRICE_TR_BASE (the last £40 Price)
 * or STRIPE_PRICE_TR_BASE_LEGACY (older £25 Prices, comma-separated), so it is
 * never mistaken for a legacy seat item and deleted.
 *
 * public.vendor_subscriptions mirrors Stripe and is written only by this module
 * and the webhook.
 */

/**
 * Legacy metadata on subscriptions opened when seats were still charged for.
 * Kept because those subscriptions still exist in Stripe and their webhooks
 * must keep being recognised - never set on anything new.
 */
export const SEAT_SUBSCRIPTION_PURPOSE = "seat_subscription";

/**
 * customer.subscription.* / invoice.* webhook events must be handled for both
 * purposes: a subscription opened for the TR membership keeps its original
 * purpose metadata even after a seat item is added to it later.
 */
export function isVendorSubscriptionPurpose(purpose: unknown): boolean {
  return (
    purpose === SEAT_SUBSCRIPTION_PURPOSE ||
    purpose === TR_BASE_SUBSCRIPTION_PURPOSE ||
    purpose === PLAN_SUBSCRIPTION_PURPOSE
  );
}

/**
 * A plan purchase was refused because a retired Turkey membership is still
 * billing on the business's subscription: opening a plan beside it would bill
 * both. The route answers 409 with the api.ts key below.
 */
export class LegacyMembershipError extends Error {
  readonly messageKey = "billing.cancelMembershipFirst" as const;
  readonly status = 409;
  constructor() {
    super("Billing refused: a legacy Turkey membership is still live");
    this.name = "LegacyMembershipError";
  }
}

/** The four plan Price ids, read fresh so a redeploy with new env is honoured. */
function planPriceEnv(): PlanPriceEnv {
  return {
    STRIPE_PRICE_SMALL_MONTHLY: process.env.STRIPE_PRICE_SMALL_MONTHLY,
    STRIPE_PRICE_SMALL_ANNUAL: process.env.STRIPE_PRICE_SMALL_ANNUAL,
    STRIPE_PRICE_BIG_MONTHLY: process.env.STRIPE_PRICE_BIG_MONTHLY,
    STRIPE_PRICE_BIG_ANNUAL: process.env.STRIPE_PRICE_BIG_ANNUAL,
  };
}

function findPlanItem(subscription: Stripe.Subscription): Stripe.SubscriptionItem | null {
  const env = planPriceEnv();
  return subscription.items.data.find((item) => isPlanPriceId(item.price?.id, env)) ?? null;
}

/** Statuses that entitle a vendor to what the subscription is selling. */
const ENTITLED_STATUSES = new Set(["active", "trialing"]);

/**
 * Every Price id that marks a (retired) TR membership item: the last current
 * one plus any older ones. Only used to RECOGNISE subscriptions that were live
 * when the membership was retired - never to sell one. Pure, for testing.
 */
export function trBasePriceIds(env: { current?: string; legacy?: string } = {
  current: process.env.STRIPE_PRICE_TR_BASE,
  legacy: process.env.STRIPE_PRICE_TR_BASE_LEGACY,
}): Set<string> {
  const ids = new Set<string>();
  if (env.current?.trim()) ids.add(env.current.trim());
  for (const id of String(env.legacy || "").split(",")) {
    if (id.trim()) ids.add(id.trim());
  }
  return ids;
}

function findBaseItem(subscription: Stripe.Subscription): Stripe.SubscriptionItem | null {
  const basePrices = trBasePriceIds();
  return subscription.items.data.find((item) => Boolean(item.price?.id) && basePrices.has(item.price.id)) ?? null;
}

/**
 * Every item on the subscription that is NOT the TR membership - i.e. the old
 * seat item(s).
 *
 * Deliberately identified by exclusion rather than by STRIPE_PRICE_SEAT: that
 * env var is being retired, and a vendor whose deployment has already dropped
 * it must still have their seat item found and deleted. A vendor subscription
 * has only ever held these two kinds of item.
 */
function findLegacySeatItems(subscription: Stripe.Subscription): Stripe.SubscriptionItem[] {
  // A plan subscription never carries seats (seats were abolished before
  // plans could be bought), so nothing on it is ever a seat item - even if a
  // plan Price env var were missing and its item looked unrecognised.
  if (subscription.metadata?.purpose === PLAN_SUBSCRIPTION_PURPOSE) return [];
  const baseItem = findBaseItem(subscription);
  const env = planPriceEnv();
  return subscription.items.data.filter((item) => item.id !== baseItem?.id && !isPlanPriceId(item.price?.id, env));
}

interface SubscriptionRow {
  business_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  stripe_seat_item_id: string | null;
  seat_quantity: number;
  status: string;
  base_plan: string | null;
  stripe_base_item_id: string | null;
}

async function readSubscription(businessId: string): Promise<SubscriptionRow | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("vendor_subscriptions")
    .select("business_id, stripe_customer_id, stripe_subscription_id, stripe_seat_item_id, seat_quantity, status, base_plan, stripe_base_item_id")
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as SubscriptionRow | null) ?? null;
}

/**
 * Which tier a business is on RIGHT NOW - the single question every gate in
 * the app asks (bookings quota, staff cap, storefront, offers).
 *
 * Fails closed: anything unrecognised, expired, unpaid or missing resolves to
 * 'free'. A business must never keep paid features because a status string
 * changed shape or a row went missing - the worst outcome of a bug here
 * should be someone briefly seeing the free limits, not the platform giving
 * away the paid ones.
 */
export async function resolveBusinessPlan(businessId: string): Promise<PlanId> {
  if (!businessId) return "free";
  try {
    const { data } = await getSupabaseAdmin()
      .from("vendor_subscriptions")
      .select("plan_id, status, plan_expires_at")
      .eq("business_id", businessId)
      .maybeSingle();
    return effectivePlanFromRow(data as PlanRow | null);
  } catch (error) {
    console.error("resolveBusinessPlan failed, falling back to free:", error);
    return "free";
  }
}

interface PlanRow {
  plan_id?: unknown;
  status?: unknown;
  plan_expires_at?: unknown;
}

/** The fail-closed tier rule behind resolveBusinessPlan, for one row. */
function effectivePlanFromRow(data: PlanRow | null | undefined, now: number = Date.now()): PlanId {
  if (!data) return "free";
  const plan = toPlanId(data.plan_id);
  if (plan === "free") return "free";
  // A plan assigned for a fixed term (an admin assignment, or an annual plan
  // paid outright) has no subscription status to read, so the expiry date is
  // what decides. A recurring plan is judged by its Stripe status instead.
  const expiresAt = data.plan_expires_at ? Date.parse(String(data.plan_expires_at)) : null;
  if (expiresAt !== null && Number.isFinite(expiresAt)) {
    return expiresAt > now ? plan : "free";
  }
  return ENTITLED_STATUSES.has(String(data.status)) ? plan : "free";
}

/** resolveBusinessPlan for many businesses in one query (public feeds). */
export async function resolveBusinessPlans(businessIds: string[]): Promise<Map<string, PlanId>> {
  const plans = new Map<string, PlanId>();
  const ids = [...new Set(businessIds.filter(Boolean))];
  for (const id of ids) plans.set(id, "free");
  if (ids.length === 0) return plans;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("vendor_subscriptions")
      .select("business_id, plan_id, status, plan_expires_at")
      .in("business_id", ids);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Array<PlanRow & { business_id: string }>) {
      plans.set(String(row.business_id), effectivePlanFromRow(row));
    }
  } catch (error) {
    console.error("resolveBusinessPlans failed, falling back to free:", error);
  }
  return plans;
}

/** True when the vendor has a live subscription Stripe is actually collecting on. */
export async function hasActiveVendorSubscription(businessId: string): Promise<boolean> {
  const row = await readSubscription(businessId);
  return Boolean(row?.stripe_subscription_id) && ENTITLED_STATUSES.has(String(row?.status));
}

/**
 * Finds or creates the Stripe Customer for a business, caching the id so repeat
 * visits don't create duplicates.
 */
export async function getOrCreateStripeCustomer(businessId: string, email: string, name?: string): Promise<string> {
  const admin = getSupabaseAdmin();
  const existing = await readSubscription(businessId);
  if (existing?.stripe_customer_id) return existing.stripe_customer_id;

  const customer = await getStripe().customers.create(
    { email: email || undefined, name: name || undefined, metadata: { businessId } },
    { idempotencyKey: `vendor-customer-${businessId}` }
  );

  const { error } = await admin
    .from("vendor_subscriptions")
    .upsert({ business_id: businessId, stripe_customer_id: customer.id }, { onConflict: "business_id" });
  if (error) throw new Error(error.message);

  return customer.id;
}

export type SeatReleaseResult =
  | { status: "nothing_to_release" }
  | { status: "item_removed" }
  | { status: "subscription_cancelled" };

/**
 * Stops any surviving £8/month seat billing for this business, for good.
 *
 * The per-seat charge is abolished. Simply not updating the quantity any more
 * would have left every business that ever added a team member paying it for
 * ever, so this actively deletes the item from Stripe:
 *
 *  - a TR membership on the same subscription keeps it alive, so only the seat
 *    item is deleted (Stripe credits the unused part by proration);
 *  - with nothing but seats on it, the subscription itself is cancelled - you
 *    cannot delete a subscription's last item;
 *  - no subscription at all is the normal case now and costs no Stripe call.
 *
 * Safe to call repeatedly: after the first run there is nothing left to find.
 * It is called from every path that used to sync the seat quantity (inviting,
 * removing, and the reconcile endpoint), so any business that still touches
 * their team is cleaned up automatically.
 *
 * TODO(owner): businesses that never touch their team again will not reach this
 * code. In the Stripe Dashboard go to Products -> the "Staff seat" (£8/month)
 * price -> its Subscriptions list, and for each live subscription either delete
 * the seat line item (keep the subscription if it also carries the Turkey
 * membership) or cancel the subscription outright. Then archive the
 * £8/month price so nothing can subscribe to it again.
 */
export async function releaseLegacySeatBilling(businessId: string): Promise<SeatReleaseResult> {
  const admin = getSupabaseAdmin();
  const row = await readSubscription(businessId);

  if (!row?.stripe_subscription_id) {
    if (row && (row.seat_quantity ?? 0) !== 0) {
      await admin
        .from("vendor_subscriptions")
        .update({ seat_quantity: 0, stripe_seat_item_id: null })
        .eq("business_id", businessId);
    }
    return { status: "nothing_to_release" };
  }

  const stripe = getStripe();
  const subscription = await stripe.subscriptions.retrieve(row.stripe_subscription_id);
  // Never touch a plan subscription: it is what the business pays for its tier.
  if (subscription.metadata?.purpose === PLAN_SUBSCRIPTION_PURPOSE || findPlanItem(subscription)) {
    return { status: "nothing_to_release" };
  }
  const baseItem = findBaseItem(subscription);
  const seatItems = findLegacySeatItems(subscription);

  if (seatItems.length === 0) {
    if ((row.seat_quantity ?? 0) !== 0 || row.stripe_seat_item_id) {
      const { error } = await admin
        .from("vendor_subscriptions")
        .update({ seat_quantity: 0, stripe_seat_item_id: null })
        .eq("business_id", businessId);
      if (error) throw new Error(error.message);
    }
    return { status: "nothing_to_release" };
  }

  if (baseItem) {
    for (const item of seatItems) {
      await stripe.subscriptionItems.del(item.id, { proration_behavior: "create_prorations" });
    }
    const { error } = await admin
      .from("vendor_subscriptions")
      .update({ seat_quantity: 0, stripe_seat_item_id: null })
      .eq("business_id", businessId);
    if (error) throw new Error(error.message);
    return { status: "item_removed" };
  }

  // Seats were the only reason this subscription existed - but cancelling is
  // irreversible and takes the Turkey membership with it if we are wrong
  // about what is on the subscription, so both ways of being wrong are checked
  // first. Leaving a seat item alive costs £8; killing a membership by mistake
  // takes the vendor's listing down.
  //
  //  - no STRIPE_PRICE_TR_BASE configured means findBaseItem can never match,
  //    so "not the base item" is not evidence of anything;
  //  - a subscription opened FOR the membership whose base item we cannot see
  //    means the env var points at the wrong (e.g. rotated) Price.
  if (trBasePriceIds().size === 0) {
    console.error(
      "[subscriptions] refusing to cancel",
      row.stripe_subscription_id,
      "- STRIPE_PRICE_TR_BASE is not configured, so a Turkey membership on it would be indistinguishable from a legacy seat item."
    );
    return { status: "nothing_to_release" };
  }
  if (subscription.metadata?.purpose === TR_BASE_SUBSCRIPTION_PURPOSE) {
    console.error(
      "[subscriptions] refusing to cancel",
      row.stripe_subscription_id,
      "- it was opened as a Turkey membership but no item matches STRIPE_PRICE_TR_BASE or STRIPE_PRICE_TR_BASE_LEGACY. Check those env vars against the live Prices."
    );
    return { status: "nothing_to_release" };
  }

  await stripe.subscriptions.cancel(row.stripe_subscription_id);
  const { error } = await admin
    .from("vendor_subscriptions")
    .update({ seat_quantity: 0, status: "canceled", stripe_subscription_id: null, stripe_seat_item_id: null })
    .eq("business_id", businessId);
  if (error) throw new Error(error.message);
  return { status: "subscription_cancelled" };
}

/** Opens the Stripe-hosted billing portal so vendors manage cards and invoices themselves. */
export async function createBillingPortalSession(businessId: string, email: string, origin: string): Promise<string> {
  const customerId = await getOrCreateStripeCustomer(businessId, email);
  const session = await getStripe().billingPortal.sessions.create({
    customer: customerId,
    return_url: `${origin}/dashboard?tab=settings`,
  });
  return session.url;
}

/** Stripe reports periods in seconds; the column is timestamptz. */
function periodEndIso(subscription: Stripe.Subscription): string | null {
  // current_period_end moved off the top level in recent API versions and the
  // v22 types no longer expose it there - same cast the boost code uses.
  const raw =
    (subscription as unknown as { current_period_end?: number }).current_period_end ??
    subscription.items?.data?.[0]?.current_period_end;
  return raw ? new Date(raw * 1000).toISOString() : null;
}

/**
 * Mirrors a Stripe subscription onto vendor_subscriptions.
 *
 * Dunning matters here: a past_due or unpaid subscription stops being entitled,
 * which blocks new seat activations — but it never deletes staff accounts, so a
 * vendor who fixes their card gets their team back untouched.
 */
export async function syncSubscriptionFromStripe(subscription: Stripe.Subscription): Promise<void> {
  const businessId = subscription.metadata?.businessId;
  if (!businessId) {
    console.warn("[subscriptions] subscription without businessId metadata:", subscription.id);
    return;
  }

  // L12: two plan checkouts finished side by side (Silver in one tab, Gold
  // in another) made two subscriptions - both with the first-plan trial.
  // Only the OLDEST live plan subscription is kept; a newer one is cancelled
  // at once and the row is synced from the one that stays.
  if (await cancelIfDuplicatePlanSubscription(subscription)) return;

  const baseItem = findBaseItem(subscription);
  const planItem = findPlanItem(subscription);
  // Plan columns follow the subscription ONLY when it sells a plan (see
  // planPatchFromSubscription); read the row first so a cancellation can tell
  // whether it is about the subscription this row tracks.
  const { data: existingPlanRow, error: existingError } = await getSupabaseAdmin()
    .from("vendor_subscriptions")
    .select("stripe_subscription_id, plan_id, plan_expires_at")
    .eq("business_id", businessId)
    .maybeSingle();
  if (existingError) throw new Error(existingError.message);
  // An ENDED subscription that is not the one this row tracks (an older plan
  // subscription dunned out after the business bought a new one, or a late
  // cancellation event) must not touch the row: writing it would null the live
  // subscription id and mark the business canceled/free while it is paying.
  const trackedSubscriptionId = String(existingPlanRow?.stripe_subscription_id || "");
  if (
    (subscription.status === "canceled" || subscription.status === "incomplete_expired") &&
    trackedSubscriptionId &&
    trackedSubscriptionId !== subscription.id
  ) {
    console.warn("[subscriptions] ignoring ended subscription that is not the tracked one:", subscription.id);
    return;
  }
  const planPatch = planPatchFromSubscription(
    {
      subscriptionId: subscription.id,
      status: subscription.status,
      priceIds: subscription.items.data.map((item) => item.price?.id).filter((id): id is string => Boolean(id)),
    },
    planPriceEnv(),
    existingPlanRow
  );
  // Anything that is not the TR membership is a leftover seat item. Mirrored
  // rather than assumed gone so the row tells the truth until the next call to
  // releaseLegacySeatBilling deletes it.
  const seatItem = findLegacySeatItems(subscription)[0] ?? null;
  const isLive = subscription.status !== "canceled" && subscription.status !== "incomplete_expired";
  const hasBase = Boolean(baseItem) && isLive;

  const { error } = await getSupabaseAdmin().from("vendor_subscriptions").upsert(
    {
      business_id: businessId,
      // plan_id is deliberately NOT written here. It was pinned to 'free' when
      // there were no tiers (migration 0010); 0017 brought real tiers back, and
      // a Stripe event about the seat item or the TR membership says nothing
      // about which tier the business bought. Writing 'free' on every webhook
      // silently demoted paying businesses - losing their offers, storefront
      // and staff allowance - the next time Stripe pinged us. The column
      // defaults to 'free' on insert, so a brand-new row is unaffected.
      // A PLAN subscription is the exception: it does say which tier was
      // bought, so planPatch (null for every other subscription) writes it.
      ...(planPatch ?? {}),
      stripe_customer_id: typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id,
      stripe_subscription_id: isLive ? subscription.id : null,
      stripe_seat_item_id: isLive ? (seatItem?.id ?? null) : null,
      stripe_base_item_id: hasBase ? (baseItem?.id ?? null) : null,
      base_plan: hasBase ? "tr_monthly" : "none",
      stripe_price_id: planItem?.price?.id ?? seatItem?.price?.id ?? baseItem?.price?.id ?? null,
      seat_quantity: isLive ? (seatItem?.quantity ?? 0) : 0,
      status: subscription.status,
      current_period_end: periodEndIso(subscription),
      cancel_at_period_end: subscription.cancel_at_period_end === true,
    },
    { onConflict: "business_id" }
  );
  if (error) throw new Error(error.message);

}

/** Files a paid/failed subscription invoice for the vendor's billing history. */
export async function recordSubscriptionInvoice(invoice: Stripe.Invoice, businessId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("subscription_invoices").upsert(
    {
      business_id: businessId,
      stripe_invoice_id: invoice.id,
      amount_paid_minor: invoice.amount_paid ?? 0,
      currency: invoice.currency ?? "gbp",
      status: invoice.status ?? null,
      period_start: invoice.period_start ? new Date(invoice.period_start * 1000).toISOString() : null,
      period_end: invoice.period_end ? new Date(invoice.period_end * 1000).toISOString() : null,
      hosted_invoice_url: invoice.hosted_invoice_url ?? null,
    },
    { onConflict: "stripe_invoice_id" }
  );
  if (error) throw new Error(error.message);
}

/**
 * Bills a one-off charge (currently the instant-payout fee) onto the vendor's
 * next invoice. Used instead of touching the Connect balance, which cannot be
 * moved from a connected account back to the platform.
 */
export async function billOneOffFee(params: {
  businessId: string;
  email: string;
  amountMinor: number;
  description: string;
  idempotencyKey: string;
}): Promise<string> {
  const customerId = await getOrCreateStripeCustomer(params.businessId, params.email);
  const stripe = getStripe();

  const invoiceItem = await stripe.invoiceItems.create(
    {
      customer: customerId,
      amount: params.amountMinor,
      currency: "gbp",
      description: params.description,
      metadata: { businessId: params.businessId },
    },
    { idempotencyKey: params.idempotencyKey }
  );

  // With no live subscription there is no upcoming invoice to attach to, so
  // raise and charge a standalone one rather than letting the item sit forever.
  if (!(await hasActiveVendorSubscription(params.businessId))) {
    // Stripe defaults pending_invoice_items_behavior to "exclude", which would
    // finalise an empty £0 invoice and leave the fee item pending forever.
    const invoice = await stripe.invoices.create({
      customer: customerId,
      auto_advance: true,
      pending_invoice_items_behavior: "include",
    });
    if (invoice.id) await stripe.invoices.finalizeInvoice(invoice.id);
  }

  return invoiceItem.id;
}

/**
 * Refuses to sell a plan on a Price that does not match plans.ts: a stale env
 * var must never bill a business a different figure from the one every page
 * advertises. One retrieve per checkout is cheap insurance.
 */
async function assertPlanPriceMatchesCatalogue(
  stripe: Stripe,
  priceId: string,
  plan: PaidPlanId,
  interval: PlanInterval
): Promise<void> {
  const price = await stripe.prices.retrieve(priceId);
  if (!priceMatchesPlan(price, plan, interval)) {
    throw new Error(
      `${planPriceEnvKey(plan, interval)} (${priceId}) does not match the ${plan} ${interval} price in plans.ts (GBP). Fix the Stripe Price or the env var.`
    );
  }
}

function configuredPlanPrice(plan: PaidPlanId, interval: PlanInterval): string {
  const priceId = planPriceIdFor(plan, interval, planPriceEnv());
  if (!priceId) {
    throw new Error(`${planPriceEnvKey(plan, interval)} is not configured. Create the recurring GBP Price in Stripe and set it.`);
  }
  return priceId;
}

/**
 * Has this Stripe customer ever had a plan subscription (any status)? The
 * free trial is for a business's first paid plan only. A failure to ask
 * Stripe counts as "yes": never hand out a second trial by accident.
 */
async function hadPlanSubscriptionBefore(stripe: Stripe, customerId: string): Promise<boolean> {
  try {
    const env = planPriceEnv();
    for await (const sub of stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 })) {
      if (sub.metadata?.purpose === PLAN_SUBSCRIPTION_PURPOSE || sub.items.data.some((item) => isPlanPriceId(item.price?.id, env))) return true;
    }
    return false;
  } catch (error) {
    console.warn("[subscriptions] could not check earlier plan subscriptions:", error instanceof Error ? error.message : error);
    return true;
  }
}

const LIVE_PLAN_STATUSES = new Set(["trialing", "active", "past_due", "unpaid", "incomplete"]);

/** Is this subscription a Silver/Gold PLAN subscription? */
function isPlanSubscription(sub: Stripe.Subscription, env: ReturnType<typeof planPriceEnv>): boolean {
  return sub.metadata?.purpose === PLAN_SUBSCRIPTION_PURPOSE || sub.items.data.some((item) => isPlanPriceId(item.price?.id, env));
}

/**
 * L12. Returns true when `subscription` was a duplicate and has been
 * cancelled (and the business synced from the one that stays). Only looks at
 * subscriptions made in the last two days, so old ones cost no Stripe call.
 */
async function cancelIfDuplicatePlanSubscription(subscription: Stripe.Subscription): Promise<boolean> {
  if (!LIVE_PLAN_STATUSES.has(subscription.status)) return false;
  if (!subscription.created || subscription.created * 1000 < Date.now() - 2 * 24 * 60 * 60 * 1000) return false;
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id;
  if (!customerId) return false;
  const env = planPriceEnv();
  if (!isPlanSubscription(subscription, env)) return false;
  const stripe = getStripe();
  let keeper: Stripe.Subscription | null = null;
  for await (const other of stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 })) {
    if (other.id === subscription.id || !LIVE_PLAN_STATUSES.has(other.status) || !isPlanSubscription(other, env)) continue;
    if (other.metadata?.businessId && other.metadata.businessId !== subscription.metadata?.businessId) continue;
    const older = other.created < subscription.created || (other.created === subscription.created && other.id < subscription.id);
    if (older && (!keeper || other.created < keeper.created)) keeper = other;
  }
  if (!keeper) return false;
  console.warn("[subscriptions] cancelling duplicate plan subscription", subscription.id, "- keeping", keeper.id);
  // A trialing duplicate has charged nothing. A paid one is cancelled with
  // proration so Stripe credits the unused time to the customer balance.
  await stripe.subscriptions.cancel(subscription.id, subscription.status === "trialing" ? {} : { prorate: true, invoice_now: true });
  await syncSubscriptionFromStripe(keeper);
  return true;
}

/**
 * L12: before opening a plan Checkout, close the business's OTHER open plan
 * Checkout pages (another plan or interval), so two tabs cannot both be paid.
 * The same plan/interval reuses its session through the idempotency key.
 */
async function expireOtherOpenPlanSessions(stripe: Stripe, customerId: string, businessId: string, plan: string, interval: string): Promise<void> {
  try {
    for await (const session of stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 100 })) {
      const meta = session.metadata || {};
      if (meta.purpose !== PLAN_SUBSCRIPTION_PURPOSE || meta.businessId !== businessId) continue;
      if (meta.planId === plan && meta.interval === interval) continue;
      await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
    }
  } catch (error) {
    console.warn("[subscriptions] could not close other plan checkouts:", error instanceof Error ? error.message : error);
  }
}

/** One plan Checkout session per business/plan/interval per window (10 minutes). */
const PLAN_CHECKOUT_WINDOW_MS = 600_000;

export type PlanCheckoutResult =
  | { status: "checkout_required"; url: string }
  | { status: "changed"; planId: PaidPlanId; interval: PlanInterval }
  | { status: "unchanged" }
  | { status: "admin_assigned" };

/**
 * Buys or changes a Silver/Gold plan, for a business in any country (always
 * billed in GBP). The first paid plan comes with a two-month free trial.
 *
 *  - an admin-assigned tier that is still in force (no Stripe subscription
 *    behind it) is respected: self-serve purchase is refused, support changes it;
 *  - a live plan subscription is CHANGED in place - the item's Price is
 *    swapped and Stripe prorates the difference;
 *  - otherwise any leftover legacy seat subscription is released and a
 *    Checkout session in subscription mode is opened. The webhook maps the
 *    subscription onto plan_id (syncSubscriptionFromStripe).
 */
export async function startPlanCheckout(
  businessId: string,
  plan: PaidPlanId,
  interval: PlanInterval,
  options: { email?: string; origin?: string } = {}
): Promise<PlanCheckoutResult> {
  // Every country, the same plans (owner decision, 5 Dec 2026).
  const stripe = getStripe();
  const priceId = configuredPlanPrice(plan, interval);
  await assertPlanPriceMatchesCatalogue(stripe, priceId, plan, interval);

  let row = await readSubscription(businessId);
  const { data: planRow } = await getSupabaseAdmin()
    .from("vendor_subscriptions")
    .select("plan_id, plan_expires_at, status, stripe_subscription_id")
    .eq("business_id", businessId)
    .maybeSingle();

  if (row?.stripe_subscription_id && ENTITLED_STATUSES.has(String(row.status))) {
    const subscription = await stripe.subscriptions.retrieve(row.stripe_subscription_id);
    const planItem = findPlanItem(subscription);
    if (planItem) {
      if (planItem.price?.id === priceId) return { status: "unchanged" };
      const updated = await stripe.subscriptions.update(subscription.id, {
        items: [{ id: planItem.id, price: priceId }],
        proration_behavior: "create_prorations",
        metadata: { ...subscription.metadata, purpose: PLAN_SUBSCRIPTION_PURPOSE, businessId, planId: plan, interval },
      });
      await syncSubscriptionFromStripe(updated);
      return { status: "changed", planId: plan, interval };
    }
    // A live (retired) Turkey MEMBERSHIP: the business is on Gold while it
    // runs (migration 0064). Opening a plan beside it would bill both, so it
    // has to be cancelled first - from the billing portal or by support.
    if (findBaseItem(subscription)) throw new LegacyMembershipError();
    // Not a plan subscription - a leftover seat subscription. Clear it first.
    await releaseLegacySeatBilling(businessId);
    row = await readSubscription(businessId);
    if (row?.stripe_subscription_id && ENTITLED_STATUSES.has(String(row.status))) {
      throw new Error("This business already has another live subscription. Manage it from the billing portal first.");
    }
  }

  // Admin override in force with no Stripe subscription behind it.
  if (planRow && !planRow.stripe_subscription_id && (await resolveBusinessPlan(businessId)) !== "free") {
    return { status: "admin_assigned" };
  }

  const origin = options.origin || process.env.NEXT_PUBLIC_APP_URL || "";
  const customerId = await getOrCreateStripeCustomer(businessId, options.email || "");
  const metadata = { purpose: PLAN_SUBSCRIPTION_PURPOSE, businessId, planId: plan, interval };
  // Two months free on the FIRST Silver/Gold subscription (PAID_PLAN_TRIAL_MONTHS
  // in plans.ts). The card is collected now and first charged when the trial
  // ends; "trialing" is an entitled status, so the plan is on from day one.
  //
  // Every parameter of the session must be the same for the whole
  // idempotency window below: Stripe rejects a reused idempotency key whose
  // parameters changed, so a trial end taken from Date.now() made a second
  // click (or a retry) inside the window fail with an error. The trial is
  // counted from the END of the window, so it is never shorter than two
  // months.
  await expireOtherOpenPlanSessions(stripe, customerId, businessId, plan, interval);
  const checkoutWindow = Math.floor(Date.now() / PLAN_CHECKOUT_WINDOW_MS);
  const trialEnd = (await hadPlanSubscriptionBefore(stripe, customerId))
    ? null
    : trialEndUnix((checkoutWindow + 1) * PLAN_CHECKOUT_WINDOW_MS);
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${origin}/dashboard?tab=settings&plan=success`,
      cancel_url: `${origin}/dashboard?tab=settings&plan=cancelled`,
      metadata,
      subscription_data: { metadata, ...(trialEnd ? { trial_end: trialEnd } : {}) },
    },
    // One open session per business/plan/interval per 10 minutes, so a
    // double-click cannot open two subscriptions.
    { idempotencyKey: `plan-checkout-${businessId}-${plan}-${interval}-${checkoutWindow}` }
  );
  if (!session.url) throw new Error("Stripe did not return a checkout URL for the plan.");
  return { status: "checkout_required", url: session.url };
}

