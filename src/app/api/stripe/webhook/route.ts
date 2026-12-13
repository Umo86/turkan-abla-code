import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { releaseOrderReservation, settlePaidOrder } from "@/lib/commerceServer";
import { claimEvent, dispatchAccountEvent, finishEvent } from "@/lib/stripeAccountEvents";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { activateSearchBoost, deactivateSearchBoost, renewSearchBoost } from "@/lib/boostServer";
import { grantPlacementSlot, refundSoldOutSlot } from "@/lib/placementSlotsServer";
import { grantOfferBoost } from "@/lib/offersServer";
import { OFFER_VOUCHER_PURPOSE, OfferVoucherRefundedError, issueOfferVoucher } from "@/lib/offerVoucherServer";
import {
  markPaymentCanceled,
  markPaymentFailed,
  markPaymentProcessing,
  markPaymentSucceeded,
  recordChargeRefunds,
  syncConnectAccount,
} from "@/lib/paymentsServer";
import {
  SEAT_SUBSCRIPTION_PURPOSE,
  isVendorSubscriptionPurpose,
  recordSubscriptionInvoice,
  syncSubscriptionFromStripe,
} from "@/lib/subscriptionsServer";
import { addSmsCredits } from "@/lib/entitlements";
import { PLAN_SUBSCRIPTION_PURPOSE } from "@/lib/planBilling";
import { EMAIL_CREDITS_PURPOSE, EMAIL_PACKS, isEmailPackId, SMS_CREDITS_PURPOSE, STRIPE_SETUP_SERVICE_PURPOSE, TR_BASE_SUBSCRIPTION_PURPOSE } from "@/lib/billingCatalogue";
import { recordSetupPayment } from "@/lib/stripeSetupServiceServer";

/** Stripe reports subscription periods in seconds; we store milliseconds. */
function periodEndMs(subscription: Stripe.Subscription): number {
  // current_period_end moved from the subscription onto its items in the
  // 2025+ API versions stripe@22 pins; read both so the boost gets a real end
  // date instead of "now" (which made it expire the instant it was bought).
  const raw =
    (subscription as unknown as { current_period_end?: number }).current_period_end ??
    subscription.items?.data?.[0]?.current_period_end;
  return raw ? raw * 1000 : Date.now();
}

/** Reads the subscription id off an invoice across Stripe v22's type changes. */
function invoiceSubscriptionId(invoice: Stripe.Invoice): string | undefined {
  // invoice.subscription was removed; the id now lives under
  // invoice.parent.subscription_details. Keep the legacy read as a fallback.
  const raw =
    invoice.parent?.subscription_details?.subscription ??
    (invoice as Stripe.Invoice & { subscription?: string | Stripe.Subscription }).subscription;
  return typeof raw === "string" ? raw : raw?.id;
}

async function handleCompletedSession(session: Stripe.Checkout.Session) {
  const purpose = session.metadata?.purpose;

  // Paid promotion (platform revenue). Granting promotion is deliberately
  // server-only: businesses cannot write these fields themselves, so this
  // webhook and the confirm fallback are the sole paths that can award it.
  if (purpose === "offer_boost") {
    if (session.payment_status !== "paid") return;
    await grantOfferBoost({
      sessionId: session.id,
      offerId: String(session.metadata?.offerId || ""),
      businessId: String(session.metadata?.businessId || ""),
      amountMinor: session.amount_total ?? 0,
      currency: session.currency ?? "gbp",
    });
    return;
  }

  // A customer buying a deal. Issued here as well as in /api/checkout/confirm so
  // a buyer who pays and closes the tab still gets their voucher. Idempotent on
  // the session id; a sold-out deal is refunded inside issueOfferVoucher.
  // Sessions created before the purpose tag existed carry offerId without a
  // purpose or orderId, so those are accepted too.
  if (purpose === OFFER_VOUCHER_PURPOSE || (!purpose && !session.metadata?.orderId && session.metadata?.offerId)) {
    if (session.payment_status !== "paid") return;
    try {
      await issueOfferVoucher(session);
    } catch (error) {
      // Already refunded - nothing for a retry to fix.
      if (error instanceof OfferVoucherRefundedError) return;
      throw error;
    }
    return;
  }

  // There is deliberately no "offer_listing" branch. The £7 listing fee is
  // abolished - offers come with the plan and publish without payment - so no
  // session with that purpose is ever created again. A business whose offer is
  // still unpublished republishes it for free from the offers tab.

  // The £50 email blast: payment moves the campaign into the admin moderation
  // queue. Idempotent via the status guard + unique stripe_session_id column.
  if (purpose === "email_blast") {
    if (session.payment_status !== "paid") return;
    const campaignId = String(session.metadata?.campaignId || "");
    if (!campaignId) return;
    const { error } = await getSupabaseAdmin()
      .from("email_campaigns")
      .update({ status: "pending_approval", stripe_session_id: session.id })
      .eq("id", campaignId)
      .eq("status", "pending_payment");
    if (error) throw new Error(error.message);
    return;
  }

  if (purpose === "search_boost") {
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
    if (!subscriptionId) return;
    const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
    await activateSearchBoost({
      businessId: String(session.metadata?.businessId || ""),
      interval: session.metadata?.interval === "week" ? "week" : "month",
      subscriptionId,
      currentPeriodEnd: periodEndMs(subscription),
    });
    return;
  }

  // A Silver/Gold plan bought through Checkout: the sync maps the
  // subscription's Price onto vendor_subscriptions.plan_id. Legacy staff-seat
  // and (retired) Turkey membership subscriptions are only mirrored - nothing
  // new is ever sold with those purposes.
  if (purpose === SEAT_SUBSCRIPTION_PURPOSE || purpose === TR_BASE_SUBSCRIPTION_PURPOSE || purpose === PLAN_SUBSCRIPTION_PURPOSE) {
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
    if (!subscriptionId) return;
    const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
    await syncSubscriptionFromStripe(subscription);
    return;
  }

  // Marketplace placement slot (homepage / category), sold as a fixed 7- or
  // 30-day window against capped inventory. claim_placement_slot (via
  // grantPlacementSlot) is idempotent on the session id, so a redelivery
  // cannot extend the window twice - and it re-counts the surface under its
  // lock, so it can still refuse a payment the soft checkout check let through.
  if (purpose === "placement_boost") {
    if (session.payment_status !== "paid") return;
    const businessId = String(session.metadata?.businessId || "");
    if (!businessId) return;
    const outcome = await grantPlacementSlot({
      sessionId: session.id,
      businessId,
      kind: session.metadata?.kind === "homepage" ? "homepage" : "category",
      category: String(session.metadata?.category || "") || undefined,
      days: Number(session.metadata?.days || 7),
      amountMinor: session.amount_total ?? 0,
      currency: session.currency ?? "gbp",
    });
    // The hard check lost the race: money was taken for a slot that no longer
    // exists, so it goes straight back. The sold_out marker row means a
    // redelivered event returns 'duplicate' and cannot refund twice.
    if (outcome === "sold_out") await refundSoldOutSlot(session);
    return;
  }

  // Prepaid SMS credits. add_sms_credits is idempotent on the session id, so a
  // redelivered event cannot top the vendor up twice.
  if (purpose === SMS_CREDITS_PURPOSE) {
    if (session.payment_status !== "paid") return;
    const businessId = String(session.metadata?.businessId || "");
    const credits = Number(session.metadata?.credits || 0);
    if (!businessId || credits < 1) {
      console.warn("[webhook] sms_credits session missing businessId/credits:", session.id);
      return;
    }
    await addSmsCredits(businessId, credits, session.id);
    return;
  }

  // Prepaid CRM email credits. The credit count comes from the PACK in the
  // server catalogue, not from free-form metadata; add_email_credits is
  // idempotent on the session id, so a redelivered event cannot top up twice.
  if (purpose === EMAIL_CREDITS_PURPOSE) {
    if (session.payment_status !== "paid") return;
    const businessId = String(session.metadata?.businessId || "");
    const packId = session.metadata?.pack;
    if (!businessId || !isEmailPackId(packId)) {
      console.warn("[webhook] email_credits session missing businessId/pack:", session.id);
      return;
    }
    const { error } = await getSupabaseAdmin().rpc("add_email_credits", {
      p_business: businessId,
      p_quantity: EMAIL_PACKS[packId].credits,
      p_session_id: session.id,
    });
    if (error) throw new Error(error.message);
    return;
  }

  // r58: the paid "We set up Stripe for you" service (£9, platform account).
  // Recorded once per session (unique row); only that first call emails.
  if (purpose === STRIPE_SETUP_SERVICE_PURPOSE) {
    if (session.payment_status !== "paid") return;
    await recordSetupPayment(session);
    return;
  }

  // Existing product/basket orders.
  if (session.metadata?.orderId && session.payment_status === "paid") {
    // Fulfilled, or refunded when the order was cancelled while paying (M3).
    await settlePaidOrder(session.metadata.orderId, typeof session.payment_intent === "string" ? session.payment_intent : null);
  }
}

/**
 * Events from a business's OWN Stripe account (event.account is set): direct
 * charges made there by us through Connect. Handled by the code shared with
 * the own-keys endpoint (src/lib/stripeAccountEvents.ts).
 */
async function dispatchConnected(event: Stripe.Event, account: string): Promise<void> {
  await dispatchAccountEvent(event, { kind: "connect", ledger: account, stripe: getStripe(), requestOptions: { stripeAccount: account }, businessId: null });
}

async function dispatch(event: Stripe.Event): Promise<void> {
  if (event.account) {
    await dispatchConnected(event, event.account);
    return;
  }
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await handleCompletedSession(event.data.object);
      break;

    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const session = event.data.object;
      if (session.metadata?.orderId) {
        await releaseOrderReservation(session.metadata.orderId, event.type === "checkout.session.expired" ? "expired" : "failed");
      }
      break;
    }

    // ---- Booking payments on the platform (legacy destination charges) ----
    //
    // Klarna settles asynchronously: an intent can sit in `processing` and only
    // later become succeeded OR failed, so a booking is never treated as paid
    // until Stripe says succeeded here.
    case "payment_intent.processing":
      await markPaymentProcessing(event.data.object);
      break;

    case "payment_intent.succeeded":
      await markPaymentSucceeded(event.data.object);
      break;

    case "payment_intent.payment_failed":
      // Covers a declined Klarna authorization: last_payment_error carries the
      // reason, which is stored so the customer can be told and offered a card.
      await markPaymentFailed(event.data.object);
      break;

    case "payment_intent.canceled":
      await markPaymentCanceled(event.data.object);
      break;

    case "charge.refunded":
      await recordChargeRefunds(event.data.object);
      break;

    case "charge.refund.updated": {
      const refund = event.data.object;
      const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
      if (chargeId) {
        const charge = await getStripe().charges.retrieve(chargeId, { expand: ["refunds"] });
        await recordChargeRefunds(charge);
      }
      break;
    }

    // Connect capability changes. Without this a vendor whose payouts were later
    // disabled kept looking chargeable to the booking flow.
    case "account.updated":
      await syncConnectAccount(event.data.object);
      break;

    // ---- Subscriptions ----
    //
    // invoice.* and customer.subscription.* are shared between search boosts and
    // vendor SaaS plans, so every branch must check metadata.purpose first.
    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const subscription = event.data.object;
      if (isVendorSubscriptionPurpose(subscription.metadata?.purpose)) {
        await syncSubscriptionFromStripe(subscription);
      }
      break;
    }

    case "customer.subscription.deleted": {
      const subscription = event.data.object;
      if (subscription.metadata?.purpose === "search_boost") {
        await deactivateSearchBoost(subscription.id);
      } else if (isVendorSubscriptionPurpose(subscription.metadata?.purpose)) {
        // syncSubscriptionFromStripe maps a non-entitled status back to free.
        await syncSubscriptionFromStripe(subscription);
      }
      break;
    }

    case "invoice.paid": {
      const invoice = event.data.object;
      const subscriptionId = invoiceSubscriptionId(invoice);
      if (!subscriptionId) break;
      const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
      if (subscription.metadata?.purpose === "search_boost") {
        await renewSearchBoost(subscriptionId, periodEndMs(subscription));
      } else if (isVendorSubscriptionPurpose(subscription.metadata?.purpose)) {
        await syncSubscriptionFromStripe(subscription);
        const businessId = subscription.metadata?.businessId;
        if (businessId) await recordSubscriptionInvoice(invoice, businessId);
      }
      break;
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object;
      const subscriptionId = invoiceSubscriptionId(invoice);
      if (!subscriptionId) break;
      const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
      if (isVendorSubscriptionPurpose(subscription.metadata?.purpose)) {
        // Reflects past_due / unpaid, which drops the vendor to free features.
        await syncSubscriptionFromStripe(subscription);
        const businessId = subscription.metadata?.businessId;
        if (businessId) await recordSubscriptionInvoice(invoice, businessId);
      } else {
        await deactivateSearchBoost(subscriptionId);
      }
      break;
    }
  }
}

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  // Connect events (account.updated and friends) arrive from a SEPARATE Stripe
  // webhook endpoint with its own signing secret. Verify against whichever
  // matches, so configuring a Connect endpoint does not silently drop every
  // one of its deliveries at the signature check.
  const connectSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!secret) {
    // Loud on purpose: every Stripe event is being refused (orders, gift
    // cards, plans), and Stripe only retries for a few days.
    console.error("[stripe webhook] STRIPE_WEBHOOK_SECRET is not set - refusing every event with 503. Set it in the environment.");
    return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  }
  if (!signature) return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });

  let event: Stripe.Event;
  const payload = await request.text();
  try {
    event = getStripe().webhooks.constructEvent(payload, signature, secret);
  } catch (primaryError) {
    if (connectSecret) {
      try {
        event = getStripe().webhooks.constructEvent(payload, signature, connectSecret);
      } catch {
        console.error("stripe webhook signature error (both secrets):", primaryError);
        return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
      }
    } else {
      console.error("stripe webhook signature error:", primaryError);
      return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
    }
  }

  try {
    const fresh = await claimEvent(event);
    if (!fresh) return NextResponse.json({ received: true, duplicate: true });
  } catch (error) {
    // Can't establish idempotency - fail loudly so Stripe retries rather than
    // risk processing the same event twice.
    console.error("stripe webhook claim error:", event.id, error);
    return NextResponse.json({ error: "Could not record this event." }, { status: 500 });
  }

  try {
    await dispatch(event);
    await finishEvent(event.id);
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("stripe webhook error:", event.type, event.id, error);
    await finishEvent(event.id, error).catch((cleanupError) =>
      console.error("stripe webhook claim cleanup failed:", event.id, cleanupError)
    );
    // 500 (not 400) so Stripe retries a transient failure.
    // The detail is in the log above; the response never echoes it (it can
    // carry Stripe or database text, e.g. from an automatic refund).
    return NextResponse.json({ error: "Webhook handler failed." }, { status: 500 });
  }
}
