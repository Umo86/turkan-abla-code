/**
 * r58 round 7 (checker note a): Stripe answers a refund for a charge that is
 * already fully refunded with `charge_already_refunded`. That happens when a
 * refund went through but recording it failed and the retry comes after the
 * 24-hour idempotency window. The money is back with the customer, so callers
 * treat it as refunded and carry on, instead of stopping (an account deletion
 * would otherwise be blocked for good).
 *
 * Dependency-free so node tests can import it.
 */
export function isAlreadyRefundedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; raw?: { code?: unknown } | null };
  return e.code === "charge_already_refunded" || e.raw?.code === "charge_already_refunded";
}
