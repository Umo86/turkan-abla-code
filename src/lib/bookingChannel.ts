import type { BookingChannel } from "./onlineCharge";

/**
 * Derives the acquisition channel for a booking SERVER-SIDE.
 *
 * The channel is reporting data (where the business's customers come from).
 * It no longer changes what anyone pays - there is no commission on any
 * channel - but it still feeds the business's own reports, so it is not taken
 * from the request body on faith: "widget" and "direct" are only honoured
 * when the request's Referer actually is the corresponding same-origin
 * booking surface:
 *
 *   /book/...        -> "direct"  (the vendor's own booking link)
 *   /embed/book/...  -> "widget"  (the vendor's website embed - the iframe's
 *                                  requests carry OUR embed URL as referrer)
 *
 * Anything else - absent or cross-origin Referer included - is recorded as
 * "marketplace". Bookings entered by the business from its own dashboard are
 * always "direct": they are the business's own customer.
 */
export function resolveBookingChannel(
  request: Request,
  requested: unknown,
  opts: { businessCreated: boolean }
): BookingChannel {
  if (opts.businessCreated) return "direct";

  const want = String(requested || "");
  if (want !== "widget" && want !== "direct") return "marketplace";

  const referer = request.headers.get("referer") || "";
  let refererUrl: URL;
  try {
    refererUrl = new URL(referer);
  } catch {
    return "marketplace";
  }

  // Same-origin check: the booking pages live on our own host. Behind Vercel
  // the original host arrives in x-forwarded-host.
  const requestHost = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (!requestHost || refererUrl.host.toLowerCase() !== requestHost) return "marketplace";

  if (want === "widget" && refererUrl.pathname.startsWith("/embed/book/")) return "widget";
  if (want === "direct" && refererUrl.pathname.startsWith("/book/")) return "direct";
  return "marketplace";
}
