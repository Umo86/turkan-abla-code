/**
 * Money arithmetic for business figures. Import-free so node --test can load it.
 *
 * Rule (QA C4): add money up in MINOR units (pence / cents / kuruş), format
 * once with formatMoney from src/lib/i18n/format.ts. The legacy
 * bookings.price and clients.total_spent columns are integers of whole units
 * and are only fallbacks for rows that predate the minor-unit columns.
 */

/** A booking's amount in minor units. */
export function bookingMinor(booking: { priceMinor?: number | null; price?: number | null }): number {
  if (booking.priceMinor != null && Number.isFinite(Number(booking.priceMinor))) return Math.round(Number(booking.priceMinor));
  return Math.round((Number(booking.price) || 0) * 100);
}

/**
 * A CRM client's lifetime spend in minor units (QA C4).
 *
 * Two sources: the bookings actually completed (exact, from price_minor) and
 * the stored counter, which also covers history that predates online bookings
 * (walk-ins the owner marked). The larger wins, as before - but the stored
 * counter used to be WHOLE POUNDS, so max(3550, 36 * 100) showed £36.00 for a
 * single £35.50 visit.
 *
 *  - storedMinor (clients.total_spent_minor, migration 0060) is exact: use it.
 *  - a legacy row only has storedMajor. When the bookings explain it within
 *    rounding (each booking can be off by at most half a unit), the bookings'
 *    exact figure is the truth and wins.
 */
export function clientSpendMinor(input: {
  storedMinor?: number | null;
  storedMajor?: number | null;
  bookingsMinor: number;
  bookingsCount: number;
}): number {
  const bookings = Math.max(0, Math.round(Number(input.bookingsMinor) || 0));
  if (input.storedMinor != null && Number.isFinite(Number(input.storedMinor))) {
    return Math.max(bookings, Math.round(Number(input.storedMinor)));
  }
  const legacy = Math.max(0, Math.round((Number(input.storedMajor) || 0) * 100));
  if (input.bookingsCount > 0 && Math.abs(legacy - bookings) <= 50 * input.bookingsCount) return bookings;
  return Math.max(bookings, legacy);
}
