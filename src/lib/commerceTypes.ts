export type { SupportedCurrency } from "./markets.ts";
import type { SupportedCurrency } from "./markets.ts";
export type DeliveryMode = "physical" | "mobile" | "online";

export interface Service {
  schemaVersion: 1;
  id: string;
  businessId: string;
  category: string;
  name: string;
  durationMinutes: number;
  priceMinor: number;
  currency: SupportedCurrency;
  deliveryModes: DeliveryMode[];
  leadTimeHours: number;
  active: boolean;
  staffIds: string[];
  /** Card-deposit config; see src/lib/deposits.ts. Stored in services.extra. */
  deposit: import("./deposits.ts").DepositConfig;
  /** "This service is free": the only way a price of 0 is accepted (QA H5). */
  free?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Product {
  schemaVersion: 1;
  id: string;
  businessId: string;
  kind: "physical" | "gift_card";
  name: string;
  description: string;
  sku: string;
  priceMinor: number;
  currency: SupportedCurrency;
  stock: number;
  stockReserved: number;
  images: string[];
  active: boolean;
  fulfillmentModes: ("shipping" | "collection" | "digital")[];
  /** Sale flag - persisted in products.extra, flattened by rowToProduct. */
  isOnOffer: boolean;
  /** Sale price in minor units; 0 = no offer. Charged via effectivePriceMinor. */
  offerPriceMinor: number;
}

export interface Promotion {
  schemaVersion: 1;
  id: string;
  businessId: string;
  code: string;
  type: "percentage" | "fixed";
  value: number;
  minimumSpendMinor: number;
  expiresAt: number | null;
  maximumUses: number | null;
  perCustomerLimit: number | null;
  status: "active" | "paused" | "expired";
  eligibleProductIds: string[];
  usedCount: number;
  reservedCount: number;
}

export interface ShippingSettings {
  schemaVersion: 1;
  businessId: string;
  currency: SupportedCurrency;
  collectionEnabled: boolean;
  shippingEnabled: boolean;
  supportedCountries: ("GB" | "TR")[];
  flatRateMinor: number;
  freeShippingThresholdMinor: number | null;
}

export interface OrderLine {
  productId: string;
  kind: Product["kind"];
  name: string;
  sku: string;
  unitPriceMinor: number;
  quantity: number;
  totalMinor: number;
}

export interface CheckoutQuote {
  currency: SupportedCurrency;
  lines: OrderLine[];
  subtotalMinor: number;
  benefitMinor: number;
  shippingMinor: number;
  totalMinor: number;
  /**
   * What the customer is actually charged - always identical to totalMinor.
   *
   * Nothing is ever added to the customer's bill, and the business receives
   * all of it - there is no commission (src/lib/onlineCharge.ts). Kept as its
   * own field so checkout UI has a single "final amount" to render.
   */
  grandTotalMinor: number;
  loyaltyPointsToEarn: number;
}

export interface GiftCard {
  schemaVersion: 1;
  id: string;
  businessId: string;
  currency: SupportedCurrency;
  maskedCode: string;
  initialBalanceMinor: number;
  balanceMinor: number;
  reservedMinor: number;
  status: "active" | "redeemed" | "expired" | "suspended";
  purchaserId: string;
  ownerId: string | null;
  recipientName: string;
  recipientEmail: string;
  message: string;
  expiresAt: number | null;
}

export interface LoyaltyAccount {
  schemaVersion: 1;
  id: string;
  businessId: string;
  customerId: string;
  currency: SupportedCurrency;
  points: number;
  reservedPoints: number;
  status: "active" | "suspended";
}

export interface Order {
  schemaVersion: 1;
  id: string;
  businessId: string;
  customerId: string;
  lines: OrderLine[];
  quote: CheckoutQuote;
  paymentStatus: "pending" | "paid" | "failed" | "expired" | "not_required";
  orderStatus: "pending" | "processing" | "ready" | "shipped" | "completed" | "cancelled";
  fulfillment: Record<string, unknown>;
  stripeSessionId: string | null;
  stripePaymentIntentId: string | null;
  idempotencyKey: string;
  createdAt: number;
  updatedAt: number;
}
