import { toPlanId, type PlanId } from "./plans.ts";

// Online customer payments - the pure half. No secrets, safe to import from
// server routes and client components alike.
//
// NO COMMISSION (owner decision, 5 Dec 2026). Turkan Abla earns from the
// plans it sells to businesses (src/lib/plans.ts), never from their
// customers. Every online charge - booking deposit, full prepayment, no-show
// fee, shop order, offer voucher - goes to the business's own Stripe account
// in full: there is no application fee and no platform cut, on any plan, in
// any country, on any booking channel. Stripe's own processing fees are
// between the business and Stripe.
//
// The ledger (public.booking_payments) keeps its commission columns so rows
// written before this change still read correctly; new rows always carry 0
// commission and vendor net = gross. ledgerFor() is the only place they are
// produced, so "no cut" cannot drift between call sites.
//
// Dependency-free apart from relative .ts imports, for `node --test`.

/** New or returning AT THIS BUSINESS - recorded for reporting only. */
export type CustomerTier = "new" | "repeat";

/**
 * How the booking reached the business (reporting only - it no longer
 * changes what anyone pays):
 *
 *   marketplace - our listing, search, offers
 *   widget      - the business's own website embed
 *   direct      - the business's own booking link, or entered by hand in-salon
 */
export type BookingChannel = "marketplace" | "widget" | "direct";

/** The platform's share of every customer payment: nothing. */
export const PLATFORM_SHARE_OF_CUSTOMER_PAYMENTS = 0;

/**
 * Smallest amount taken online, in minor units. Card processing has a fixed
 * per-charge cost (about 20p in the UK) that dominates tiny charges, so a
 * deposit below this is not taken online: the customer pays at the salon.
 */
export const MIN_ONLINE_BOOKING_MINOR = 500;

/**
 * The same floor per charge currency. EUR is set to roughly the GBP floor's
 * value (the fixed processing cost is what it protects against), not the same
 * face value. Unknown currencies fall back to the GBP floor.
 */
export const MIN_ONLINE_BOOKING_MINOR_BY_CURRENCY: Readonly<Record<string, number>> = {
  gbp: MIN_ONLINE_BOOKING_MINOR,
  eur: 600,
};

export function minOnlineBookingMinor(currency: string = "gbp"): number {
  return MIN_ONLINE_BOOKING_MINOR_BY_CURRENCY[String(currency || "gbp").toLowerCase()] ?? MIN_ONLINE_BOOKING_MINOR;
}

/** True when the amount is too small to take online. */
export function isBelowOnlineMinimum(grossMinor: number, currency: string = "gbp"): boolean {
  return !Number.isFinite(grossMinor) || grossMinor < minOnlineBookingMinor(currency);
}

/** One customer payment, as written to the ledger. */
export interface ChargeLedger {
  grossMinor: number;
  tier: CustomerTier;
  channel: BookingChannel;
  /** The business's plan when the charge was made (reporting only). */
  plan: PlanId;
  /** Always 0. */
  rate: 0;
  /** Always 0. */
  commissionMinor: 0;
  /** Always the whole charge. */
  vendorNetMinor: number;
}

/** The ledger row for a charge of `grossMinor`: the business receives all of it. */
export function ledgerFor(
  grossMinor: number,
  tier: CustomerTier,
  channel: BookingChannel = "marketplace",
  plan: PlanId | string = "free"
): ChargeLedger {
  const gross = Number.isFinite(grossMinor) && grossMinor > 0 ? Math.round(grossMinor) : 0;
  return { grossMinor: gross, tier, channel, plan: toPlanId(plan), rate: 0, commissionMinor: 0, vendorNetMinor: gross };
}
