/**
 * Klarna - the dependency-free rule, so the server and the "Klarna available"
 * note can never disagree.
 *
 * What the code does (5 Dec 2026): booking payments are CARD ONLY.
 *
 * Klarna used to be offered on UK booking deposits because the platform's
 * booking commission paid for it. There is no commission any more (src/lib/
 * onlineCharge.ts), so:
 *   - on a business's own Stripe account (direct charges), which payment
 *     methods it has turned on is the business's own Stripe set-up, and we do
 *     not promise Klarna on its behalf;
 *   - on a legacy destination charge the platform would pay Klarna's ~3.79%
 *     + 20p out of nothing.
 * createBookingPaymentIntent therefore lists ["card"]. klarnaOnIntent still
 * reads the intent Stripe actually returned, so the note can only ever appear
 * if an intent really lists Klarna.
 *
 * Offer vouchers (/api/checkout) and the shop / gift cards
 * (/api/checkout/session) use Stripe Checkout WITHOUT an explicit method list,
 * so the methods shown there are decided by the Stripe account the session is
 * on, not by this code. We never promise Klarna on those pages.
 */

/** Payment methods listed on every booking PaymentIntent. */
export const BOOKING_PAYMENT_METHOD_TYPES: readonly string[] = ["card"];

/**
 * The client-facing truth: did the PaymentIntent we actually created list
 * Klarna? The note is driven by this, read back from Stripe, never guessed in
 * the browser.
 */
export function klarnaOnIntent(paymentMethodTypes: readonly string[] | null | undefined): boolean {
  return Array.isArray(paymentMethodTypes) && paymentMethodTypes.includes("klarna");
}

/** Klarna's UK terms page, linked from the checkout note and the help page. */
export const KLARNA_UK_TERMS_URL = "https://www.klarna.com/uk/terms-and-conditions/";
