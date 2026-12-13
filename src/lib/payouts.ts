// Payouts tab logic. Pure, copy-free and import-light (relative .ts imports
// only) so `node --test` can load the real module - the same rule as
// onlineCharge.ts and plans.ts. Display copy lives in
// src/lib/i18n/messages/payouts.ts, keyed by the ids returned here.

import { takesOnlinePayments } from "./markets.ts";

// ---------------------------------------------------------------------------
// Who sees the Payouts tab
// ---------------------------------------------------------------------------

/**
 * The Payouts tab is for the business OWNER of a UK/EU business only.
 *
 * - Staff never see it: payouts and the business's Stripe account are the
 *   owner's money. (Staff use /staff/dashboard, which has no Payouts
 *   tab, and every payouts route requires the "business" role.)
 * - Turkey businesses take no online payments (src/lib/markets.ts), so there
 *   is nothing to connect; they are told so instead.
 * - While the country is still loading (null) the tab stays hidden, so a TR
 *   owner never sees it flash in and out.
 */
export function payoutsTabVisible(input: { role: string | null | undefined; country: string | null | undefined }): boolean {
  if (input.role !== "business") return false;
  if (input.country === null || input.country === undefined || input.country === "") return false;
  return takesOnlinePayments(input.country);
}

// ---------------------------------------------------------------------------
// Stripe Connect setup state
// ---------------------------------------------------------------------------

export type ConnectState =
  /** No connected account yet. */
  | "not_started"
  /** Account created, but the owner has not finished Stripe's form. */
  | "details_pending"
  /** Form submitted, Stripe is checking it and asks for nothing more. */
  | "verifying"
  /** Stripe needs something more before payments can be taken. */
  | "restricted"
  /** Online payments are on; payouts to the bank are not yet. */
  | "charges_enabled"
  /** Everything is on: payments and payouts. */
  | "payouts_enabled";

export interface ConnectStatusInput {
  accountId?: string | null;
  detailsSubmitted?: boolean;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  /** Stripe's requirements.currently_due + past_due, when known. */
  requirementsDue?: string[] | null;
  /** Stripe's requirements.disabled_reason, when known. */
  disabledReason?: string | null;
}

export function connectStateOf(input: ConnectStatusInput): ConnectState {
  if (!input.accountId) return "not_started";
  if (input.chargesEnabled && input.payoutsEnabled) return "payouts_enabled";
  if (input.chargesEnabled) return "charges_enabled";
  const due = input.requirementsDue ?? [];
  if (!input.detailsSubmitted) return "details_pending";
  if (due.length > 0) return "restricted";
  // Stripe's own checks (pending verification, under review) need nothing
  // from the owner, so they read as "verifying", not "Stripe needs more".
  if (input.disabledReason && !STRIPE_IS_CHECKING.some((prefix) => input.disabledReason!.startsWith(prefix))) {
    return "restricted";
  }
  return "verifying";
}

const STRIPE_IS_CHECKING = ["requirements.pending_verification", "under_review"];

/**
 * Online payments are on, but Stripe still needs something before it pays
 * out to the bank. The owner must act, so the tab shows what is due and the
 * "Give Stripe what it needs" button instead of "nothing to do".
 */
export function payoutsBlockedByRequirements(state: ConnectState, due: readonly string[] | null | undefined): boolean {
  return state === "charges_enabled" && (due?.length ?? 0) > 0;
}

/**
 * Which of the three setup steps is current: 1 connect, 2 Stripe verifies,
 * 3 ready to take online payments. 4 means all three are done.
 */
export function currentSetupStep(state: ConnectState): 1 | 2 | 3 | 4 {
  switch (state) {
    case "not_started":
    case "details_pending":
      return 1;
    case "verifying":
    case "restricted":
      return 2;
    case "charges_enabled":
      return 3;
    case "payouts_enabled":
      return 4;
  }
}

/** True once Stripe has an account to show in its Express dashboard. */
export function canOpenExpressDashboard(input: ConnectStatusInput): boolean {
  return Boolean(input.accountId) && input.detailsSubmitted === true;
}

export type RequirementCategory = "identity" | "bank" | "business" | "other";

/**
 * Stripe's requirement keys ("individual.verification.document",
 * "external_account", "business_profile.url", ...) grouped into the three
 * things an owner understands. Order is stable and duplicates are removed.
 */
export function requirementCategories(due: readonly string[] | null | undefined): RequirementCategory[] {
  const found = new Set<RequirementCategory>();
  for (const raw of due ?? []) {
    const key = String(raw);
    if (key.startsWith("external_account")) found.add("bank");
    else if (
      /^(individual|person_|representative|owners|directors|executives|relationship)/.test(key) ||
      key.includes("verification") ||
      key.includes(".dob") ||
      key.includes("id_number")
    ) found.add("identity");
    else if (/^(business_profile|business_type|company|tos_acceptance|settings)/.test(key)) found.add("business");
    else found.add("other");
  }
  const order: RequirementCategory[] = ["identity", "bank", "business", "other"];
  return order.filter((category) => found.has(category));
}

// ---------------------------------------------------------------------------
// Payments list: exact minor-unit maths
// ---------------------------------------------------------------------------

export type PaymentDisplayStatus = "paid" | "refunded" | "partially_refunded" | "failed" | "pending";

/** booking_payments.status values worth showing an owner (not abandoned checkouts). */
export const LISTED_PAYMENT_STATUSES = ["processing", "succeeded", "failed", "refunded", "partially_refunded"] as const;

export function paymentDisplayStatus(status: unknown): PaymentDisplayStatus {
  switch (status) {
    case "succeeded":
      return "paid";
    case "refunded":
      return "refunded";
    case "partially_refunded":
      return "partially_refunded";
    case "failed":
    case "canceled":
      return "failed";
    default:
      return "pending";
  }
}

/** A non-negative safe integer from a bigint column (which arrives as a string), else 0. */
export function toMinor(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isSafeInteger(n) || n < 0) return 0;
  return n;
}

export interface PaymentSplitInput {
  status?: unknown;
  gross_minor?: unknown;
  commission_minor?: unknown;
  refunded_minor?: unknown;
  refunded_commission_minor?: unknown;
}

export interface PaymentSplitView {
  status: PaymentDisplayStatus;
  /** What the customer paid. */
  grossMinor: number;
  /**
   * Commission still kept after any refund. Always 0 for payments since
   * 5 Dec 2026 (no commission); non-zero only on older ledger rows.
   */
  commissionMinor: number;
  /** What the business receives after refunds (and any historical commission). */
  youReceiveMinor: number;
  /** How much went back to the customer. */
  refundedMinor: number;
}

/**
 * The owner-facing split of one payment, in integer minor units.
 *
 * There is no commission on new payments (commission_minor is written as 0),
 * but rows written before 5 Dec 2026 may carry one, so it is still read.
 * The ledger balances (commission + vendor net = gross, a DB check),
 * so "you receive" is always derived by SUBTRACTION, never by applying the
 * rate again - recomputing would drift a penny on odd amounts. A refund
 * returns its share of the commission too (Stripe pro-rates the application
 * fee; recordChargeRefunds mirrors that into refunded_commission_minor), so:
 *
 *   kept commission = commission - refunded commission
 *   you receive     = (gross - refunded) - kept commission
 *
 * A failed or pending payment has moved no money: everything is 0 except the
 * gross, which is shown so the owner recognises the booking.
 */
export function paymentSplit(row: PaymentSplitInput): PaymentSplitView {
  const status = paymentDisplayStatus(row.status);
  const grossMinor = toMinor(row.gross_minor);
  if (status === "failed" || status === "pending") {
    return { status, grossMinor, commissionMinor: 0, youReceiveMinor: 0, refundedMinor: 0 };
  }
  const commission = Math.min(toMinor(row.commission_minor), grossMinor);
  const refundedMinor = Math.min(toMinor(row.refunded_minor), grossMinor);
  const refundedCommission = Math.min(toMinor(row.refunded_commission_minor), commission);
  const commissionMinor = commission - refundedCommission;
  const youReceiveMinor = Math.max(0, grossMinor - refundedMinor - commissionMinor);
  return { status, grossMinor, commissionMinor, youReceiveMinor, refundedMinor };
}

/** First name only - the owner's payments list never shows a full name. */
export function firstNameOf(name: unknown): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0].slice(0, 40);
}
