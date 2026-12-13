import "server-only";
import { parsePostcodesIo, postcodesIoUrl, type Coordinates } from "@/lib/geocode";

/**
 * Server-side fallback for a UK business with no usable coordinates from the
 * browser (r54 E17): postcodes.io (free, no key, public data). Short timeout;
 * any failure is null - a save is never blocked or slowed for long by it.
 */
export async function coordinatesFromUkPostcode(postcode: string, timeoutMs = 2500): Promise<Coordinates | null> {
  const url = postcodesIoUrl(postcode);
  if (!url) return null;
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    return parsePostcodesIo(await response.json());
  } catch {
    return null;
  }
}

/**
 * Coordinates for a saved address: the browser's (already checked with
 * cleanCoordinates), else - in the UK - the postcode's, else null.
 */
export async function resolveBusinessCoordinates(input: {
  fromBrowser: Coordinates | null;
  country: string;
  postcode: string;
}): Promise<Coordinates | null> {
  if (input.fromBrowser) return input.fromBrowser;
  if (String(input.country || "").toUpperCase() !== "GB") return null;
  return coordinatesFromUkPostcode(input.postcode);
}

/**
 * For a planned "where" save (businessOnboarding.planBusinessStep): when the
 * plan has an address but no pin, fill it from the UK postcode. Mutates
 * `matching`; does nothing when there is a pin, no postcode, or another
 * country.
 */
export async function fillPinFromPostcode(matching: Record<string, unknown>, country: string): Promise<void> {
  if (typeof matching.latitude === "number" && typeof matching.longitude === "number") return;
  if (!("postcode" in matching) || typeof matching.postcode !== "string" || !matching.postcode) return;
  const pin = await resolveBusinessCoordinates({ fromBrowser: null, country, postcode: matching.postcode });
  if (!pin) return;
  matching.latitude = pin.latitude;
  matching.longitude = pin.longitude;
}
