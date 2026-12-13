/**
 * Round 5 (G4): a refund the SITE could not make, because the payment was
 * taken with the business's own Stripe keys and those keys have since been
 * removed or replaced (another account). The cancellation still goes ahead
 * (customers can always cancel within the policy); the amount owed is
 * recorded on the payment row (booking_payments.metadata.manualRefundDue) so
 * the owner sees it in the Payments tab, and both sides are told the business
 * must refund it from its own Stripe Dashboard.
 *
 * Dependency-free, for `node --test`.
 */

export const MANUAL_REFUND_KEY = "manualRefundDue";

export interface ManualRefundDue {
  amountMinor: number;
  currency: string;
  /** ISO time the cancellation found it could not refund. */
  at: string;
  cancelledBy: "business" | "customer";
  /**
   * booking_payments.refunded_minor when the record was made (refunds made
   * BEFORE the cancellation must not count against what is owed now).
   */
  refundedMinorAtRecord?: number;
  /** Set when the owner says they refunded it in their Stripe Dashboard ("Mark as refunded"). */
  resolvedAt?: string;
  resolvedBy?: string;
}

/** The metadata with the owed refund recorded (any earlier record is replaced: amounts never add up twice). */
export function withManualRefundDue(metadata: unknown, due: ManualRefundDue): Record<string, unknown> {
  const base = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as Record<string, unknown>) : {};
  const refundedAtRecord = Number(due.refundedMinorAtRecord);
  return {
    ...base,
    [MANUAL_REFUND_KEY]: {
      ...due,
      amountMinor: Math.max(0, Math.round(due.amountMinor)),
      refundedMinorAtRecord: Number.isFinite(refundedAtRecord) && refundedAtRecord > 0 ? Math.round(refundedAtRecord) : 0,
    },
  };
}

/**
 * The owner marked the owed refund as made (in their own Stripe Dashboard):
 * the record is kept (for the audit trail) but no longer shown as owed.
 * Returns null when there is nothing owed to mark.
 */
export function withManualRefundResolved(metadata: unknown, resolvedBy: string, refundedMinor: unknown = 0, at: string = new Date().toISOString()): Record<string, unknown> | null {
  if (manualRefundDueMinor(metadata, refundedMinor) <= 0) return null;
  const base = metadata as Record<string, unknown>;
  const due = base[MANUAL_REFUND_KEY] as Record<string, unknown>;
  return { ...base, [MANUAL_REFUND_KEY]: { ...due, resolvedAt: at, resolvedBy } };
}

/**
 * What the owner still owes the customer, in minor units: the recorded
 * amount less anything refunded since (a refund made in the Stripe
 * Dashboard reaches the ledger if the webhook still delivers). 0 = nothing.
 */
export function manualRefundDueMinor(metadata: unknown, refundedMinor: unknown = 0): number {
  if (!metadata || typeof metadata !== "object") return 0;
  const due = (metadata as Record<string, unknown>)[MANUAL_REFUND_KEY];
  if (!due || typeof due !== "object") return 0;
  const record = due as Record<string, unknown>;
  if (record.resolvedAt) return 0;
  const amount = Number(record.amountMinor);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const refunded = Number(refundedMinor);
  const baseline = Number(record.refundedMinorAtRecord);
  // Only refunds made AFTER the record count against it.
  const since = Math.max(0, (Number.isFinite(refunded) ? refunded : 0) - (Number.isFinite(baseline) && baseline > 0 ? baseline : 0));
  return Math.max(0, Math.round(amount - since));
}
