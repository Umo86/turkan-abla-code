/**
 * How a business's customers pay it - the PURE half.
 *
 * Asked during business onboarding ("How will your customers pay?") and
 * changeable later in the dashboard's payment settings. Stored on
 * public.businesses.payment_methods (migration 0064):
 *
 *   cash  Cash / pay at the salon. No card step anywhere: no deposits, no
 *         prepayment, no no-show card fees.
 *   card  Card online. Customers pay by card when they book (a deposit if the
 *         service sets one, otherwise the full price).
 *   both  Either. A service's deposit is still taken by card; otherwise the
 *         customer chooses to pay now by card or at the salon.
 *
 * Card payments go to the business's OWN Stripe account (Stripe Connect,
 * owner-controlled account; src/app/api/stripe/create-connect-account). The
 * platform never asks for or stores a Stripe secret key and takes no
 * commission. Card is only possible:
 *   - in a country where Stripe accounts exist for businesses (STRIPE_CONNECT_COUNTRY_CODES -
 *     src/lib/markets.ts), and
 *   - once the business's connected account can take charges
 *     (stripe_connect_charges_enabled).
 * Until then a business that chose card is treated as cash, so it never loses
 * a booking because its Stripe set-up is unfinished; the dashboard tells it so.
 *
 * Dependency-free apart from relative .ts imports, for `node --test`.
 */

import { takesOnlinePayments } from "./markets.ts";
import { bookingMoneyPlan, type BookingMoneyPlan, type DepositConfig } from "./deposits.ts";
import { isBelowOnlineMinimum } from "./onlineCharge.ts";

export const PAYMENT_METHOD_CHOICES = ["cash", "card", "both"] as const;
export type PaymentMethodsChoice = (typeof PAYMENT_METHOD_CHOICES)[number];

/** The stored default, and what anything unrecognised reads as. */
export const DEFAULT_PAYMENT_METHODS: PaymentMethodsChoice = "cash";

export function isPaymentMethodsChoice(value: unknown): value is PaymentMethodsChoice {
  return typeof value === "string" && (PAYMENT_METHOD_CHOICES as readonly string[]).includes(value);
}

/** Anything unrecognised is cash - never a card step nobody asked for. */
export function normalizePaymentMethods(value: unknown): PaymentMethodsChoice {
  return isPaymentMethodsChoice(value) ? value : DEFAULT_PAYMENT_METHODS;
}

export function choiceIncludesCard(choice: unknown): boolean {
  const value = normalizePaymentMethods(choice);
  return value === "card" || value === "both";
}

export function choiceIncludesCash(choice: unknown): boolean {
  const value = normalizePaymentMethods(choice);
  return value === "cash" || value === "both";
}

/** Can a business registered in `country` offer card payments at all? */
export function cardAvailableInCountry(country: unknown): boolean {
  return takesOnlinePayments(country);
}

/** The choices a business in `country` may pick, in display order. Outside the Stripe Connect countries: cash only. */
export function choicesForCountry(country: unknown): PaymentMethodsChoice[] {
  return cardAvailableInCountry(country) ? [...PAYMENT_METHOD_CHOICES] : ["cash"];
}

export type PaymentMethodsRefusal = "invalid" | "card_unavailable";

/** Server-side check of a submitted choice. */
export function checkPaymentMethodsChoice(
  value: unknown,
  country: unknown
): { ok: true; value: PaymentMethodsChoice } | { ok: false; code: PaymentMethodsRefusal } {
  if (!isPaymentMethodsChoice(value)) return { ok: false, code: "invalid" };
  if (choiceIncludesCard(value) && !cardAvailableInCountry(country)) return { ok: false, code: "card_unavailable" };
  return { ok: true, value };
}

/** What customers can actually do right now. */
export interface EffectivePaymentMethods {
  /** The stored choice (normalised). */
  choice: PaymentMethodsChoice;
  /** Customers may pay at the salon. */
  cash: boolean;
  /** Customers may (or must) pay by card online. */
  card: boolean;
  /** Card was chosen, but the Stripe account cannot take charges yet. */
  cardPending: boolean;
}

export function effectivePaymentMethods(input: {
  choice: unknown;
  country: unknown;
  chargesEnabled: boolean;
}): EffectivePaymentMethods {
  const choice = normalizePaymentMethods(input.choice);
  const wantsCard = choiceIncludesCard(choice) && cardAvailableInCountry(input.country);
  const card = wantsCard && input.chargesEnabled === true;
  return {
    choice,
    card,
    // A card-only business whose Stripe is not ready falls back to the salon.
    cash: choiceIncludesCash(choice) || !card,
    cardPending: wantsCard && !card,
  };
}

/**
 * Can the business's card route take charges? r58: own Stripe keys take
 * precedence over Connect - own_stripe_charges_enabled is null when no own
 * keys are saved (then Connect decides), else it alone decides.
 */
export function cardChargesEnabledForRow(row: { stripe_connect_charges_enabled?: unknown; own_stripe_charges_enabled?: unknown } | null | undefined): boolean {
  const own = row?.own_stripe_charges_enabled;
  if (own === true || own === false) return own;
  return row?.stripe_connect_charges_enabled === true;
}

/** Effective methods straight from a businesses row (service-role read). */
export function effectivePaymentMethodsForRow(row: {
  payment_methods?: unknown;
  matching_profile?: unknown;
  stripe_connect_charges_enabled?: unknown;
  own_stripe_charges_enabled?: unknown;
} | null | undefined): EffectivePaymentMethods {
  const profile = row?.matching_profile && typeof row.matching_profile === "object" ? (row.matching_profile as Record<string, unknown>) : {};
  return effectivePaymentMethods({
    choice: row?.payment_methods,
    country: profile.country,
    chargesEnabled: cardChargesEnabledForRow(row),
  });
}

/**
 * The default for an EXISTING business when the column is first added - the
 * same rule as the backfill in supabase/migrations/0064_payment_methods.sql:
 * a business already taking card payments keeps doing so alongside cash;
 * everyone else is cash.
 */
export function backfillPaymentMethods(input: { accountId?: unknown; chargesEnabled?: unknown }): PaymentMethodsChoice {
  return input.accountId && input.chargesEnabled === true ? "both" : "cash";
}

// ---------------------------------------------------------------------------
// Booking checkout
// ---------------------------------------------------------------------------

/**
 *   salon    book now, pay at the appointment
 *   deposit  pay the service's deposit by card now, the rest at the salon
 *   full     pay the whole price by card now
 */
export type BookingPaymentPath = "salon" | "deposit" | "full";

export interface BookingPaymentOptions {
  /** What the customer may do, in display order. Never empty. */
  paths: BookingPaymentPath[];
  /** The deposit plan (mode "none" when no deposit applies). */
  deposit: BookingMoneyPlan;
  /** The full price, in minor units. */
  priceMinor: number;
}

/**
 * What a customer booking this service may do, from the business's
 * effective methods and the service's own deposit:
 *
 *   no card                     -> salon            (deposits never apply)
 *   card + chargeable deposit   -> deposit          (the business requires it)
 *   card only, no deposit       -> full             (or salon if below the online minimum)
 *   both, no deposit            -> full or salon    (the customer chooses)
 *
 * The server runs this on every booking (/api/bookings refuses "salon" when
 * it is not offered; /api/payments/booking-intent refuses a path not
 * offered), and the booking screen runs the same function to draw the choice.
 */
export function bookingPaymentOptions(input: {
  methods: Pick<EffectivePaymentMethods, "cash" | "card">;
  deposit: DepositConfig | null | undefined;
  priceMinor: number;
  currency: string;
  cashBalanceAllowedByPlan: boolean;
}): BookingPaymentOptions {
  const priceMinor = Number.isFinite(input.priceMinor) ? Math.max(0, Math.round(input.priceMinor)) : 0;
  const deposit = bookingMoneyPlan(input.deposit, priceMinor, {
    canCharge: input.methods.card,
    cashBalanceAllowedByPlan: input.cashBalanceAllowedByPlan,
    currency: input.currency,
  });
  if (!input.methods.card) return { paths: ["salon"], deposit, priceMinor };
  if (deposit.mode === "deposit") return { paths: ["deposit"], deposit, priceMinor };
  const fullChargeable = priceMinor > 0 && !isBelowOnlineMinimum(priceMinor, input.currency);
  if (!fullChargeable) return { paths: ["salon"], deposit, priceMinor };
  return { paths: input.methods.cash ? ["full", "salon"] : ["full"], deposit, priceMinor };
}

// ---------------------------------------------------------------------------
// "Help me set this up"
// ---------------------------------------------------------------------------

/** The support address offered next to every payment set-up question. */
export const PAYMENTS_SUPPORT_EMAIL = "support@turkanabla.com";
