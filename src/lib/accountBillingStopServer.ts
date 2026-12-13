import "server-only";

import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripeClient";
import type { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  BillingStopError,
  hasBillingToStop,
  stopBusinessBilling,
  type BillingStopResult,
  type BusinessBillingSources,
  type StripeSubscriptionsClient,
} from "@/lib/accountBillingStop";

type Admin = ReturnType<typeof getSupabaseAdmin>;

/**
 * Where a business's recurring Stripe billing is recorded (see
 * src/lib/accountBillingStop.ts for the full list and why the one-off
 * purchases are not here). A read failure throws: without the ids we cannot
 * know the owner will stop being billed, so the deletion must not go ahead.
 */
export async function readBusinessBillingSources(
  admin: Admin,
  businessId: string,
  profileCustomerId: string | null | undefined
): Promise<BusinessBillingSources> {
  const [plan, business] = await Promise.all([
    admin.from("vendor_subscriptions").select("stripe_customer_id, stripe_subscription_id").eq("business_id", businessId).maybeSingle(),
    admin.from("businesses").select("extra").eq("id", businessId).maybeSingle(),
  ]);
  if (plan.error) throw new Error(plan.error.message);
  if (business.error) throw new Error(business.error.message);
  const extra = (business.data?.extra && typeof business.data.extra === "object" ? business.data.extra : {}) as Record<string, unknown>;
  const boost = (extra.searchBoost && typeof extra.searchBoost === "object" ? extra.searchBoost : {}) as Record<string, unknown>;
  return {
    businessId,
    subscriptionIds: [
      plan.data?.stripe_subscription_id as string | null | undefined,
      typeof boost.subscriptionId === "string" ? boost.subscriptionId : null,
    ],
    customerIds: [plan.data?.stripe_customer_id as string | null | undefined, profileCustomerId],
  };
}

/**
 * Cancels every Stripe subscription of a business that is deleting its
 * account, then marks the local copies. Throws (BillingStopError, a database
 * error, or "Stripe is not configured" when there is something to cancel)
 * if billing could not be confirmed stopped - the caller then stops the
 * deletion and the owner can retry safely.
 *
 * NOT touched, deliberately:
 *   - the Stripe CONNECT account (payouts still owed and refunds of past
 *     bookings may need it). It stays in Stripe; the owner/admin closes it
 *     from the Stripe Dashboard once nothing is pending.
 *   - the vendor's billing CUSTOMER object (vendor_subscriptions
 *     .stripe_customer_id). With no subscription left it bills nothing, but
 *     it still holds the owner's email in Stripe - an owner decision.
 */
export async function stopBusinessBillingForDeletion(
  admin: Admin,
  businessId: string,
  profileCustomerId: string | null | undefined,
  stripeClient?: StripeSubscriptionsClient
): Promise<BillingStopResult> {
  const sources = { ...(await readBusinessBillingSources(admin, businessId, profileCustomerId)), attempt: randomUUID() };
  if (!hasBillingToStop(sources)) return { cancelled: [], alreadyEnded: [] };

  const stripe = stripeClient ?? (getStripe() as Stripe as unknown as StripeSubscriptionsClient);
  let result: BillingStopResult;
  try {
    result = await stopBusinessBilling(stripe, sources);
  } catch (error) {
    // Some items stopped, some did not (round-4 F2): record the ones that
    // did, so the local copies match Stripe, then stop the deletion.
    if (error instanceof BillingStopError) await markStoppedItems(admin, businessId, sources, error.partial);
    throw error;
  }

  // Local copies follow Stripe (the customer.subscription.deleted webhook
  // will say the same later). Best-effort: Stripe has already stopped billing.
  const nowIso = new Date().toISOString();
  const marks = await Promise.all([
    admin
      .from("vendor_subscriptions")
      .update({ status: "canceled", cancel_at_period_end: false, updated_at: nowIso })
      .eq("business_id", businessId)
      .neq("status", "canceled"),
    // Homepage/category placements are paid once, but a deleted business must
    // not keep holding a slot: the slot ends now (frees it for others).
    admin
      .from("placement_slots")
      .update({ ends_at: nowIso })
      .eq("business_id", businessId)
      .eq("status", "active")
      .gt("ends_at", nowIso),
  ]);
  for (const mark of marks) {
    if (mark.error) console.warn("[account delete] local billing mark:", mark.error.message);
  }
  try {
    const { data } = await admin.from("businesses").select("extra").eq("id", businessId).maybeSingle();
    const extra = (data?.extra && typeof data.extra === "object" ? data.extra : null) as Record<string, unknown> | null;
    const boost = extra?.searchBoost as Record<string, unknown> | undefined;
    if (extra && boost && boost.active === true) {
      const { error } = await admin.from("businesses").update({ extra: { ...extra, searchBoost: { ...boost, active: false } } }).eq("id", businessId);
      if (error) console.warn("[account delete] search boost mark:", error.message);
    }
  } catch (error) {
    console.warn("[account delete] search boost mark:", error instanceof Error ? error.message : error);
  }
  return result;
}


/**
 * After a PARTIAL stop: marks only the items Stripe confirmed ended (the plan
 * row and/or the search boost), leaving anything still billing as it is.
 */
async function markStoppedItems(
  admin: Admin,
  businessId: string,
  sources: BusinessBillingSources,
  partial: BillingStopResult
): Promise<void> {
  const ended = new Set([...partial.cancelled, ...partial.alreadyEnded]);
  if (ended.size === 0) return;
  const nowIso = new Date().toISOString();
  const [planId, boostId] = sources.subscriptionIds;
  try {
    if (planId && ended.has(planId)) {
      const { error } = await admin
        .from("vendor_subscriptions")
        .update({ status: "canceled", cancel_at_period_end: false, updated_at: nowIso })
        .eq("business_id", businessId)
        .eq("stripe_subscription_id", planId);
      if (error) console.warn("[account delete] partial plan mark:", error.message);
    }
    if (boostId && ended.has(boostId)) {
      const { data } = await admin.from("businesses").select("extra").eq("id", businessId).maybeSingle();
      const extra = (data?.extra && typeof data.extra === "object" ? data.extra : null) as Record<string, unknown> | null;
      const boost = extra?.searchBoost as Record<string, unknown> | undefined;
      if (extra && boost && boost.active === true) {
        const { error } = await admin.from("businesses").update({ extra: { ...extra, searchBoost: { ...boost, active: false } } }).eq("id", businessId);
        if (error) console.warn("[account delete] partial boost mark:", error.message);
      }
    }
  } catch (error) {
    console.warn("[account delete] partial mark:", error instanceof Error ? error.message : error);
  }
}
