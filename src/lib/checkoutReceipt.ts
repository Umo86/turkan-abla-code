import type { Order } from "./commerceTypes";

type Receipt = Pick<Order, "id" | "quote" | "paymentStatus" | "orderStatus"> & {
  reservationStatus: string;
  issuedGiftCardCodes?: string[];
};

/** Only use the buyer's authenticated order list. A return URL cannot prove payment. */
export function completedCreditOrder(orders: Receipt[], orderId: string) {
  if (!Array.isArray(orders) || !orderId) return null;
  const order = orders.find(item => item.id === orderId);
  if (order?.quote?.totalMinor !== 0 || order.reservationStatus !== "fulfilled" || order.orderStatus === "cancelled") return null;
  return order.paymentStatus === "paid" || order.paymentStatus === "not_required" ? order : null;
}
