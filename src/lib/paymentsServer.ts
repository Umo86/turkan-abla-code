import "server-only";

import type Stripe from "stripe";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { toPlanId } from "@/lib/plans";
import { BOOKING_PAYMENT_METHOD_TYPES, klarnaOnIntent } from "@/lib/klarna";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import {
  isBelowOnlineMinimum,
  ledgerFor,
  minOnlineBookingMinor,
  type BookingChannel,
  type CustomerTier,
} from "@/lib/onlineCharge";
import { chargeRouting, ownKeysChargeRouting, isOwnKeysLedger, type ChargeRouting, type ConnectAccountKind, connectAccountKind } from "@/lib/connectRouting";
import { choosePaymentRoute } from "@/lib/businessStripeKeys";
import { OwnKeysUnavailableError, loadOwnKeys, withOwnCardStateFor, ownKeysCustomerFor, stripeForLedger, type OwnKeysClient } from "@/lib/businessStripeKeysServer";
import { effectivePaymentMethodsForRow } from "@/lib/paymentMethods";
import { businessMovedTooLate, cancellationRefundMinor, noShowFeeFromSnapshot } from "@/lib/bookingRules";
import { marketOf, stripeCurrency, takesOnlinePayments } from "@/lib/markets";
import { formatMoney } from "@/lib/i18n/format";
import { withManualRefundDue } from "@/lib/manualRefund";
import { isAlreadyRefundedError } from "@/lib/stripeRefundErrors";

/**
 * Customer card payments to a business, plus the webhook-side ledger writes.
 *
 * NO COMMISSION (src/lib/onlineCharge.ts): the customer pays the listed price
 * and the business receives all of it. No PaymentIntent here ever carries an
 * application fee.
 *
 * Where the charge is made (src/lib/connectRouting.ts):
 *   - an owner-controlled ("standard") account: a DIRECT charge on the
 *     business's own Stripe account (`stripeAccount`); Stripe's processing
 *     fee is the business's, between it and Stripe;
 *   - a legacy Express account: a destination charge transferred in full.
 * The connected account a direct charge lives on is frozen onto the ledger
 * row (stripe_direct_account) so reads and refunds go to the same place.
 *
 * Customer payments are taken in the BUSINESS's market currency: GBP for UK
 * businesses, EUR for EU/EEA businesses (src/lib/markets.ts). Turkish
 * businesses cannot have a Stripe account, so take no card payments. Booking
 * intents are card only (src/lib/klarna.ts explains why).
 */

export interface CreateBookingPaymentInput {
  bookingId: string;
  businessId: string;
  customerId: string;
  /** Amount to charge, minor units. Must come from a trusted server-side record. */
  grossMinor: number;
  /** How the booking reached the vendor (reporting only). */
  channel?: BookingChannel;
  customerEmail?: string | null;
  description?: string;
  /**
   * "full" charges the whole booking online; "deposit" charges only a partial
   * deposit (grossMinor is the DEPOSIT). For a deposit the booking's own
   * price_minor must NOT be overwritten with the deposit - the customer still
   * owes the full price, the rest at the salon.
   */
  kind?: "full" | "deposit";
}

export interface BookingPaymentResult {
  paymentId: string;
  clientSecret: string;
  paymentIntentId: string;
  tier: CustomerTier;
  grossMinor: number;
  commissionMinor: number;
  vendorNetMinor: number;
  /** True when the created intent actually lists Klarna - drives the checkout note. */
  klarnaAvailable: boolean;
  /**
   * The business's own Stripe account the intent lives on (direct charge),
   * or null (platform). The browser must initialise Stripe.js with it as
   * `stripeAccount`, or the client secret will not be found.
   */
  stripeAccount: string | null;
  /**
   * r58: the business's OWN publishable key when the intent was made with
   * its own Stripe keys (then stripeAccount is null). The browser loads
   * Stripe.js with this key instead of the platform's.
   */
  publishableKey: string | null;
}

/** r58: restricts webhook ledger writes to one business (own-keys endpoint). */
export interface LedgerScope {
  businessId: string;
}

interface VendorConnectAccount {
  accountId: string;
  /** "standard" (owner-controlled, direct charges) or legacy "express". */
  kind: ConnectAccountKind;
  chargesEnabled: boolean;
  /** Lower-case Stripe currency of the business's market ("gbp" / "eur"). */
  currency: "gbp" | "eur" | "try";
  /** False outside the Stripe Connect countries (src/lib/markets.ts). */
  onlinePayments: boolean;
  /**
   * The business offers card payments right now: it chose card (or both),
   * its country allows it and its account can take charges.
   */
  cardEnabled: boolean;
}

/** Reads the vendor's Connect state from the trusted server record. */
export async function getVendorConnectAccount(businessId: string): Promise<VendorConnectAccount | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select("stripe_connect_account_id, stripe_connect_account_type, stripe_connect_charges_enabled, matching_profile, payment_methods")
    .eq("id", businessId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  const accountId = data?.stripe_connect_account_id as string | undefined;
  if (!accountId) return null;
  const market = marketOf(((data?.matching_profile ?? {}) as Record<string, unknown>).country);
  return {
    accountId,
    kind: connectAccountKind(data?.stripe_connect_account_type),
    chargesEnabled: data?.stripe_connect_charges_enabled === true,
    currency: stripeCurrency(market.bookingCurrency),
    onlinePayments: takesOnlinePayments(((data?.matching_profile ?? {}) as Record<string, unknown>).country),
    cardEnabled: effectivePaymentMethodsForRow(data).card,
  };
}

/**
 * r58: how this business takes card payments, by precedence: its own Stripe
 * keys > Stripe Connect > none (cash only). Use this - not
 * getVendorConnectAccount, which stays Connect-only (instant payouts) - for
 * anything that CHARGES a customer.
 */
export interface VendorPaymentAccount extends VendorConnectAccount {
  route: "own_keys" | "connect";
  /** own_keys: the business's own client and publishable key. */
  own: OwnKeysClient | null;
}

export async function getVendorPaymentAccount(businessId: string): Promise<VendorPaymentAccount | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select("stripe_connect_account_id, stripe_connect_account_type, stripe_connect_charges_enabled, matching_profile, payment_methods")
    .eq("id", businessId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // Own keys only when they can really be used HERE (saved, feature on, this
  // site's mode, decryptable - loadOwnKeys answers null otherwise, and null
  // before migration 0069). Unusable keys fall back to Connect, else cash.
  const own = await loadOwnKeys(businessId);
  const route = choosePaymentRoute({
    ownKeys: own ? { present: true, featureOn: true, mode: own.mode, siteMode: own.mode } : null,
    connect: { accountId: (data?.stripe_connect_account_id as string | null) ?? null },
  });
  if (route === "cash") return null;
  const country = ((data?.matching_profile ?? {}) as Record<string, unknown>).country;
  const market = marketOf(country);
  const base = {
    currency: stripeCurrency(market.bookingCurrency),
    onlinePayments: takesOnlinePayments(country),
  };
  if (route === "own_keys" && own) {
    return {
      ...base,
      route,
      own,
      accountId: own.accountId,
      kind: "standard",
      chargesEnabled: own.chargesEnabled,
      cardEnabled: effectivePaymentMethodsForRow({ ...data, stripe_connect_charges_enabled: false, own_stripe_charges_enabled: own.chargesEnabled }).card,
    };
  }
  const accountId = String(data?.stripe_connect_account_id);
  return {
    ...base,
    route: "connect",
    own: null,
    accountId,
    kind: connectAccountKind(data?.stripe_connect_account_type),
    chargesEnabled: data?.stripe_connect_charges_enabled === true,
    cardEnabled: effectivePaymentMethodsForRow({ ...data, own_stripe_charges_enabled: null }).card,
  };
}

/** The Stripe client and routing for a NEW charge for this vendor. */
export function chargeLocationFor(vendor: VendorPaymentAccount): { stripe: Stripe; routing: ChargeRouting; publishableKey: string | null } {
  if (vendor.route === "own_keys" && vendor.own) {
    return { stripe: vendor.own.stripe, routing: ownKeysChargeRouting(vendor.own.accountId), publishableKey: vendor.own.publishableKey };
  }
  return { stripe: getStripe(), routing: chargeRouting(vendor.accountId, vendor.kind), publishableKey: null };
}

/**
 * "New" or "repeat" for this customer AT THIS VENDOR.
 *
 * Resolved once here and then frozen onto the payment row: a refund must
 * reverse exactly what was charged, and the customer may have become 'repeat'
 * in between. Never recompute this from the webhook.
 */
export async function resolveCustomerTier(customerId: string, businessId: string): Promise<CustomerTier> {
  const { data, error } = await getSupabaseAdmin().rpc("resolve_customer_tier", {
    p_customer: customerId,
    p_business: businessId,
  });

  if (error) throw new Error(error.message);
  return data === "repeat" ? "repeat" : "new";
}

/**
 * Creates (or reuses) the PaymentIntent for a booking and writes the ledger row.
 *
 * Idempotent per booking: a second call returns the existing intent's client
 * secret rather than charging twice.
 */
export async function createBookingPaymentIntent(
  input: CreateBookingPaymentInput
): Promise<BookingPaymentResult> {
  const admin = getSupabaseAdmin();
  const idempotencyKey = `booking-pi-${input.bookingId}`;

  const channel: BookingChannel = input.channel ?? "marketplace";

  // Reuse an in-flight intent instead of creating a second charge.
  const { data: existing } = await admin
    .from("booking_payments")
    .select("id, stripe_payment_intent_id, stripe_direct_account, customer_tier, channel, gross_minor, commission_minor, vendor_net_minor, commission_rate, plan_at_charge")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (existing?.stripe_payment_intent_id) {
    const directAccount = (existing.stripe_direct_account as string | null) ?? null;
    // Read where it was made: the business's own key for an own-keys charge.
    const prior = await stripeForLedger(directAccount, input.businessId);
    const priorIntent = await prior.stripe.paymentIntents.retrieve(existing.stripe_payment_intent_id as string, {}, prior.requestOptions);
    const priorOwn = isOwnKeysLedger(directAccount) ? await loadOwnKeys(input.businessId) : null;
    if (priorIntent.client_secret) {
      return {
        paymentId: existing.id as string,
        clientSecret: priorIntent.client_secret,
        paymentIntentId: priorIntent.id,
        tier: existing.customer_tier as CustomerTier,
        grossMinor: Number(existing.gross_minor),
        commissionMinor: Number(existing.commission_minor),
        vendorNetMinor: Number(existing.vendor_net_minor),
        klarnaAvailable: klarnaOnIntent(priorIntent.payment_method_types),
        stripeAccount: isOwnKeysLedger(directAccount) ? null : directAccount,
        publishableKey: priorOwn?.publishableKey ?? null,
      };
    }
  }

  const vendor = await getVendorPaymentAccount(input.businessId);
  if (!vendor) throw new Error("This business has not connected its Stripe account yet, so it cannot take card payments.");
  if (!vendor.onlinePayments) throw new Error("This business takes payment at the salon only.");
  if (!vendor.chargesEnabled) throw new Error("This business's Stripe account is not ready to accept payments yet.");
  if (!vendor.cardEnabled) throw new Error("This business takes payment at the salon only.");
  const currency = vendor.currency;

  if (isBelowOnlineMinimum(input.grossMinor, currency)) {
    throw new Error(
      `Online payment is only available for bookings of ${formatMoney(minOnlineBookingMinor(currency), currency)} or more. Please pay in salon.`
    );
  }

  let paymentRowId: string;
  let split: ReturnType<typeof ledgerFor>;
  // Where this charge is made. A row that already exists keeps the account it
  // was opened for (the business may have reconnected since).
  const location = chargeLocationFor(vendor);
  let stripe = location.stripe;
  let routing = location.routing;
  let publishableKey = location.publishableKey;

  if (existing) {
    // A row exists but its Stripe intent never landed. Reuse the tier and split
    // ALREADY FROZEN on that row rather than re-resolving: the customer may have
    // become 'repeat' in the meantime, and Stripe rejects a reused idempotency
    // key whose parameters have changed.
    paymentRowId = existing.id as string;
    const frozenChannel = (existing.channel as BookingChannel) ?? "marketplace";
    const frozenPlan = toPlanId(existing.plan_at_charge);
    split = ledgerFor(Number(existing.gross_minor), existing.customer_tier as CustomerTier, frozenChannel, frozenPlan);
    const frozenDirect = (existing.stripe_direct_account as string | null) ?? null;
    if (isOwnKeysLedger(frozenDirect)) {
      // Made for the business's own account: only ever retried there.
      const own = await loadOwnKeys(input.businessId);
      if (!own || `own:${own.accountId}` !== frozenDirect) throw new Error("This business's payment settings changed. Please start the booking again.");
      stripe = own.stripe;
      routing = ownKeysChargeRouting(own.accountId);
      publishableKey = own.publishableKey;
    } else if (vendor.route === "own_keys") {
      throw new Error("This business's payment settings changed. Please start the booking again.");
    } else {
      stripe = getStripe();
      publishableKey = null;
      routing = frozenDirect ? chargeRouting(frozenDirect, "standard") : chargeRouting(vendor.accountId, "express");
    }
  } else {
    const tier = await resolveCustomerTier(input.customerId, input.businessId);
    const plan = await resolveBusinessPlan(input.businessId);
    split = ledgerFor(input.grossMinor, tier, channel, plan);
    const { data, error } = await admin
      .from("booking_payments")
      .insert({
        booking_id: input.bookingId,
        business_id: input.businessId,
        customer_id: input.customerId,
        stripe_connect_account_id: vendor.accountId,
        stripe_direct_account: routing.directAccount,
        currency: currency,
        gross_minor: split.grossMinor,
        customer_tier: split.tier,
        channel: split.channel,
        plan_at_charge: split.plan,
        commission_rate: split.rate,
        commission_minor: split.commissionMinor,
        vendor_net_minor: split.vendorNetMinor,
        status: "requires_payment_method",
        kind: input.kind ?? "full",
        idempotency_key: idempotencyKey,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    paymentRowId = data.id as string;
  }

  const intent = await stripe.paymentIntents.create(
    {
      amount: split.grossMinor,
      currency: currency,
      // Card only (src/lib/klarna.ts). Explicit rather than automatic, so the
      // checkout never shows a method the business has not agreed to.
      payment_method_types: [...BOOKING_PAYMENT_METHOD_TYPES],

      // No application_fee_amount, ever: the business receives the whole
      // charge. Direct charge on the business's own account, or (legacy
      // Express) a destination charge transferred in full.
      ...routing.intentData,

      // Klarna does NOT support setup_future_usage - never save this method.
      receipt_email: input.customerEmail || undefined,
      description: input.description,
      metadata: {
        purpose: "booking",
        bookingId: input.bookingId,
        businessId: input.businessId,
        customerId: input.customerId,
        customerTier: split.tier,
        channel: split.channel,
        paymentId: paymentRowId,
      },
    },
    { idempotencyKey, ...routing.requestOptions }
  );

  const { error: updateError } = await admin
    .from("booking_payments")
    .update({ stripe_payment_intent_id: intent.id, status: mapIntentStatus(intent.status) })
    .eq("id", paymentRowId);
  if (updateError) throw new Error(updateError.message);

  await admin
    .from("bookings")
    .update({
      payment_id: paymentRowId,
      payment_status: "pending",
      // A deposit charge must NOT shrink the booking to the deposit amount:
      // the customer still owes the full price (rest in cash). Only a full
      // charge sets price_minor to what was charged.
      ...(input.kind === "deposit" ? {} : { price_minor: split.grossMinor }),
      currency: currency,
    })
    .eq("id", input.bookingId);

  if (!intent.client_secret) throw new Error("Stripe did not return a client secret for this payment.");

  return {
    paymentId: paymentRowId,
    clientSecret: intent.client_secret,
    paymentIntentId: intent.id,
    tier: split.tier,
    grossMinor: split.grossMinor,
    commissionMinor: split.commissionMinor,
    vendorNetMinor: split.vendorNetMinor,
    klarnaAvailable: klarnaOnIntent(intent.payment_method_types),
    // Stripe.js: the business's own publishable key (no account header) for
    // own keys; the platform key + stripeAccount for a Connect direct charge.
    stripeAccount: isOwnKeysLedger(routing.directAccount) ? null : routing.directAccount,
    publishableKey,
  };
}

/**
 * Charges a no-show fee against the customer's saved card, off-session.
 *
 * Called when a booking is marked `no_show`. Returns null (never throws) when
 * there is no policy, no saved card, or the charge is declined - a failed fee
 * must not block the vendor from recording the no-show.
 *
 * Card only: Klarna has no off-session reuse, so a booking paid by Klarna has no
 * reusable payment method here.
 */
export async function chargeNoShowFee(bookingId: string): Promise<string | null> {
  const admin = getSupabaseAdmin();

  const { data: booking } = await admin
    .from("bookings")
    .select("id, business_id, customer_id, service_id, price_minor, channel, service_name, created_by, policy_agreed_at, start_ms, extra")
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking?.business_id || !booking.customer_id) return null;

  // Off-session charges are a mandate the CUSTOMER gave us, so two things must
  // both be true before any saved card is touched:
  //   1. the booking was created by the customer themselves (created_by =
  //      customer_id) - a booking the business wrote into its own calendar is
  //      not something the customer ever agreed to be billed for, and without
  //      this check a business could invent bookings against any account and
  //      charge their card by marking them no_show;
  //   2. the customer explicitly accepted the cancellation/no-show policy in
  //      the booking flow (policy_agreed_at) - the mandate Stripe requires for
  //      merchant-initiated transactions and UK consumer law requires for any
  //      post-hoc fee.
  // Legacy rows predating these columns have neither and are deliberately not
  // chargeable.
  if (!booking.created_by || String(booking.created_by) !== String(booking.customer_id)) return null;
  if (!booking.policy_agreed_at) return null;
  // The business moved this appointment with less than a day's notice: the
  // customer never had a fair chance to attend the time they are billed for.
  if (businessMovedTooLate(booking.extra, Number(booking.start_ms))) return null;

  const { data: businessRow } = await admin
    .from("businesses")
    .select("stripe_connect_account_id, stripe_connect_account_type, stripe_connect_charges_enabled, matching_profile, payment_methods")
    .eq("id", booking.business_id)
    .maybeSingle();
  // Own keys' card state from the USABLE keys (works before 0069, G1/G3).
  const business = businessRow ? await withOwnCardStateFor(String(booking.business_id), businessRow) : null;
  // Same rule as booking payments: the business's market currency, never an
  // online charge where card payments do not exist (Turkey), and only for a
  // business that offers card payments - a cash-only business has no card
  // fees of any kind.
  const noShowCountry = ((business?.matching_profile ?? {}) as Record<string, unknown>).country;
  const noShowMarket = marketOf(noShowCountry);
  if (!takesOnlinePayments(noShowCountry)) return null;
  if (!effectivePaymentMethodsForRow(business).card) return null;
  const noShowCurrency = stripeCurrency(noShowMarket.bookingCurrency);

  // The no-show fee is the deposit figure FROZEN onto the booking when the
  // customer agreed to the policy (extra.noShowSnapshot, see bookingRules.ts),
  // never the service's current config: a business could otherwise raise the
  // deposit or reprice the service after the fact and bill the higher figure.
  // A booking without a snapshot (legacy rows) is not chargeable.
  const snapshot = noShowFeeFromSnapshot(booking.extra);
  const feeMinor = snapshot.feeMinor;
  if (snapshot.currency && snapshot.currency !== noShowCurrency) return null;
  if (!Number.isFinite(feeMinor) || feeMinor <= 0) return null;
  if (isBelowOnlineMinimum(feeMinor, noShowCurrency)) return null;

  // The fee equals the deposit, so a customer who already paid that deposit (or
  // the full price, or an earlier no-show fee) must not be charged it again.
  // Without this, marking a deposit-paid booking no_show billed the deposit twice.
  const { data: priorPayments, error: priorError } = await admin
    .from("booking_payments")
    .select("id")
    .eq("booking_id", booking.id)
    .in("kind", ["deposit", "full", "no_show_fee"])
    .in("status", ["succeeded", "partially_refunded"])
    .limit(1);
  if (priorError || (priorPayments && priorPayments.length > 0)) return null;
  // r58: own keys > Connect. With own keys the card must already be saved IN
  // the business's own account (business_stripe_customers, keyed by business
  // and account): a card saved on the platform, or for another business or
  // account, is never used.
  const vendor = await getVendorPaymentAccount(String(booking.business_id));
  if (!vendor || vendor.chargesEnabled !== true) return null;
  const own = vendor.route === "own_keys" ? vendor.own : null;
  if (vendor.route === "own_keys" && !own) return null;
  const stripe = own ? own.stripe : getStripe();

  let customerId: string | null;
  if (own) {
    customerId = await ownKeysCustomerFor(own, String(booking.business_id), { id: String(booking.customer_id) }, false);
  } else {
    const { data: profile } = await admin
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", booking.customer_id)
      .maybeSingle();
    customerId = (profile?.stripe_customer_id as string | null) ?? null;
  }
  if (!customerId) return null;

  const methods = await stripe.paymentMethods.list({ customer: customerId, type: "card", limit: 1 });
  const paymentMethod = methods.data[0];
  if (!paymentMethod) return null;

  const channel = (booking.channel as BookingChannel) ?? "marketplace";
  const tier = await resolveCustomerTier(booking.customer_id, booking.business_id);
  const plan = await resolveBusinessPlan(booking.business_id);
  const split = ledgerFor(feeMinor, tier, channel, plan);
  const routing = own ? ownKeysChargeRouting(own.accountId) : chargeRouting(vendor.accountId, vendor.kind);

  const { data: paymentRow, error: insertError } = await admin
    .from("booking_payments")
    .insert({
      booking_id: booking.id,
      business_id: booking.business_id,
      customer_id: booking.customer_id,
      stripe_connect_account_id: vendor.accountId,
      stripe_direct_account: routing.directAccount,
      currency: noShowCurrency,
      gross_minor: split.grossMinor,
      customer_tier: split.tier,
      channel: split.channel,
      // Frozen like the booking-payment path: without it the column defaults
      // to 'free' and revenue-by-plan reports misfile a Small/Big no-show fee.
      plan_at_charge: split.plan,
      commission_rate: split.rate,
      commission_minor: split.commissionMinor,
      vendor_net_minor: split.vendorNetMinor,
      kind: "no_show_fee",
      status: "requires_payment_method",
      idempotency_key: `no-show-${booking.id}`,
    })
    .select("id")
    .single();
  // A duplicate idempotency_key means this no-show was already charged.
  if (insertError) return null;

  try {
    // The customer's card is saved on the PLATFORM. A direct charge happens on
    // the business's own account, which cannot see it, so the card is cloned
    // there first (Stripe's documented way to reuse a platform card); a legacy
    // destination charge uses it as it is.
    // Own keys: the card and Customer already live in the business's account.
    const chargeMethod = !own && routing.directAccount
      ? (await stripe.paymentMethods.create(
          { customer: customerId, payment_method: paymentMethod.id },
          { ...routing.requestOptions, idempotencyKey: `no-show-pm-${booking.id}` }
        )).id
      : paymentMethod.id;
    const intent = await stripe.paymentIntents.create(
      {
        amount: split.grossMinor,
        currency: noShowCurrency,
        // The platform Customer exists only on the platform account.
        ...(own || !routing.directAccount ? { customer: customerId } : {}),
        payment_method: chargeMethod,
        // No customer present to authenticate; a card needing 3DS will decline
        // and is handled by the catch below.
        off_session: true,
        confirm: true,
        // No application fee - the whole fee is the business's.
        ...routing.intentData,
        description: `No-show fee — ${booking.service_name || "appointment"}`,
        metadata: {
          purpose: "no_show_fee",
          bookingId: booking.id,
          businessId: booking.business_id,
          customerId: booking.customer_id,
          paymentId: paymentRow.id,
        },
      },
      { idempotencyKey: `no-show-pi-${booking.id}`, ...routing.requestOptions }
    );

    await admin
      .from("booking_payments")
      .update({ stripe_payment_intent_id: intent.id, status: mapIntentStatus(intent.status) })
      .eq("id", paymentRow.id);

    return intent.id;
  } catch (chargeError) {
    const message = chargeError instanceof Error ? chargeError.message : "No-show charge failed.";
    console.error("No-show fee charge failed for", booking.id, message);
    await admin
      .from("booking_payments")
      .update({ status: "failed", last_error_message: message })
      .eq("id", paymentRow.id);
    return null;
  }
}

/**
 * r58: the extra WHERE for a scoped (own-keys endpoint) ledger write - only
 * that business's rows. Unscoped (platform / Connect): no extra filter.
 */
export function scopeFilter(scope?: LedgerScope): Record<string, string> {
  return scope ? { business_id: scope.businessId } : {};
}

/** Stripe's PaymentIntent status -> our booking_payments.status vocabulary. */
function mapIntentStatus(status: Stripe.PaymentIntent.Status): string {
  switch (status) {
    case "requires_payment_method":
      return "requires_payment_method";
    case "requires_action":
    case "requires_confirmation":
      return "requires_action";
    case "processing":
      return "processing";
    case "succeeded":
      return "succeeded";
    case "canceled":
      return "canceled";
    default:
      return "requires_payment_method";
  }
}

function chargeIdOf(intent: Stripe.PaymentIntent): string | null {
  const latest = (intent as unknown as { latest_charge?: string | Stripe.Charge }).latest_charge;
  if (!latest) return null;
  return typeof latest === "string" ? latest : latest.id;
}

// ---------------------------------------------------------------------------
// Webhook-side ledger writes. These are the ONLY places payment state is
// advanced - the client is never trusted to say a payment succeeded, and Klarna
// in particular settles asynchronously (processing -> succeeded OR failed).
// ---------------------------------------------------------------------------

/** Klarna's async window: authorised but not yet settled. */
export async function markPaymentProcessing(intent: Stripe.PaymentIntent, scope?: LedgerScope): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from("booking_payments")
    .update({ status: "processing", payment_method_type: paymentMethodTypeOf(intent) })
    .eq("stripe_payment_intent_id", intent.id)
    .match(scopeFilter(scope))
    .select("booking_id")
    .maybeSingle();

  if (data?.booking_id) {
    await admin.from("bookings").update({ payment_status: "processing" }).eq("id", data.booking_id);
  }
}

export async function markPaymentSucceeded(intent: Stripe.PaymentIntent, scope?: LedgerScope): Promise<void> {
  const admin = getSupabaseAdmin();

  const { data: payment, error } = await admin
    .from("booking_payments")
    .update({
      status: "succeeded",
      stripe_charge_id: chargeIdOf(intent),
      payment_method_type: paymentMethodTypeOf(intent),
      last_error_code: null,
      last_error_message: null,
    })
    .eq("stripe_payment_intent_id", intent.id)
    .match(scopeFilter(scope))
    .select("id, kind, booking_id, business_id, customer_id, gross_minor, commission_minor")
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!payment) {
    console.warn("[payments] succeeded intent has no ledger row:", intent.id);
    return;
  }

  if (payment.booking_id) {
    // A deposit booking is written unpaid and nobody is told about it until
    // the money lands: the first pending -> paid flip (guarded, so a replayed
    // webhook cannot repeat it) sends the confirmation and the salon's
    // new-booking email, as /api/bookings does for a pay-at-salon booking.
    const { data: nowPaid } = await admin
      .from("bookings")
      .update({ payment_status: "paid" })
      .eq("id", payment.booking_id)
      .in("payment_status", ["pending", "processing"])
      .in("status", ["booked", "confirmed"])
      .select("*");
    const paidRow = Array.isArray(nowPaid) && nowPaid.length > 0 ? (nowPaid[0] as Record<string, unknown>) : null;
    if (!paidRow) {
      await admin.from("bookings").update({ payment_status: "paid" }).eq("id", payment.booking_id);
    } else if (payment.kind === "deposit" || payment.kind === "full") {
      await notifyPaidBooking(paidRow);
    }
  }

  // Promote new -> repeat. Atomic upsert, so two concurrent first payments
  // cannot lose an increment. Only ever called on a genuine success, which is
  // why an abandoned first booking never flips a customer to 'repeat'.
  if (payment.customer_id) {
    // r58: once per PAYMENT, not once per event. The same succeeded event can
    // now arrive twice under different claim ids - through the Connect
    // endpoint AND a business's own-keys endpoint when both point at the same
    // Stripe account - and the RPC adds to lifetime totals. A marker row in
    // the idempotency table (claimed atomically) lets only the first one count;
    // it is dropped again if the RPC fails, so Stripe's retry can count it.
    const marker = `payment-recorded:${payment.id}`;
    const { data: claimed, error: markerError } = await admin
      .from("stripe_webhook_events")
      .upsert({ id: marker, type: "payment.recorded" }, { onConflict: "id", ignoreDuplicates: true })
      .select("id");
    if (markerError) throw new Error(markerError.message);
    if (Array.isArray(claimed) && claimed.length > 0) {
      const { error: rpcError } = await admin.rpc("record_successful_payment", {
        p_customer: payment.customer_id,
        p_business: payment.business_id,
        p_booking: payment.booking_id,
        p_gross: Number(payment.gross_minor),
        p_commission: Number(payment.commission_minor),
      });
      if (rpcError) {
        await admin.from("stripe_webhook_events").delete().eq("id", marker);
        throw new Error(rpcError.message);
      }
    }
  }
}

/** Best-effort confirmation + salon notification + CRM record for a newly paid booking. */
async function notifyPaidBooking(booking: Record<string, unknown>): Promise<void> {
  const payload = {
    businessId: String(booking.business_id || ""),
    bookingId: String(booking.id || ""),
    customerId: String(booking.customer_id || ""),
    customerEmail: String(booking.customer_email || ""),
    customerName: String(booking.customer_name || ""),
    customerPhone: String(booking.customer_phone || ""),
    businessName: String(booking.business_name || ""),
    serviceName: String(booking.service_name || ""),
    staffName: String(booking.staff_name || ""),
    dateStr: String(booking.date_str || ""),
    time: String(booking.time_str || ""),
  };
  const { sendBookingConfirmationEmail, sendBusinessBookingNotification } = await import("@/lib/bookingEmails");
  const { upsertClientForBooking } = await import("@/lib/clientsServer");
  try {
    await upsertClientForBooking(getSupabaseAdmin(), booking);
  } catch (crmError) {
    console.error("[payments] client record upsert failed:", crmError);
  }
  try {
    await sendBookingConfirmationEmail(payload);
  } catch (mailError) {
    console.error("[payments] deposit booking confirmation email failed:", mailError);
  }
  try {
    await sendBusinessBookingNotification(payload, "created");
  } catch (mailError) {
    console.error("[payments] deposit booking salon notification failed:", mailError);
  }
}

export async function markPaymentFailed(intent: Stripe.PaymentIntent, scope?: LedgerScope): Promise<void> {
  const admin = getSupabaseAdmin();
  const failure = intent.last_payment_error;

  const { data: payment } = await admin
    .from("booking_payments")
    .update({
      status: "failed",
      payment_method_type: paymentMethodTypeOf(intent),
      last_error_code: failure?.code ?? failure?.decline_code ?? null,
      last_error_message: failure?.message ?? null,
    })
    .eq("stripe_payment_intent_id", intent.id)
    .match(scopeFilter(scope))
    .select("booking_id")
    .maybeSingle();

  if (payment?.booking_id) {
    // Release the slot: an unpaid booking must not hold a calendar space.
    await admin.from("bookings").update({ payment_status: "failed", status: "cancelled" }).eq("id", payment.booking_id);
    await admin.from("booking_slots").delete().eq("id", payment.booking_id);
  }
}

export async function markPaymentCanceled(intent: Stripe.PaymentIntent, scope?: LedgerScope): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data: payment } = await admin
    .from("booking_payments")
    .update({ status: "canceled" })
    .eq("stripe_payment_intent_id", intent.id)
    .match(scopeFilter(scope))
    .select("booking_id")
    .maybeSingle();

  if (payment?.booking_id) {
    await admin.from("bookings").update({ payment_status: "failed", status: "cancelled" }).eq("id", payment.booking_id);
    await admin.from("booking_slots").delete().eq("id", payment.booking_id);
  }
}

function paymentMethodTypeOf(intent: Stripe.PaymentIntent): string | null {
  const charge = (intent as unknown as { latest_charge?: Stripe.Charge }).latest_charge;
  if (charge && typeof charge !== "string") return charge.payment_method_details?.type ?? null;
  return intent.payment_method_types?.[0] ?? null;
}

/**
 * Records refunds from charge.refunded / charge.refund.updated.
 *
 * The refund route never writes these figures itself, so the ledger has exactly
 * one writer and a Stripe-dashboard refund is captured just like an in-app one.
 */
export async function recordChargeRefunds(charge: Stripe.Charge, scope?: LedgerScope): Promise<void> {
  const admin = getSupabaseAdmin();
  const intentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
  if (!intentId) return;

  const { data: payment } = await admin
    .from("booking_payments")
    .select("id, booking_id, gross_minor, commission_rate")
    .eq("stripe_payment_intent_id", intentId)
    .match(scopeFilter(scope))
    .maybeSingle();

  if (!payment) {
    console.warn("[payments] refund for unknown charge:", charge.id);
    return;
  }

  const rate = Number(payment.commission_rate);
  const refunds = charge.refunds?.data ?? [];

  for (const refund of refunds) {
    // New payments carry no commission (rate 0), so nothing is reversed. Rows
    // from before 5 Dec 2026 keep their old rate, and Stripe pro-rated the
    // application-fee refund on those, so the same proportion is mirrored.
    const commissionReversed = Math.round(refund.amount * rate);
    const { error } = await admin.from("payment_refunds").upsert(
      {
        payment_id: payment.id,
        stripe_refund_id: refund.id,
        amount_minor: refund.amount,
        commission_reversed_minor: commissionReversed,
        reason: refund.reason ?? null,
        status: refund.status === "succeeded" ? "succeeded" : refund.status === "failed" ? "failed" : refund.status === "canceled" ? "canceled" : "pending",
      },
      { onConflict: "stripe_refund_id" }
    );
    if (error) throw new Error(error.message);
  }

  const refundedMinor = charge.amount_refunded ?? 0;
  const grossMinor = Number(payment.gross_minor);
  const status = refundedMinor <= 0 ? "succeeded" : refundedMinor >= grossMinor ? "refunded" : "partially_refunded";

  await admin
    .from("booking_payments")
    .update({
      refunded_minor: refundedMinor,
      refunded_commission_minor: Math.round(refundedMinor * rate),
      status,
    })
    .eq("id", payment.id);

  if (payment.booking_id) {
    await admin
      .from("bookings")
      .update({ payment_status: status === "succeeded" ? "paid" : status })
      .eq("id", payment.booking_id);
  }
}

/**
 * Mirrors Connect capability changes onto the vendor row.
 *
 * There was previously no account.updated handler at all, so a vendor whose
 * payouts were later disabled kept looking chargeable to the booking flow.
 */
export async function syncConnectAccount(account: Stripe.Account): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("businesses")
    .update({
      stripe_connect_charges_enabled: account.charges_enabled === true,
      stripe_connect_payouts_enabled: account.payouts_enabled === true,
      stripe_connect_details_submitted: account.details_submitted === true,
      stripe_connect_updated_at: new Date().toISOString(),
    })
    .eq("stripe_connect_account_id", account.id);

  if (error) throw new Error(error.message);
}

/**
 * The business disconnected Turkan Abla from its own Stripe account
 * (account.application.deauthorized - an owner-controlled account can do this
 * from its Stripe Dashboard at any time). From that moment the platform can
 * no longer create charges there, so the business must stop looking
 * chargeable: with charges off, effectivePaymentMethods() falls back to "pay
 * at the salon" and no booking is ever sent to a card step that cannot work.
 *
 * The account id is cleared so the owner can connect again from the Payouts
 * tab (a fresh account is created then). Charges already made keep the
 * account they were made on (booking_payments / orders
 * stripe_direct_account), so the history is not lost.
 */
export async function disconnectConnectAccount(accountId: string): Promise<void> {
  if (!accountId) return;
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .update({
      stripe_connect_account_id: null,
      stripe_connect_charges_enabled: false,
      stripe_connect_payouts_enabled: false,
      stripe_connect_details_submitted: false,
      stripe_connect_updated_at: new Date().toISOString(),
    })
    .eq("stripe_connect_account_id", accountId)
    .select("id");
  if (error) throw new Error(error.message);
  if (Array.isArray(data) && data.length > 0) {
    console.warn("[payments] Stripe account disconnected by its owner:", accountId);
  }
}

/**
 * Refunds what a cancelled booking paid online (deposit or full payment),
 * following the cancellation policy (cancellationRefundMinor): the business
 * cancelling always refunds in full; a customer cancelling within the policy
 * is refunded; a late customer cancellation keeps the deposit. No-show fees
 * are never refunded here.
 *
 * Idempotent per payment (Stripe idempotency key), and the ledger is still
 * written only by the charge.refunded webhook. Returns the refunds issued.
 */
export interface CancellationRefunds {
  /** Refunds Stripe accepted. */
  issued: Array<{ paymentId: string; refundId: string; amountMinor: number; currency?: string; ledger?: string }>;
  /**
   * Round 5 (G4): refunds the site could NOT make because the charge was
   * taken with the business's own keys, which are gone or replaced. Recorded
   * on the payment row (metadata.manualRefundDue); the business must refund
   * them from its own Stripe Dashboard.
   */
  manual: Array<{ paymentId: string; amountMinor: number; currency: string }>;
}

/**
 * Round 7 (a): the refund(s) Stripe already holds for a payment intent (its id
 * and the amount refunded), for a refund answered with charge_already_refunded.
 * Best effort: { refundId: "", amountMinor: 0 } when it cannot be read.
 */
export async function existingRefund(
  where: { stripe: Stripe; requestOptions: { stripeAccount?: string } },
  paymentIntentId: string
): Promise<{ refundId: string; amountMinor: number; currency: string }> {
  try {
    const list = await where.stripe.refunds.list({ payment_intent: paymentIntentId, limit: 20 }, where.requestOptions);
    const done = (list.data ?? []).filter((refund) => refund.status !== "failed" && refund.status !== "canceled");
    return {
      refundId: String(done[0]?.id || ""),
      amountMinor: done.reduce((sum, refund) => sum + Math.max(0, Number(refund.amount) || 0), 0),
      currency: String(done[0]?.currency || "gbp"),
    };
  } catch {
    return { refundId: "", amountMinor: 0, currency: "gbp" };
  }
}

export async function refundCancelledBookingPayments(input: {
  bookingId: string;
  cancelledBy: "business" | "customer";
  startMs: number;
  policyCutoffMs: number;
}): Promise<CancellationRefunds> {
  const admin = getSupabaseAdmin();
  const { data: payments, error } = await admin
    .from("booking_payments")
    .select("id, business_id, kind, status, currency, gross_minor, refunded_minor, stripe_payment_intent_id, stripe_direct_account, metadata")
    .eq("booking_id", input.bookingId)
    .in("kind", ["deposit", "full"])
    .in("status", ["succeeded", "partially_refunded"]);
  if (error) throw new Error(error.message);

  const issued: CancellationRefunds["issued"] = [];
  const manual: CancellationRefunds["manual"] = [];
  for (const payment of payments ?? []) {
    if (!payment.stripe_payment_intent_id) continue;
    const refundable = Number(payment.gross_minor || 0) - Number(payment.refunded_minor || 0);
    const amount = cancellationRefundMinor({
      cancelledBy: input.cancelledBy,
      refundableMinor: refundable,
      startMs: input.startMs,
      nowMs: Date.now(),
      policyCutoffMs: input.policyCutoffMs,
    });
    if (amount <= 0) continue;
    // Refunded where the charge was made: the business's own account for a
    // direct charge, or back out of the transfer for a legacy one.
    // r58: an own-keys charge is refunded with that business's own key.
    let where: Awaited<ReturnType<typeof stripeForLedger>>;
    try {
      where = await stripeForLedger(payment.stripe_direct_account, String(payment.business_id || ""));
    } catch (locationError) {
      if (!(locationError instanceof OwnKeysUnavailableError)) throw locationError;
      // The business's own keys are gone or replaced: nobody but the business
      // can refund this now. Recorded so the owner sees it; the caller tells
      // both sides.
      const currency = String(payment.currency || "gbp");
      const { error: recordError } = await admin
        .from("booking_payments")
        .update({ metadata: withManualRefundDue(payment.metadata, { amountMinor: amount, currency, at: new Date().toISOString(), cancelledBy: input.cancelledBy, refundedMinorAtRecord: Number(payment.refunded_minor || 0) }) })
        .eq("id", payment.id);
      if (recordError) console.error("[refund] could not record a refund the business owes:", payment.id);
      manual.push({ paymentId: String(payment.id), amountMinor: amount, currency });
      continue;
    }
    let refund: { id: string; amount: number };
    try {
      refund = await where.stripe.refunds.create(
        {
          payment_intent: String(payment.stripe_payment_intent_id),
          amount,
          ...where.refundParams,
          metadata: { reason: `booking_cancelled_by_${input.cancelledBy}`, bookingId: input.bookingId },
        },
        { idempotencyKey: `booking-cancel-refund-${payment.id}`, ...where.requestOptions }
      );
    } catch (refundError) {
      // Round 7 (a): refunded already (a refund that went through, its record
      // lost, retried after Stripe's 24 h idempotency window): the money is
      // back with the customer - counted as refunded, never refunded twice.
      if (!isAlreadyRefundedError(refundError)) {
        // Round 7 (b): which kind of payment Stripe refused, for the caller's message.
        if (refundError && typeof refundError === "object") Object.assign(refundError, { ownKeysLedger: isOwnKeysLedger(payment.stripe_direct_account) });
        throw refundError;
      }
      const existing = await existingRefund(where, String(payment.stripe_payment_intent_id));
      refund = { id: existing.refundId, amount: existing.amountMinor || amount };
    }
    issued.push({ paymentId: String(payment.id), refundId: refund.id, amountMinor: refund.amount, currency: String(payment.currency || "gbp"), ledger: String(payment.stripe_direct_account || "") });
  }
  return { issued, manual };
}
