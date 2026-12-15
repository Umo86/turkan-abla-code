import { recordFailure } from "@/lib/notificationFailures";
import "server-only";

import { isDeepStrictEqual } from "node:util";
import { hasRefundHold } from "@/lib/giftCardRefund";
import { giftCardCredit, giftRecipientEmail } from "@/lib/giftCards";
import { createHash, randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { calculateCheckoutQuote, loyaltyPointsToMinor, type CheckoutBenefit } from "@/lib/checkout";
import type { CheckoutQuote, Product, ShippingSettings } from "@/lib/commerceTypes";
import { effectivePriceMinor, isUuid, rowToOrder, rowToProduct, rowToShippingSettings } from "@/lib/commerceRows";
import type { CustomerTier } from "@/lib/onlineCharge";
import type { ConnectAccountKind } from "@/lib/connectRouting";
import { getVendorPaymentAccount, resolveCustomerTier, type VendorPaymentAccount } from "@/lib/paymentsServer";
import { ledgerBelongsToBusiness, stripeForLedger } from "@/lib/businessStripeKeysServer";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { canUseStore } from "@/lib/plans";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { isPostcodeFor, normalisePostcode } from "@/lib/postcode";
import { emailOrderGiftCards, hashGiftCardCode, mintGiftCardCode } from "@/lib/giftCardsServer";
import {
  assertPerCustomerLimit,
  evaluatePromotionForBasket,
  findPromotionByCode,
} from "@/lib/promotionsServer";

// Checkout engine, on Supabase.
//
// The Firestore runTransaction() blocks became the reserve_checkout /
// release_order_reservation / fulfill_order functions in
// supabase/migrations/0013_commerce_port.sql - supabase-js has no client
// transactions, so every stock/benefit hold must be one database call. The
// promotion hold that used to need JS-side compensation (reserve first,
// release on failure) now happens inside the same database transaction as
// everything else.

export interface CheckoutInput {
  businessId: string;
  items: Array<{ productId: string; quantity: number }>;
  fulfillment: "shipping" | "collection" | "digital";
  shippingAddress?: { name?: string; line1?: string; line2?: string; city?: string; postcode?: string; country?: string };
  recipient?: { name?: string; email?: string; message?: string };
  benefit?: CheckoutBenefit;
}

import { basketQuantities } from "./shopValidation";

export interface TrustedCheckout {
  input: CheckoutInput;
  quote: CheckoutQuote;
  products: Product[];
  benefitReservation: Record<string, unknown> | null;
  shippingSettings: ShippingSettings | null;
  /** The business's Stripe account, when the basket can be paid by card. */
  connectAccountId: string | null;
  /** "standard" = direct charge on the business's own account; "express" = legacy destination charge. */
  connectAccountKind: ConnectAccountKind | null;
  /** r58: how the basket is charged (own keys > Connect), when payable. */
  vendor: VendorPaymentAccount | null;
  /** New or repeat customer AT THIS VENDOR (reporting only). */
  customerTier: CustomerTier;
}

export async function buildTrustedCheckout(customerId: string, raw: CheckoutInput): Promise<TrustedCheckout> {
  const admin = getSupabaseAdmin();
  const businessId = String(raw.businessId || "");
  if (!businessId || !Array.isArray(raw.items) || raw.items.length === 0 || raw.items.length > 50) throw new Error("Invalid basket.");
  if (!["shipping", "collection", "digital"].includes(raw.fulfillment)) throw new Error("Choose shipping, collection, or digital delivery.");
  if (raw.benefit && !["promotion", "gift_card", "loyalty"].includes(raw.benefit.type)) throw new Error("Invalid checkout benefit.");
  if (!isUuid(businessId)) throw new Error("This business is not currently available for checkout.");
  const { data: business } = await admin
    .from("businesses")
    .select("id, business_name, company_name, slug, listing_status, trust_state, extra")
    .eq("id", businessId)
    .maybeSingle();
  if (!business || !isPublishedBusinessRow(business)) throw new Error("This business is not currently available for checkout.");
  // The storefront is a paid-plan feature. The public profile already hides a
  // Free business's products; the checkout must refuse them too, or a
  // hand-crafted basket could still buy from a shop the plan does not include.
  const plan = await resolveBusinessPlan(businessId);
  if (!canUseStore(plan)) throw new Error("This shop is not currently available for checkout.");

  const itemMap = basketQuantities(raw.items);
  const productIds = [...itemMap.keys()];
  if (!productIds.every(isUuid)) throw new Error("A product in your basket no longer exists.");
  const { data: productRows, error: productsError } = await admin
    .from("products").select("*").eq("business_id", businessId).in("id", productIds);
  if (productsError) throw new Error(productsError.message);
  if (!productRows || productRows.length !== productIds.length) throw new Error("A product in your basket no longer exists.");
  const products = productRows.map((row) => rowToProduct(row as Record<string, unknown>));

  const giftEmail = giftRecipientEmail(raw.recipient?.email);
  if (giftEmail === null) throw new Error("Enter one valid recipient email address.");
  const recipient = products.some(product => product.kind === "gift_card") && giftEmail
    ? { email: giftEmail, name: String(raw.recipient?.name || "").slice(0, 120), message: String(raw.recipient?.message || "").slice(0, 500) }
    : undefined;
  const requested = products.map((product) => ({ product, quantity: itemMap.get(product.id)! }));
  for (const { product, quantity } of requested) {
    if (product.kind === "physical" && product.stock - product.stockReserved < quantity) throw new Error(`${product.name} does not have enough stock.`);
    if (product.kind === "physical" && !product.fulfillmentModes.includes(raw.fulfillment)) throw new Error(`${product.name} is not available for this delivery method.`);
  }

  const { data: shippingRow } = await admin.from("shipping_settings").select("*").eq("business_id", businessId).maybeSingle();
  const shippingSettings = shippingRow ? rowToShippingSettings(shippingRow as Record<string, unknown>) : null;
  if (raw.fulfillment === "shipping") {
    const address = raw.shippingAddress || {};
    const country = String(address.country || "").toUpperCase();
    if (!address.name || !address.line1 || !address.city || !address.postcode || !shippingSettings?.supportedCountries.includes(country as "GB" | "TR")) throw new Error("Enter a complete address in a supported shipping country.");
    // The same postcode rule as the rest of the site (src/lib/postcode.ts),
    // stored in its normal form ("e8 3dl" -> "E8 3DL").
    if (!isPostcodeFor(country, address.postcode)) throw new Error("Enter a valid postcode for the shipping address.");
    if (raw.shippingAddress) raw.shippingAddress = { ...raw.shippingAddress, postcode: normalisePostcode(country, address.postcode) };
  }

  let benefitReservation: Record<string, unknown> | null = null;
  let maximumMinor = 0;
  const eligibleSubtotal = requested.filter(({ product }) => product.kind !== "gift_card").reduce((sum, item) => sum + effectivePriceMinor(item.product) * item.quantity, 0);
  if (raw.benefit && !eligibleSubtotal) throw new Error("Discounts, gift cards and points cannot pay for gift cards.");
  if (raw.benefit?.type === "promotion") {
    const code = String(raw.benefit.code || "").trim().toUpperCase();
    const promotion = await findPromotionByCode(businessId, code);
    if (!promotion) throw new Error("This promotion code is not valid.");
    await assertPerCustomerLimit(promotion, customerId);
    const verdict = evaluatePromotionForBasket(
      promotion,
      requested.map(({ product, quantity }) => ({ productId: product.id, kind: product.kind, totalMinor: effectivePriceMinor(product) * quantity }))
    );
    if (!verdict.ok) throw new Error(verdict.reason);
    maximumMinor = verdict.discountMinor;
    benefitReservation = { type: "promotion", promotionId: promotion.id, code };
  } else if (raw.benefit?.type === "gift_card") {
    // Same normalising as the codes we mint and email (dashes and spaces
    // are ignored), so "ABCD-1234-..." from the email works as typed.
    const codeHash = hashGiftCardCode(String(raw.benefit.code || ""));
    const { data: gift } = await admin.from("gift_cards").select("*").eq("code_hash", codeHash).maybeSingle();
    if (!gift || hasRefundHold(gift.history)) throw new Error("This gift card is not valid.");
    maximumMinor = giftCardCredit({
      businessId: String(gift.business_id), currency: String(gift.currency), status: String(gift.status),
      balanceMinor: Number(gift.balance_minor), reservedMinor: Number(gift.reserved_minor ?? 0),
      expiresAt: gift.expires_at == null ? null : Number(gift.expires_at),
    }, businessId, products[0].currency, eligibleSubtotal, raw.benefit.amountMinor);
    if (maximumMinor <= 0) throw new Error("This gift card is not valid.");
    benefitReservation = { type: "gift_card", giftCardId: gift.id };
  } else if (raw.benefit?.type === "loyalty") {
    const points = Math.floor(Number(raw.benefit.points));
    const { data: account } = await admin.from("loyalty_accounts").select("*").eq("business_id", businessId).eq("customer_id", customerId).maybeSingle();
    if (!account || account.status !== "active" || Number(account.points) - Number(account.reserved_points || 0) < points) throw new Error("Your loyalty balance is unavailable or insufficient.");
    maximumMinor = loyaltyPointsToMinor(points);
    benefitReservation = { type: "loyalty", loyaltyAccountId: account.id, points };
  }

  // The customer is charged exactly quote.totalMinor and the business receives
  // all of it - no commission, no application fee (src/lib/onlineCharge.ts).
  const quote = calculateCheckoutQuote({ products: requested, fulfillment: raw.fulfillment, shippingSettings, benefit: raw.benefit ? { type: raw.benefit.type, maximumMinor } : null });
  const customerTier = await resolveCustomerTier(customerId, businessId);
  const vendor = await getVendorPaymentAccount(businessId);
  // Online only for a business that takes card payments, in its own market
  // currency (GBP UK, EUR Europe), never where card payments do not exist
  // (Turkey): a product priced in another currency would otherwise be charged
  // as-is to a Stripe account of a different currency.
  const payable = Boolean(vendor?.chargesEnabled && vendor.onlinePayments && vendor.cardEnabled && quote.currency.toLowerCase() === vendor.currency);
  return {
    input: { ...raw, recipient, businessId, items: [...itemMap].map(([productId, quantity]) => ({ productId, quantity })) },
    quote, products, benefitReservation, shippingSettings,
    customerTier,
    connectAccountId: payable && vendor ? vendor.accountId : null,
    connectAccountKind: payable && vendor ? vendor.kind : null,
    vendor: payable && vendor ? vendor : null,
  };
}

/**
 * A Checkout session on a business's OWN Stripe account was not necessarily
 * created by us - the business has full access to its account. Before an
 * order is fulfilled from one: the order must belong to the business that
 * owns that account, and the session must have collected the order's total.
 * (Sessions on the platform account can only come from us.)
 */
export async function assertDirectOrderSession(
  orderId: string,
  session: { id: string; amount_total?: number | null },
  stripeAccount: string
): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!isUuid(orderId)) throw new Error("Order not found.");
  const { data: row, error } = await admin.from("orders").select("business_id, quote, stripe_session_id").eq("id", orderId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error("Order not found.");
  // r58: `stripeAccount` is the ledger value - a Connect account id, or
  // "own:acct_..." for the business's own keys; either must be THIS business's.
  const belongs = await ledgerBelongsToBusiness(String(row.business_id), stripeAccount);
  const totalMinor = Number((row.quote as { totalMinor?: unknown } | null)?.totalMinor ?? NaN);
  if (
    !belongs ||
    (row.stripe_session_id && row.stripe_session_id !== session.id) ||
    !Number.isFinite(totalMinor) ||
    (session.amount_total ?? 0) < totalMinor
  ) {
    throw new Error(`Checkout session ${session.id} does not match order ${orderId}'s business account or total.`);
  }
}

export async function reserveCheckout(customerId: string, trusted: TrustedCheckout, idempotencyKey: string) {
  const admin = getSupabaseAdmin();
  const keyHash = createHash("sha256").update(`${customerId}|${idempotencyKey}`).digest("hex");
  const orderId = randomUUID();
  const { data, error } = await admin.rpc("reserve_checkout", {
    p_order: {
      id: orderId,
      business_id: trusted.input.businessId,
      customer_id: customerId,
      lines: trusted.quote.lines,
      quote: trusted.quote,
      benefit_reservation: trusted.benefitReservation,
      fulfillment: {
        method: trusted.input.fulfillment,
        shippingAddress: trusted.input.shippingAddress || null,
        recipient: trusted.input.recipient || null,
      },
      payment_status: trusted.quote.totalMinor === 0 ? "not_required" : "pending",
      order_status: "pending",
      reservation_status: "reserved",
      idempotency_key: keyHash,
      extra: { schemaVersion: 1 },
    },
  });
  if (error) throw new Error(error.message);
  // The function returns the EXISTING order untouched when the idempotency key
  // has been used before - callers see that as order.id !== the id we minted.
  const order = rowToOrder(data as Record<string, unknown>);
  // Reuse only the same checkout. A changed basket must get its own reservation.
  if (order.id !== orderId && (order.businessId !== trusted.input.businessId ||
      order.customerId !== customerId || order.orderStatus === "cancelled" ||
      !isDeepStrictEqual(order.quote, trusted.quote) ||
      !isDeepStrictEqual(order.benefitReservation, trusted.benefitReservation) ||
      !isDeepStrictEqual(order.fulfillment, {
        method: trusted.input.fulfillment,
        shippingAddress: trusted.input.shippingAddress || null,
        recipient: trusted.input.recipient || null,
      }))) throw new Error("Your basket changed. Please start checkout again.");
  return order;
}

export async function releaseOrderReservation(orderId: string, paymentStatus: "failed" | "expired" = "failed") {
  if (!isUuid(orderId)) return;
  const { error } = await getSupabaseAdmin().rpc("release_order_reservation", {
    p_order: orderId,
    p_payment_status: paymentStatus,
  });
  if (error) throw new Error(error.message);
}

export async function fulfillOrder(orderId: string, stripePaymentIntentId: string | null = null) {
  const admin = getSupabaseAdmin();
  if (!isUuid(orderId)) throw new Error("Order not found.");
  const { data: row, error: readError } = await admin.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!row) throw new Error("Order not found.");
  const order = rowToOrder(row as Record<string, unknown>);

  // Pre-generate one card per purchased gift-card unit. The plain codes are
  // secrets, so they are minted here (node crypto) and handed to the function;
  // if this turns out to be an idempotent replay the function ignores them and
  // returns the already-fulfilled order.
  const giftCards: Array<{ code: string; codeHash: string; maskedCode: string; amountMinor: number }> = [];
  for (const line of order.lines) {
    if (line.kind !== "gift_card") continue;
    for (let index = 0; index < Number(line.quantity); index++) {
      giftCards.push({ ...mintGiftCardCode(), amountMinor: Number(line.unitPriceMinor) });
    }
  }

  const { data, error } = await admin.rpc("fulfill_order", {
    p_order: orderId,
    p_payment_intent: stripePaymentIntentId,
    p_gift_cards: giftCards,
  });
  if (error) throw new Error(error.message);
  const fulfilled = rowToOrder(data as Record<string, unknown>);
  // Bought codes are emailed (recipient if named, else the buyer) - once per
  // order, however many times fulfilment is replayed. Best effort: the codes
  // are also in the buyer's account.
  if (fulfilled.issuedGiftCardCodes.length > 0) {
    await emailOrderGiftCards(orderId, fulfilled.issuedGiftCardCodes).catch((emailError) =>
      console.error("[gift-card] order email failed:", orderId, emailError instanceof Error ? emailError.message : emailError)
    );
  }
  if (order.paymentStatus !== "paid" || Date.now() - order.createdAt < 86_400_000) {
    await import("./shopReceipt").then(({ emailShopReceipt }) => emailShopReceipt(fulfilled))
      .catch(() => recordFailure(fulfilled.businessId,orderId,"receipt"));
  }
  return fulfilled;
}

/** fulfill_order raises this when the order was released (cancelled or expired) first. */
export function isReleasedOrderError(error: unknown): boolean {
  return error instanceof Error && /reservation is no longer active/i.test(error.message);
}

/**
 * A payment completed for an order that is no longer reserved: the business
 * cancelled it, or the session expired, while the customer was paying.
 * The order cannot be fulfilled (stock and benefits were given back), so the
 * payment goes straight back. Idempotent: one refund per order (Stripe
 * idempotency key), and the refund is recorded on the order once.
 * Returns true when the payment was refunded (or already had been).
 */
export async function refundReleasedOrderPayment(orderId: string, paymentIntentId: string | null): Promise<boolean> {
  if (!isUuid(orderId) || !paymentIntentId) return false;
  const admin = getSupabaseAdmin();
  const { data: row } = await admin
    .from("orders")
    .select("business_id, reservation_status, payment_status, stripe_direct_account, extra")
    .eq("id", orderId)
    .maybeSingle();
  if (!row || row.reservation_status !== "released") return false;
  const directAccount = (row as Record<string, unknown>).stripe_direct_account;
  const where = await stripeForLedger(directAccount, String(row.business_id || ""));
  const refund = await where.stripe.refunds.create(
    {
      payment_intent: paymentIntentId,
      ...where.refundParams,
      metadata: { reason: "order_released_before_payment", orderId },
    },
    { idempotencyKey: `order-released-refund-${orderId}`, ...where.requestOptions }
  );
  await admin.sql(
    `update public.orders
        set extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('releasedOrderRefund', jsonb_build_object('refundId', $2::text, 'paymentIntentId', $3::text, 'at', $4::bigint))
      where id = $1::uuid`,
    [orderId, refund.id, paymentIntentId, Date.now()],
  );
  return true;
}

/**
 * Fulfils a paid order, or - when it was released while the customer paid -
 * refunds the payment instead of failing (a thrown error here made the
 * webhook answer 500 for ever while the customer stayed charged).
 */
export async function settlePaidOrder(orderId: string, paymentIntentId: string | null) {
  try {
    return { order: await fulfillOrder(orderId, paymentIntentId), refunded: false as const };
  } catch (error) {
    if (isReleasedOrderError(error) && (await refundReleasedOrderPayment(orderId, paymentIntentId))) {
      return { order: null, refunded: true as const };
    }
    throw error;
  }
}
