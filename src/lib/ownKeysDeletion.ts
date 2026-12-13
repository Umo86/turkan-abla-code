/**
 * Deleting a BUSINESS: its customers' money and appointments are settled
 * BEFORE the login is deleted - deleting the login cascades the business's
 * bookings, payment rows, orders and its own Stripe keys away, so anything
 * left for "after" is lost (r58 round 5 G2, round 6 H1/H2/N3).
 *
 *   0. (refundsOwedBeforeDeletion) Before anything at all is changed: is any
 *      customer owed money the site CANNOT refund - a payment taken with the
 *      business's own Stripe keys that are gone or unusable here, or a refund
 *      already recorded as owed by the business ("Refund owed")? Then the
 *      deletion stops and the owner is told how many customers, so they can
 *      refund them (and "Mark as refunded") or enter their keys again.
 *   1. Every upcoming booking, ONE AT A TIME and fully: refund what was paid
 *      online (in full: the business is closing) -> cancel the booking and
 *      free its slot -> tell the customer (with the refund wording). So
 *      whatever has been done when something fails is consistent: a refunded
 *      customer's booking is cancelled and they know.
 *   2. Every paid order not yet handed over, the same way: refund -> cancel
 *      -> tell the customer.
 *   3. Only if nothing failed: own keys -> delete the webhook endpoint and
 *      wipe the stored keys.
 *
 * The first failure stops it (the owner is told, nothing else is touched);
 * the retry continues with what is left - refunds carry per-payment Stripe
 * idempotency keys, and what is already cancelled is no longer "upcoming".
 *
 * Orchestration only (dependencies injected), for `node --test`.
 */

export interface UpcomingBooking {
  id: string;
  startMs: number;
  /** Paid (or partly refunded) online: there may be money to give back. */
  paid: boolean;
}

/** What the customer gets back, for their email. */
export interface RefundMade {
  amountMinor: number;
  currency: string;
}

export interface OwedRefund {
  kind: "booking" | "order";
  id: string;
  /** Who is owed (customer id or email); one customer can be owed twice. */
  customerKey: string;
  amountMinor: number;
  currency: string;
  /**
   * r58 round 7 (J5): why the site cannot refund it. "keys_unavailable": paid
   * with own Stripe keys that are gone or unusable here (entering them again
   * lets the deletion refund it). "recorded": a refund already recorded as
   * owed by the business when the booking was cancelled - only the owner can
   * refund it (then "Mark as refunded"); entering the keys does not.
   */
  reason: "keys_unavailable" | "recorded";
}

export interface BusinessDeletionDeps {
  /** Has the business got own keys saved at all? Only then are they wiped at the end. */
  hasOwnKeys(): Promise<boolean>;
  upcomingBookings(): Promise<UpcomingBooking[]>;
  /**
   * Refunds one paid booking in full. notRefundable > 0: some of it could not
   * be refunded by the site (own keys gone). Throws when Stripe refuses.
   */
  refundBooking(booking: UpcomingBooking): Promise<{ notRefundable: number; refunded: RefundMade | null }>;
  /** Cancels the booking and frees its slot; throws when that fails. */
  cancelBooking(booking: UpcomingBooking): Promise<void>;
  /** Cancellation email to the customer (with the refund, if any). Best effort. */
  notifyBookingCustomer(booking: UpcomingBooking, refunded: RefundMade | null): Promise<void>;
  paidOpenOrders(): Promise<Array<{ id: string }>>;
  /** Refunds one order in full; throws when it cannot. */
  refundOrder(order: { id: string }): Promise<RefundMade & { refundId: string }>;
  /** Marks the refunded order cancelled (and its gift cards unusable); throws when that fails. */
  cancelOrder(order: { id: string }, refund: RefundMade & { refundId: string }): Promise<void>;
  /** Tells the customer the order was cancelled and refunded. Best effort. */
  notifyOrderCustomer(order: { id: string }, refund: RefundMade): Promise<void>;
  /** Deletes the webhook endpoint (with the business's key) and wipes the stored keys. */
  wipeKeys(): Promise<{ removed: boolean; webhookDeleted: boolean }>;
  log?: (message: string) => void;
}

export type BusinessDeletionResult =
  | { ok: true; cancelledBookingIds: string[]; refundedBookingIds: string[]; refundedOrderIds: string[]; webhookDeleted: boolean; hadOwnKeys: boolean }
  | {
      ok: false;
      /**
       * Round 7 (b): what failed, so the owner is told the right thing.
       * refund_failed: Stripe refused a refund (failedOnOwnKeys: the payment
       * was taken with the business's own keys, else through the platform /
       * Connect). cancel_failed: a booking or order could not be marked
       * cancelled. keys_wipe_failed: every customer was settled, only the
       * own keys could not be removed.
       */
      reason: "refund_failed" | "cancel_failed" | "keys_wipe_failed";
      failedOnOwnKeys: boolean;
      failedBookingIds: string[];
      failedOrderIds: string[];
      /** Already fully done (refunded, cancelled, told) before the failure. */
      cancelledBookingIds: string[];
      refundedOrderIds: string[];
      hadOwnKeys: boolean;
    };

/** How many different customers are owed money the site cannot refund. */
export function owedCustomerCount(owed: OwedRefund[]): number {
  return new Set(owed.map((item) => item.customerKey || `${item.kind}:${item.id}`)).size;
}

/** J5: the refusal text that matches why the customers are owed. */
export function owedRefusalMessageKey(owed: OwedRefund[]): "account.refundsOwed" | "account.refundsOwedRecorded" | "account.refundsOwedMixed" {
  const keys = owed.some((item) => item.reason === "keys_unavailable");
  const recorded = owed.some((item) => item.reason === "recorded");
  if (keys && recorded) return "account.refundsOwedMixed";
  return recorded ? "account.refundsOwedRecorded" : "account.refundsOwed";
}

export async function settleBusinessBeforeDeletion(deps: BusinessDeletionDeps): Promise<BusinessDeletionResult> {
  const hadOwnKeys = await deps.hasOwnKeys();
  const cancelledBookingIds: string[] = [];
  const refundedBookingIds: string[] = [];
  const refundedOrderIds: string[] = [];
  const failedBookingIds: string[] = [];
  const failedOrderIds: string[] = [];
  const notify = async (what: string, send: () => Promise<void>) => {
    try {
      await send();
    } catch {
      deps.log?.(`customer email failed (${what})`);
    }
  };

  let reason: "refund_failed" | "cancel_failed" = "refund_failed";
  let failedOnOwnKeys = false;
  const refundFailed = (error: unknown, ownKeys = false) => {
    reason = "refund_failed";
    failedOnOwnKeys = ownKeys || refundErrorOnOwnKeys(error);
  };

  for (const booking of await deps.upcomingBookings()) {
    let refunded: RefundMade | null = null;
    if (booking.paid) {
      try {
        const result = await deps.refundBooking(booking);
        if (result.notRefundable > 0) {
          // The site cannot refund it: own keys gone or replaced.
          refundFailed(null, true);
          failedBookingIds.push(booking.id);
          break;
        }
        refunded = result.refunded && result.refunded.amountMinor > 0 ? result.refunded : null;
      } catch (error) {
        refundFailed(error);
        failedBookingIds.push(booking.id);
        break;
      }
    }
    try {
      // Refunded (or nothing to refund): now the booking is cancelled, so a
      // refunded customer never keeps a live booking.
      await deps.cancelBooking(booking);
    } catch {
      reason = "cancel_failed";
      failedBookingIds.push(booking.id);
      break;
    }
    cancelledBookingIds.push(booking.id);
    if (refunded) refundedBookingIds.push(booking.id);
    await notify("booking", () => deps.notifyBookingCustomer(booking, refunded));
  }

  if (failedBookingIds.length === 0) {
    for (const order of await deps.paidOpenOrders()) {
      let refund: RefundMade & { refundId: string };
      try {
        refund = await deps.refundOrder(order);
      } catch (error) {
        refundFailed(error);
        failedOrderIds.push(order.id);
        break;
      }
      try {
        await deps.cancelOrder(order, refund);
      } catch {
        reason = "cancel_failed";
        failedOrderIds.push(order.id);
        break;
      }
      refundedOrderIds.push(order.id);
      await notify("order", () => deps.notifyOrderCustomer(order, refund));
    }
  }

  if (failedBookingIds.length > 0 || failedOrderIds.length > 0) {
    deps.log?.(`refunds before deletion failed: ${failedBookingIds.length} booking(s), ${failedOrderIds.length} order(s); ${cancelledBookingIds.length} booking(s) and ${refundedOrderIds.length} order(s) already settled`);
    return { ok: false, reason, failedOnOwnKeys, failedBookingIds, failedOrderIds, cancelledBookingIds, refundedOrderIds, hadOwnKeys };
  }

  let wiped = { removed: false, webhookDeleted: false };
  if (hadOwnKeys) {
    try {
      wiped = await deps.wipeKeys();
    } catch {
      // Every customer is settled; only the keys are left. The retry finds
      // nothing to settle and wipes them again.
      deps.log?.("own keys could not be removed before deletion");
      return { ok: false, reason: "keys_wipe_failed", failedOnOwnKeys: true, failedBookingIds, failedOrderIds, cancelledBookingIds, refundedOrderIds, hadOwnKeys };
    }
  }
  return { ok: true, cancelledBookingIds, refundedBookingIds, refundedOrderIds, webhookDeleted: wiped.webhookDeleted, hadOwnKeys };
}

/**
 * Round 7 (b): set by the server side on a refund error (`ownKeysLedger`):
 * true when the refused payment was taken with the business's own keys.
 */
export function refundErrorOnOwnKeys(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { ownKeysLedger?: unknown }).ownKeysLedger === true);
}

/** Round 7 (b): the owner's message (api.ts key) and code for a settlement that stopped. */
export function settleFailureMessage(result: { reason: "refund_failed" | "cancel_failed" | "keys_wipe_failed" | "error"; failedOnOwnKeys: boolean }): {
  key: "account.ownKeysRefundFailed" | "account.customerRefundFailed" | "account.settleFailed" | "account.ownKeysWipeFailed";
  code: "own_keys_refund_failed" | "customer_refund_failed" | "settle_failed" | "own_keys_wipe_failed";
} {
  if (result.reason === "keys_wipe_failed") return { key: "account.ownKeysWipeFailed", code: "own_keys_wipe_failed" };
  if (result.reason === "refund_failed") {
    return result.failedOnOwnKeys ? { key: "account.ownKeysRefundFailed", code: "own_keys_refund_failed" } : { key: "account.customerRefundFailed", code: "customer_refund_failed" };
  }
  return { key: "account.settleFailed", code: "settle_failed" };
}
