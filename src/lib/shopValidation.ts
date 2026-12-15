/** Stock on hand includes units held by pending orders. */
export function validStock(value: unknown, reserved = 0): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= reserved && value <= 1_000_000;
}

export function validPriceMinor(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 100_000_000;
}

export function basketQuantities(items: { productId: string; quantity: number }[]) {
  const totals = new Map<string, number>();
  for (const item of items) {
    if (!item || !Number.isInteger(item.quantity) || item.quantity < 1) throw new Error("Invalid product quantity.");
    const quantity = (totals.get(item.productId) ?? 0) + item.quantity;
    if (quantity > 99) throw new Error("Invalid product quantity.");
    totals.set(item.productId, quantity);
  }
  return totals;
}
