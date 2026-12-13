/**
 * Deleting a CUSTOMER account (r58 round 7, J1): their upcoming bookings are
 * settled BEFORE anything that cannot be undone. Deleting the login removes
 * the profile, and bookings.customer_id is ON DELETE SET NULL - after that
 * nothing can find "this customer's bookings" any more, so a booking left for
 * "after" would stay live in the business's diary, holding its slot and the
 * deposit, with nobody told.
 *
 * Each upcoming booking, ONE AT A TIME and fully:
 *   - an unpaid payment hold (payment step never finished) is released quietly,
 *     exactly as when the customer backs out of paying in the app; if Stripe
 *     says the payment is going through after all, the deletion waits;
 *   - money paid online is refunded by the SAME rule as the customer
 *     cancelling now (the business's notice period: in time -> in full; late
 *     -> the deposit is kept). Paid with the business's own Stripe keys that
 *     are gone: recorded as owed to the customer by the business;
 *   - then the booking is cancelled and its slot freed;
 *   - then the business is told (the cancellation, and "Refund needed" for
 *     a refund it owes), and the waitlist hears the slot opened - the same
 *     alert an in-app cancel sends. (Neither when the booking had already
 *     stopped being live meanwhile: whoever cancelled it sent them.)
 * The first refund Stripe refuses (or a booking that cannot be cancelled)
 * stops the deletion with nothing else touched; the retry continues with what
 * is left - refunds carry per-payment Stripe idempotency keys and are
 * written to the ledger at once, and a cancelled booking is no longer upcoming,
 * so nothing is refunded or emailed twice.
 *
 * Orchestration only (dependencies injected), for `node --test`.
 */

export interface CustomerUpcomingBooking {
  id: string;
  businessId: string;
  startMs: number;
  /** Paid (or partly refunded) online: there may be money to give back. */
  paid: boolean;
  /** An unpaid hold from a payment step that was never finished. */
  pendingHold: boolean;
}

export interface OwedByBusiness {
  amountMinor: number;
  currency: string;
}

export interface CustomerDeletionDeps {
  upcomingBookings(): Promise<CustomerUpcomingBooking[]>;
  /** Releases an unpaid hold (cancels its PaymentIntent); false when the payment is going through. */
  releaseHold(booking: CustomerUpcomingBooking): Promise<boolean>;
  /** Refunds per the cancellation policy; returns what the business must refund itself. Throws when Stripe refuses. */
  refundBooking(booking: CustomerUpcomingBooking): Promise<{ owed: OwedByBusiness[] }>;
  /**
   * Cancels the booking and frees its slot; throws when that fails. false:
   * it was no longer live (cancelled meanwhile by someone else) - nothing to tell.
   */
  cancelBooking(booking: CustomerUpcomingBooking): Promise<boolean | void>;
  /** Tells the business (cancellation + "Refund needed" for each owed refund). Best effort. */
  notifyBusiness(booking: CustomerUpcomingBooking, owed: OwedByBusiness[]): Promise<void>;
  /** The slot opened: the waitlist alert an in-app cancel sends. Best effort. */
  notifyWaitlist?(booking: CustomerUpcomingBooking): Promise<void>;
  log?: (message: string) => void;
}

export type CustomerDeletionResult =
  | { ok: true; cancelledBookingIds: string[]; releasedHoldIds: string[]; owedBookingIds: string[] }
  | { ok: false; reason: "refund_failed" | "cancel_failed" | "payment_in_progress"; failedBookingId: string; cancelledBookingIds: string[]; releasedHoldIds: string[] };

export async function settleCustomerBeforeDeletion(deps: CustomerDeletionDeps): Promise<CustomerDeletionResult> {
  const cancelledBookingIds: string[] = [];
  const releasedHoldIds: string[] = [];
  const owedBookingIds: string[] = [];
  const stop = (reason: "refund_failed" | "cancel_failed" | "payment_in_progress", failedBookingId: string): CustomerDeletionResult => {
    deps.log?.(`customer deletion stopped (${reason}); ${cancelledBookingIds.length} booking(s) already settled`);
    return { ok: false, reason, failedBookingId, cancelledBookingIds, releasedHoldIds };
  };

  for (const booking of await deps.upcomingBookings()) {
    if (booking.pendingHold) {
      let released = false;
      try {
        released = await deps.releaseHold(booking);
      } catch {
        released = false;
      }
      if (!released) return stop("payment_in_progress", booking.id);
      releasedHoldIds.push(booking.id);
      continue;
    }

    let owed: OwedByBusiness[] = [];
    if (booking.paid) {
      try {
        owed = (await deps.refundBooking(booking)).owed;
      } catch {
        return stop("refund_failed", booking.id);
      }
    }
    let changed: boolean | void;
    try {
      changed = await deps.cancelBooking(booking);
    } catch {
      return stop("cancel_failed", booking.id);
    }
    cancelledBookingIds.push(booking.id);
    if (owed.length > 0) owedBookingIds.push(booking.id);
    if (changed === false && owed.length === 0) continue;
    try {
      await deps.notifyBusiness(booking, owed);
    } catch {
      deps.log?.("business email failed (customer deletion)");
    }
    if (changed === false) continue;
    try {
      await deps.notifyWaitlist?.(booking);
    } catch {
      deps.log?.("waitlist alert failed (customer deletion)");
    }
  }
  return { ok: true, cancelledBookingIds, releasedHoldIds, owedBookingIds };
}
