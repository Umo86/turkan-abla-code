import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { OWNER_SEAT } from "@/lib/billingCatalogue";
import { smsAllowance, type PlanId } from "@/lib/plans";
import { currencyForCountry, normalizeCountry, type SupportedCurrency } from "./markets.ts";

/**
 * Live usage counters that no plan constant can answer on its own: how big the
 * team currently is, how much of the plan's monthly SMS allowance has been
 * spent, and how many prepaid credits are left underneath it.
 *
 * What a business is ALLOWED comes from src/lib/plans.ts - seats and offers are
 * included in the plan, so nothing here prices them. This module only counts.
 */

export interface SeatUsage {
  /** Team members holding a seat, pending or active - excludes the owner. */
  members: number;
  /** Total team size, the owner included. This is what staffLimit caps. */
  total: number;
}

/**
 * Seats a business is using: pending + active rows in business_seats.
 *
 * Pending counts deliberately - an unaccepted invitation still holds a seat, so
 * a business cannot queue twenty invitations and blow past its plan's staff cap
 * the moment they are all accepted.
 *
 * (The RPC is still named billable_seat_count in the database. Nothing is
 * billed per seat any more; renaming a shipped function is a migration for no
 * behavioural gain, so the name is legacy and the meaning is "seats in use".)
 */
export async function seatCount(businessId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("billable_seat_count", { p_business: businessId });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function seatUsage(businessId: string): Promise<SeatUsage> {
  const members = await seatCount(businessId);
  return { members, total: members + OWNER_SEAT };
}

/** The vendor's country, from businesses.matching_profile. Defaults to GB. */
export async function businessCountry(businessId: string): Promise<string> {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select("matching_profile")
    .eq("id", businessId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const profile = (data?.matching_profile ?? {}) as Record<string, unknown>;
  return normalizeCountry(profile.country);
}

/** The currency this business prices services/products in (its market's). */
export async function businessCurrency(businessId: string): Promise<SupportedCurrency> {
  return currencyForCountry(await businessCountry(businessId));
}

/** Remaining prepaid SMS credits. Zero when the business has never bought any. */
export async function smsCreditBalance(businessId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from("sms_credit_balances")
    .select("balance")
    .eq("business_id", businessId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return Number(data?.balance ?? 0);
}

/**
 * Included texts already spent this calendar month (Europe/London), counted
 * from the ledger as sends minus refunds. Nothing stores this, so there is no
 * monthly reset job and no counter that can drift from what was really sent.
 */
export async function smsAllowanceUsed(businessId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("sms_allowance_used", {
    p_business: businessId,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/** Which pot paid for a text. `null` = nothing was available, so nothing was sent. */
export type SmsSpendSource = "allowance" | "credit";

/**
 * Spends one text: the plan's monthly included allowance FIRST, then a prepaid
 * credit. Returns null when neither is available, in which case the caller must
 * NOT send.
 *
 * Included first is not an optimisation - the allowance does not roll over and
 * bought credits never expire, so any other order throws away money the
 * business paid while free messages sit unused.
 *
 * The allowance number is read from plans.ts here and passed into the RPC, so
 * the database holds no second copy of a plan limit. The decision and the
 * ledger write happen inside that one function, which is what stops two
 * overlapping cron sweeps both reading "49 used" and both sending.
 *
 * Debit happens before dispatch on purpose: debiting afterwards would give away
 * messages whenever the process died between the send and the write. Pair every
 * non-null result with releaseSmsSend() on provider failure.
 */
export async function consumeSmsAllowanceOrCredit(
  businessId: string,
  plan: PlanId | string,
  reason: "reminder" | "manual_reminder",
  bookingId?: string | null
): Promise<SmsSpendSource | null> {
  const { data, error } = await getSupabaseAdmin().rpc("consume_sms_allowance_or_credit", {
    p_business: businessId,
    p_allowance: smsAllowance(plan),
    p_reason: reason,
    p_booking: bookingId ?? null,
  });
  if (error) throw new Error(error.message);
  return data === "allowance" || data === "credit" ? data : null;
}

/**
 * Returns whatever consumeSmsAllowanceOrCredit actually spent, when the
 * provider then rejected the message.
 *
 * The source has to be passed through: refunding a credit for an allowance send
 * would mint free credits out of every provider failure.
 */
export async function releaseSmsSend(
  businessId: string,
  source: SmsSpendSource,
  bookingId?: string | null
): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("refund_sms_send", {
    p_business: businessId,
    p_source: source,
    p_booking: bookingId ?? null,
  });
  if (error) console.error("[entitlements] failed to refund SMS send:", businessId, source, error.message);
}

/** Idempotent top-up, keyed on the Stripe Checkout Session id. */
export async function addSmsCredits(
  businessId: string,
  quantity: number,
  stripeSessionId?: string | null
): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("add_sms_credits", {
    p_business: businessId,
    p_quantity: quantity,
    p_session_id: stripeSessionId ?? null,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}
