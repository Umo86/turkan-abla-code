/**
 * Where a customer's card payment is made - the PURE half of Stripe Connect.
 *
 * Two kinds of connected account exist (businesses.stripe_connect_account_type,
 * migration 0064):
 *
 *   standard  Every account created from 5 Dec 2026. The business OWNS it: full
 *             Stripe Dashboard, Stripe bills its processing fees to the
 *             business directly, Stripe collects its own KYC (controller
 *             properties equal to a Standard account). Payments are DIRECT
 *             charges made on the business's account (`stripeAccount` request
 *             option): the money is the business's from the first moment.
 *   express   Accounts created before that (platform-controlled Express).
 *             These keep working with DESTINATION charges on the platform,
 *             transferred in full to the business - with no application fee.
 *             Caveat: on a destination charge Stripe bills its processing fee
 *             to the platform, so the platform carries that cost for these
 *             businesses until they reconnect with their own account.
 *
 * No path ever sets `application_fee_amount`: there is no commission.
 *
 * The choice is made per CHARGE and frozen on the ledger row
 * (stripe_direct_account): a refund must be made where the charge was made,
 * even if the business has since reconnected a different account.
 *
 * Dependency-free, for `node --test`.
 */

export type ConnectAccountKind = "standard" | "express";

/** Anything not explicitly "standard" is a legacy Express account. */
export function connectAccountKind(value: unknown): ConnectAccountKind {
  return value === "standard" ? "standard" : "express";
}

/** Direct charges on the business's own account? */
export function usesDirectCharges(kind: unknown): boolean {
  return connectAccountKind(kind) === "standard";
}

/** Controller properties equal to a Standard account (owner-controlled). */
export const OWNER_CONTROLLED_ACCOUNT_CONTROLLER = {
  fees: { payer: "account" },
  losses: { payments: "stripe" },
  requirement_collection: "stripe",
  stripe_dashboard: { type: "full" },
} as const;

export interface ChargeRouting {
  /**
   * The connected account the charge is made ON (direct charge), or null when
   * it is made on the platform and transferred (legacy destination charge).
   * Stored as booking_payments / orders / vouchers `stripe_direct_account`.
   */
  directAccount: string | null;
  /** Extra PaymentIntent params (destination only). Never an application fee. */
  intentData: { transfer_data?: { destination: string }; on_behalf_of?: string };
  /** Stripe request options: `stripeAccount` for a direct charge. */
  requestOptions: { stripeAccount?: string };
}

/** How to route a new charge for this business's connected account. */
export function chargeRouting(accountId: string, kind: unknown): ChargeRouting {
  if (usesDirectCharges(kind)) {
    return { directAccount: accountId, intentData: {}, requestOptions: { stripeAccount: accountId } };
  }
  return {
    directAccount: null,
    // on_behalf_of makes the business the settlement merchant (its name on
    // the customer's statement) while the platform carries the charge.
    intentData: { transfer_data: { destination: accountId }, on_behalf_of: accountId },
    requestOptions: {},
  };
}

// ---------------------------------------------------------------------------
// r58: charges made with the business's OWN Stripe keys
// ---------------------------------------------------------------------------
//
// Recorded in the same ledger column (stripe_direct_account) as "own:<acct>",
// so a refund or read goes back to the same business's own key - and, when
// those keys have since been replaced by another account's, is refused rather
// than tried somewhere else (src/lib/stripeLocationServer.ts).

export const OWN_KEYS_LEDGER_PREFIX = "own:";

export function ownKeysLedger(accountId: string): string {
  return `${OWN_KEYS_LEDGER_PREFIX}${accountId}`;
}

export function isOwnKeysLedger(value: unknown): value is string {
  return typeof value === "string" && /^own:acct_[0-9A-Za-z]+$/.test(value);
}

/** The Stripe account id an own-keys ledger value names, or null. */
export function ownKeysAccountOf(value: unknown): string | null {
  return isOwnKeysLedger(value) ? value.slice(OWN_KEYS_LEDGER_PREFIX.length) : null;
}

/**
 * Routing for a charge made with the business's own key: a plain charge on
 * its own account - no Connect header, no transfer, no fee.
 */
export function ownKeysChargeRouting(accountId: string): ChargeRouting {
  return { directAccount: ownKeysLedger(accountId), intentData: {}, requestOptions: {} };
}

/**
 * Request options for reading or refunding a charge recorded with
 * `directAccount`. An own-keys charge needs NO header (it is read with the
 * business's own client, never the platform's - see stripeForLedger).
 */
export function requestOptionsFor(directAccount: unknown): { stripeAccount?: string } {
  if (typeof directAccount !== "string" || !directAccount || directAccount.startsWith(OWN_KEYS_LEDGER_PREFIX)) return {};
  return { stripeAccount: directAccount };
}

/**
 * Refund params for a charge recorded with `directAccount`. A direct charge
 * is refunded on the business's own account (pass requestOptionsFor too). A
 * destination charge pulls the money back from the business's transfer, and
 * - for a charge taken before 5 Dec 2026 that still carried a commission -
 * hands that commission back too, so the platform never keeps a cut of a
 * refunded payment. (On a charge without a fee the flag changes nothing.)
 */
export function refundRoutingFor(directAccount: unknown): { reverse_transfer?: true; refund_application_fee?: true } {
  if (isOwnKeysLedger(directAccount)) return {};
  return requestOptionsFor(directAccount).stripeAccount ? {} : { reverse_transfer: true, refund_application_fee: true };
}
