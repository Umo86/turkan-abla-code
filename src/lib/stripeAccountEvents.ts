import "server-only";

import type Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { assertDirectOrderSession, releaseOrderReservation, settlePaidOrder } from "@/lib/commerceServer";
import { OFFER_VOUCHER_PURPOSE, OfferVoucherRefundedError, issueOfferVoucher } from "@/lib/offerVoucherServer";
import {
  disconnectConnectAccount,
  markPaymentCanceled,
  markPaymentFailed,
  markPaymentProcessing,
  markPaymentSucceeded,
  recordChargeRefunds,
  syncConnectAccount,
  type LedgerScope,
} from "@/lib/paymentsServer";
import { syncOwnKeysAccount } from "@/lib/businessStripeKeysServer";
import { ownKeysAccountOf } from "@/lib/connectRouting";

/**
 * Events from a business's OWN Stripe account, shared by the two ways they
 * arrive (r58 refactor of src/app/api/stripe/webhook/route.ts):
 *
 *   connect   the platform's Connect endpoint (event.account set): direct
 *             charges made on an owner-controlled Connect account.
 *   own_keys  /api/stripe/business-webhook/[businessId]: charges made with
 *             the business's own API keys, verified with that business's
 *             signing secret and re-read from Stripe with its key.
 *
 * Either way the account is the business's, so it also emits events for
 * everything else the business does with Stripe. Only what we created is
 * acted on: ledger lookups are by ids we stored, and a Checkout session is
 * only trusted after its order / offer is matched to the business that owns
 * the account. Own-keys events are additionally scoped to that one business.
 */
export interface AccountEventContext {
  kind: "connect" | "own_keys";
  /** The ledger value charges on this account carry: "acct_..." or "own:acct_...". */
  ledger: string;
  /** Client that can read this account's objects. */
  stripe: Stripe;
  requestOptions: { stripeAccount?: string };
  /** own_keys: the business the endpoint belongs to. */
  businessId: string | null;
}

/**
 * Claims an event so a redelivery is a no-op.
 *
 * Stripe retries on any non-2xx and can deliver the same event twice even after
 * a 200, so without this guard a replayed payment_intent.succeeded would
 * double-count a vendor relationship's lifetime totals. Returns false when the
 * event has already been handled. `claimId` defaults to the event id.
 */
export async function claimEvent(event: Stripe.Event, claimId: string = event.id): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("stripe_webhook_events")
    .upsert({ id: claimId, type: event.type }, { onConflict: "id", ignoreDuplicates: true })
    .select("id");

  if (error) throw new Error(error.message);
  // ignoreDuplicates returns no rows when the id already existed.
  return Array.isArray(data) && data.length > 0;
}

export async function finishEvent(claimId: string, failure?: unknown): Promise<void> {
  const admin = getSupabaseAdmin();
  if (failure) {
    // Drop the claim so Stripe's retry can have another go at it.
    await admin.from("stripe_webhook_events").delete().eq("id", claimId);
    return;
  }
  await admin.from("stripe_webhook_events").update({ processed_at: new Date().toISOString() }).eq("id", claimId);
}

export async function dispatchAccountEvent(event: Stripe.Event, ctx: AccountEventContext): Promise<void> {
  const scope: LedgerScope | undefined = ctx.kind === "own_keys" && ctx.businessId ? { businessId: ctx.businessId } : undefined;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      if (session.payment_status !== "paid") return;
      // An own-keys endpoint only ever acts for its own business.
      if (scope && String(session.metadata?.businessId || "") !== scope.businessId) return;
      const purpose = session.metadata?.purpose;
      if (purpose === OFFER_VOUCHER_PURPOSE) {
        try {
          await issueOfferVoucher(session, ctx.ledger);
        } catch (error) {
          if (error instanceof OfferVoucherRefundedError) return;
          throw error;
        }
        return;
      }
      const orderId = session.metadata?.orderId;
      if (orderId && !purpose) {
        await assertDirectOrderSession(orderId, session, ctx.ledger);
        await settlePaidOrder(orderId, typeof session.payment_intent === "string" ? session.payment_intent : null);
      }
      return;
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const session = event.data.object;
      const orderId = session.metadata?.orderId;
      if (!orderId) return;
      // Only a session that really is this order's (a business could make one
      // naming any order id): releasing someone else's reservation is refused.
      const { data: order } = await getSupabaseAdmin().from("orders").select("business_id, stripe_session_id, stripe_direct_account").eq("id", orderId).maybeSingle();
      if (scope && String(order?.business_id || "") !== scope.businessId) return;
      if (order?.stripe_session_id === session.id && order.stripe_direct_account === ctx.ledger) {
        await releaseOrderReservation(orderId, event.type === "checkout.session.expired" ? "expired" : "failed");
      }
      return;
    }
    // Ledger lookups are by PaymentIntent id, which only matches intents we
    // created - the business's other payments find no row and change nothing.
    case "payment_intent.processing":
      await markPaymentProcessing(event.data.object, scope);
      return;
    case "payment_intent.succeeded":
      await markPaymentSucceeded(event.data.object, scope);
      return;
    case "payment_intent.payment_failed":
      await markPaymentFailed(event.data.object, scope);
      return;
    case "payment_intent.canceled":
      await markPaymentCanceled(event.data.object, scope);
      return;
    case "charge.refunded":
      await recordChargeRefunds(event.data.object, scope);
      return;
    case "charge.refund.updated": {
      const refund = event.data.object;
      const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
      if (chargeId) {
        const charge = await ctx.stripe.charges.retrieve(chargeId, { expand: ["refunds"] }, ctx.requestOptions);
        await recordChargeRefunds(charge, scope);
      }
      return;
    }
    case "account.updated":
      if (ctx.kind === "own_keys") {
        if (ctx.businessId && event.data.object.id === ownKeysAccountOf(ctx.ledger)) await syncOwnKeysAccount(ctx.businessId, event.data.object);
        return;
      }
      // Only the account this event came from (defence in depth).
      if (event.data.object.id === ctx.ledger) await syncConnectAccount(event.data.object);
      return;
    // The owner disconnected us from their own Connect account: stop offering
    // card payments at once (customers fall back to paying at the salon).
    case "account.application.deauthorized":
      if (ctx.kind === "connect") await disconnectConnectAccount(ctx.ledger);
      return;
    default:
      // Subscriptions, invoices and anything else on the business's own
      // account are the business's business, not ours.
      return;
  }
}
