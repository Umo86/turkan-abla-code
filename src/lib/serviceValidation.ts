/**
 * Price and length of a catalogue service (QA H5). The API used to clamp
 * silently: -5 became £0.00 and 0 minutes became 5, both behind "has been
 * added to your catalogue". Now a bad value is refused with a field error, on
 * the client and again on the server, and nothing is coerced.
 *
 *  - price: whole minor units, at most PRICE_MAX_MINOR. Zero only when the
 *    owner ticked "This service is free" (`free: true`).
 *  - duration: whole minutes, SERVICE_MIN_MINUTES to SERVICE_MAX_MINUTES.
 *
 * Import-free so node --test can load it.
 */
export const SERVICE_MIN_MINUTES = 5;
export const SERVICE_MAX_MINUTES = 720;
export const SERVICE_PRICE_MAX_MINOR = 100_000_000;

export type ServiceValueField = "price" | "duration";

export function servicePriceProblem(priceMinor: unknown, free: unknown): "invalid" | "zero" | null {
  const price = typeof priceMinor === "number" ? priceMinor : typeof priceMinor === "string" && priceMinor.trim() !== "" ? Number(priceMinor) : NaN;
  if (!Number.isFinite(price) || !Number.isInteger(price) || price < 0 || price > SERVICE_PRICE_MAX_MINOR) return "invalid";
  if (price === 0 && free !== true) return "zero";
  return null;
}

export function serviceDurationProblem(durationMinutes: unknown): "invalid" | null {
  const minutes = typeof durationMinutes === "number" ? durationMinutes : typeof durationMinutes === "string" && durationMinutes.trim() !== "" ? Number(durationMinutes) : NaN;
  if (!Number.isFinite(minutes) || !Number.isInteger(minutes) || minutes < SERVICE_MIN_MINUTES || minutes > SERVICE_MAX_MINUTES) return "invalid";
  return null;
}

/** Major-unit text typed by the owner ("35.50") -> minor units, or NaN. */
export function priceInputToMinor(value: unknown): number {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return NaN;
  return Math.round(Number(text) * 100);
}

/** Minor units -> the text put back in the price field ("35.50"). */
export function minorToPriceInput(minor: number): string {
  const value = Math.max(0, Math.round(Number(minor) || 0));
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

/**
 * Does this catalogue row count as "a service customers can book" for the
 * go-live checklist ("Add your first service") and for the Türkiye webhook's
 * re-publish check? Active, and either priced above zero or EXPLICITLY marked
 * "This service is free" (services.extra.free). A legacy £0 row that was never
 * marked free does not count: the same rule the services API now applies when
 * a price of 0 is saved.
 */
export function isOfferableService(service: { price_minor?: unknown; priceMinor?: unknown; active?: unknown; free?: unknown; extra?: unknown }): boolean {
  if (service.active === false) return false;
  const price = Number(service.price_minor ?? service.priceMinor ?? 0);
  if (Number.isFinite(price) && price > 0) return true;
  const extra = service.extra && typeof service.extra === "object" ? (service.extra as Record<string, unknown>) : {};
  return price === 0 && (service.free === true || extra.free === true);
}
