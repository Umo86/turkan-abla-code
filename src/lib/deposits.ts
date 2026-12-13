/**
 * Per-service deposits - the PURE half.
 *
 * A business that takes card payments can require a card deposit at booking
 * time and let the remaining balance be paid at the appointment (the "pay the
 * balance in cash" option is a paid-plan perk - see canTakeCashBalance in
 * plans.ts). The deposit goes to the business's own Stripe account in full;
 * there is no platform commission on it or on anything else.
 *
 * Deposits only apply when the business offers card payments and its Stripe
 * account can take them (src/lib/paymentMethods.ts decides that; callers pass
 * the answer in as `canCharge`).
 *
 * Dependency-free so node --test can pin the arithmetic (same rule as
 * onlineCharge.ts / availability.ts - relative .ts imports only).
 */

import { isBelowOnlineMinimum } from "./onlineCharge.ts";

export type DepositType = "none" | "percent" | "fixed";

export interface DepositConfig {
  type: DepositType;
  /** Percent of the service price, 1-100. Used only when type === "percent". */
  percent: number;
  /** Fixed amount in minor units. Used only when type === "fixed". */
  amountMinor: number;
  /** Whether the balance may be paid in cash at the appointment (paid plans). */
  allowCashBalance: boolean;
}

export const NO_DEPOSIT: DepositConfig = { type: "none", percent: 0, amountMinor: 0, allowCashBalance: false };

/**
 * Validates and clamps a raw client value into a stored DepositConfig.
 * Anything malformed collapses to NO_DEPOSIT - a broken config must never
 * accidentally charge a customer.
 */
export function sanitizeDepositConfig(raw: unknown): DepositConfig {
  if (!raw || typeof raw !== "object") return { ...NO_DEPOSIT };
  const r = raw as Record<string, unknown>;
  const type: DepositType = r.type === "percent" || r.type === "fixed" ? r.type : "none";
  if (type === "none") return { ...NO_DEPOSIT, allowCashBalance: r.allowCashBalance === true };
  const percent = type === "percent" ? Math.min(100, Math.max(1, Math.round(Number(r.percent) || 0))) : 0;
  const amountMinor = type === "fixed" ? Math.min(100_000_000, Math.max(0, Math.round(Number(r.amountMinor) || 0))) : 0;
  return { type, percent, amountMinor, allowCashBalance: r.allowCashBalance === true };
}

/**
 * The deposit due for a service priced `priceMinor`, in minor units.
 *
 * Always clamped to [0, priceMinor]: a deposit can never exceed the price
 * (a fixed amount set above the price, or a rounding artefact, would otherwise
 * leave a negative balance). A percent rounds to the nearest penny.
 */
export function depositMinorFor(config: DepositConfig | null | undefined, priceMinor: number): number {
  if (!config || config.type === "none") return 0;
  if (!Number.isFinite(priceMinor) || priceMinor <= 0) return 0;
  const raw = config.type === "percent"
    ? Math.round((priceMinor * config.percent) / 100)
    : Math.round(config.amountMinor);
  return Math.min(priceMinor, Math.max(0, raw));
}

/** The balance left to pay after the deposit, in minor units (never negative). */
export function balanceMinor(priceMinor: number, depositMinor: number): number {
  if (!Number.isFinite(priceMinor) || priceMinor <= 0) return 0;
  return Math.max(0, priceMinor - Math.max(0, depositMinor));
}

/**
 * Can this deposit actually be charged online? A deposit below the online
 * minimum (£5 - Stripe/Klarna fixed cost dominates) cannot be taken, so the
 * booking must fall back to pay-in-salon rather than fail at the PaymentIntent.
 */
export function isDepositChargeable(depositMinor: number, currency: string = "gbp"): boolean {
  return depositMinor > 0 && !isBelowOnlineMinimum(depositMinor, currency);
}

/**
 * The full booking money plan, decided server-side from the trusted service
 * price and the business's plan/Stripe state. `mode`:
 *   - "none"    : no deposit configured, or it can't be charged -> pay in salon
 *   - "deposit" : charge the deposit now, balance settled at the salon
 * When mode is "deposit", `balanceMethod` is "cash" only if the service allows
 * it AND the plan permits it; otherwise the balance is simply "on_day".
 */
export interface BookingMoneyPlan {
  mode: "none" | "deposit";
  priceMinor: number;
  depositMinor: number;
  balanceDueMinor: number;
  balanceMethod: "cash" | "on_day" | "none";
}

export function bookingMoneyPlan(
  config: DepositConfig | null | undefined,
  priceMinor: number,
  opts: { canCharge: boolean; cashBalanceAllowedByPlan: boolean; currency?: string }
): BookingMoneyPlan {
  const depositMinor = depositMinorFor(config, priceMinor);
  if (!opts.canCharge || !isDepositChargeable(depositMinor, opts.currency)) {
    return { mode: "none", priceMinor, depositMinor: 0, balanceDueMinor: priceMinor, balanceMethod: "none" };
  }
  const balance = balanceMinor(priceMinor, depositMinor);
  const cash = balance > 0 && config?.allowCashBalance === true && opts.cashBalanceAllowedByPlan;
  return {
    mode: "deposit",
    priceMinor,
    depositMinor,
    balanceDueMinor: balance,
    balanceMethod: balance === 0 ? "none" : cash ? "cash" : "on_day",
  };
}
