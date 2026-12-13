import type {
  GiftCard,
  LoyaltyAccount,
  Order,
  Product,
  ShippingSettings,
  SupportedCurrency,
} from "@/lib/commerceTypes";
import { normalizeCurrency } from "./markets.ts";

/**
 * Row -> wire mappers for the commerce tables (products, shipping_settings,
 * orders, gift_cards, loyalty_accounts).
 *
 * The API wire format is the camelCase shape the Firestore documents had -
 * every existing client component reads it - while the tables store
 * snake_case columns. Jsonb payloads (order lines, quote, fulfillment,
 * benefit_reservation) were stored in wire shape all along, so they pass
 * through untouched.
 */

export type Row = Record<string, unknown>;

/** timestamptz -> epoch millis, matching the Firestore Date.now() fields. */
export function rowMillis(value: unknown): number {
  if (typeof value === "number") return value;
  const parsed = Date.parse(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function currencyOf(value: unknown): SupportedCurrency {
  return normalizeCurrency(value);
}

export function rowToProduct(row: Row): Product & { createdAt: number; updatedAt: number; extra: Record<string, unknown> } {
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  const priceMinor = Number(row.price_minor) || 0;
  const offerPriceMinor = Math.max(0, Math.round(Number(extra.offerPriceMinor) || 0));
  return {
    schemaVersion: 1,
    id: String(row.id ?? ""),
    businessId: String(row.business_id ?? ""),
    kind: row.kind === "gift_card" ? "gift_card" : "physical",
    name: String(row.name ?? ""),
    description: String(row.description ?? ""),
    sku: String(row.sku ?? ""),
    priceMinor,
    currency: currencyOf(row.currency),
    stock: Number(row.stock) || 0,
    stockReserved: Number(row.stock_reserved) || 0,
    images: Array.isArray(row.images) ? (row.images as string[]) : [],
    active: row.active !== false,
    fulfillmentModes: Array.isArray(row.fulfillment_modes)
      ? (row.fulfillment_modes as Product["fulfillmentModes"])
      : [],
    // A stored offer only counts while it undercuts the real price - stale
    // flags after a price drop must never RAISE the charged amount.
    isOnOffer: extra.isOnOffer === true && offerPriceMinor > 0 && offerPriceMinor < priceMinor,
    offerPriceMinor,
    // Raw jsonb rides along so PATCH round-trips keys this mapper doesn't know.
    extra,
    createdAt: rowMillis(row.created_at),
    updatedAt: rowMillis(row.updated_at),
  };
}

/** The price a customer actually pays - the single source of truth shared by
 * the storefront display, checkout quote, and promotion/loyalty eligibility. */
export function effectivePriceMinor(product: Pick<Product, "priceMinor" | "isOnOffer" | "offerPriceMinor">): number {
  return product.isOnOffer && product.offerPriceMinor > 0 && product.offerPriceMinor < product.priceMinor
    ? product.offerPriceMinor
    : product.priceMinor;
}

export function rowToShippingSettings(row: Row): ShippingSettings & { updatedAt: number } {
  return {
    schemaVersion: 1,
    businessId: String(row.business_id ?? ""),
    currency: currencyOf(row.currency),
    collectionEnabled: row.collection_enabled === true,
    shippingEnabled: row.shipping_enabled === true,
    supportedCountries: Array.isArray(row.supported_countries)
      ? (row.supported_countries as ShippingSettings["supportedCountries"])
      : [],
    flatRateMinor: Number(row.flat_rate_minor) || 0,
    freeShippingThresholdMinor:
      row.free_shipping_threshold_minor === null || row.free_shipping_threshold_minor === undefined
        ? null
        : Number(row.free_shipping_threshold_minor) || 0,
    updatedAt: rowMillis(row.updated_at),
  };
}

export function rowToOrder(row: Row): Order & {
  benefitReservation: Record<string, unknown> | null;
  reservationStatus: string;
  issuedGiftCardCodes: string[];
} {
  return {
    schemaVersion: 1,
    id: String(row.id ?? ""),
    businessId: String(row.business_id ?? ""),
    customerId: String(row.customer_id ?? ""),
    lines: Array.isArray(row.lines) ? (row.lines as Order["lines"]) : [],
    quote: (row.quote ?? {}) as Order["quote"],
    paymentStatus: String(row.payment_status ?? "pending") as Order["paymentStatus"],
    orderStatus: String(row.order_status ?? "pending") as Order["orderStatus"],
    fulfillment: (row.fulfillment ?? {}) as Record<string, unknown>,
    benefitReservation:
      row.benefit_reservation && typeof row.benefit_reservation === "object"
        ? (row.benefit_reservation as Record<string, unknown>)
        : null,
    reservationStatus: String(row.reservation_status ?? "none"),
    stripeSessionId: (row.stripe_session_id as string | null) ?? null,
    stripePaymentIntentId: (row.stripe_payment_intent_id as string | null) ?? null,
    issuedGiftCardCodes: Array.isArray(row.issued_gift_card_codes)
      ? (row.issued_gift_card_codes as string[])
      : [],
    idempotencyKey: String(row.idempotency_key ?? ""),
    createdAt: rowMillis(row.created_at),
    updatedAt: rowMillis(row.updated_at),
  };
}

export function rowToGiftCard(row: Row): GiftCard & {
  codeHash: string;
  orderId: string | null;
  history: unknown[];
  createdAt: number;
  updatedAt: number;
} {
  return {
    schemaVersion: 1,
    id: String(row.id ?? ""),
    businessId: String(row.business_id ?? ""),
    currency: currencyOf(row.currency),
    maskedCode: String(row.masked_code ?? ""),
    initialBalanceMinor: Number(row.initial_balance_minor) || 0,
    balanceMinor: Number(row.balance_minor) || 0,
    reservedMinor: Number(row.reserved_minor) || 0,
    status: String(row.status ?? "active") as GiftCard["status"],
    purchaserId: String(row.purchaser_id ?? ""),
    ownerId: (row.owner_id as string | null) ?? null,
    recipientName: String(row.recipient_name ?? ""),
    recipientEmail: String(row.recipient_email ?? ""),
    message: String(row.message ?? ""),
    expiresAt: row.expires_at === null || row.expires_at === undefined ? null : Number(row.expires_at),
    codeHash: String(row.code_hash ?? ""),
    orderId: (row.order_id as string | null) ?? null,
    history: Array.isArray(row.history) ? (row.history as unknown[]) : [],
    createdAt: rowMillis(row.created_at),
    updatedAt: rowMillis(row.updated_at),
  };
}

export function rowToLoyaltyAccount(row: Row): LoyaltyAccount & { createdAt: number; updatedAt: number } {
  return {
    schemaVersion: 1,
    id: String(row.id ?? ""),
    businessId: String(row.business_id ?? ""),
    customerId: String(row.customer_id ?? ""),
    currency: currencyOf(row.currency),
    points: Number(row.points) || 0,
    reservedPoints: Number(row.reserved_points) || 0,
    status: row.status === "suspended" ? "suspended" : "active",
    createdAt: rowMillis(row.created_at),
    updatedAt: rowMillis(row.updated_at),
  };
}

/** True when `value` can be a Postgres uuid literal - non-uuid ids (legacy
 * Firestore doc ids, hand-typed values) must short-circuit BEFORE reaching a
 * `.eq("id", ...)` on a uuid column, which would 400 rather than miss. */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
