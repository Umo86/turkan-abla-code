import type { CheckoutQuote, OrderLine, Product, ShippingSettings, SupportedCurrency } from "@/lib/commerceTypes";
import { effectivePriceMinor } from "@/lib/commerceRows";

export type CheckoutBenefit =
  | { type: "promotion"; code: string }
  | { type: "gift_card"; code: string; amountMinor?: number }
  | { type: "loyalty"; points: number };

export interface TrustedBenefit {
  type: CheckoutBenefit["type"];
  maximumMinor: number;
}

export function calculateCheckoutQuote(input: {
  products: Array<{ product: Product; quantity: number }>;
  fulfillment: "shipping" | "collection" | "digital";
  shippingSettings?: ShippingSettings | null;
  benefit?: TrustedBenefit | null;
}): CheckoutQuote {
  if (input.products.length === 0) throw new Error("Your basket is empty.");
  const currency = input.products[0].product.currency;
  if (input.products.some(({ product }) => product.currency !== currency)) throw new Error("Products with different currencies cannot be checked out together.");
  const lines: OrderLine[] = input.products.map(({ product, quantity }) => {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new Error("Invalid product quantity.");
    if (!product.active) throw new Error(`${product.name} is not available.`);
    // Sale price when on offer - the displayed price and the charged price
    // must be the same number (effectivePriceMinor is the shared rule).
    const unitPriceMinor = effectivePriceMinor(product);
    return { productId: product.id, kind: product.kind, name: product.name, sku: product.sku, unitPriceMinor, quantity, totalMinor: unitPriceMinor * quantity };
  });
  const subtotalMinor = lines.reduce((sum, line) => sum + line.totalMinor, 0);
  const eligibleSubtotal = lines.filter((line) => line.kind !== "gift_card").reduce((sum, line) => sum + line.totalMinor, 0);
  let shippingMinor = 0;
  if (input.fulfillment === "shipping") {
    const settings = input.shippingSettings;
    if (!settings?.shippingEnabled) throw new Error("Shipping is not available from this business.");
    shippingMinor = settings.freeShippingThresholdMinor !== null && eligibleSubtotal >= settings.freeShippingThresholdMinor ? 0 : settings.flatRateMinor;
  } else if (input.fulfillment === "collection" && !input.shippingSettings?.collectionEnabled) {
    throw new Error("Collection is not available from this business.");
  }
  const benefitMinor = input.benefit ? Math.min(eligibleSubtotal, Math.max(0, Math.floor(input.benefit.maximumMinor))) : 0;
  const totalMinor = Math.max(0, subtotalMinor - benefitMinor + shippingMinor);
  // No customer-facing fee and no commission: the customer pays exactly this
  // total and the business receives all of it (src/lib/onlineCharge.ts).
  const loyaltyEligibleMinor = lines.filter((line) => line.kind === "physical").reduce((sum, line) => sum + line.totalMinor, 0) - benefitMinor;
  return {
    currency: currency as SupportedCurrency,
    lines,
    subtotalMinor,
    benefitMinor,
    shippingMinor,
    totalMinor,
    grandTotalMinor: totalMinor,
    loyaltyPointsToEarn: Math.max(0, Math.floor(loyaltyEligibleMinor / 100)),
  };
}

export function promotionMaximumMinor(promotion: { type: "percentage" | "fixed"; value: number }, eligibleSubtotalMinor: number): number {
  return promotion.type === "percentage"
    ? Math.floor(eligibleSubtotalMinor * Math.min(100, Math.max(0, promotion.value)) / 100)
    : Math.max(0, Math.floor(promotion.value));
}

export function loyaltyPointsToMinor(points: number): number {
  if (!Number.isInteger(points) || points < 100) throw new Error("Redeem at least 100 loyalty points.");
  return Math.floor(points / 100) * 100;
}
