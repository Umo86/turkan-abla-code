"use client";

import { addressQuery, mapboxGeocodeUrl, parseMapboxGeocode, type Coordinates } from "@/lib/geocode";
import { mapboxToken } from "@/lib/mapbox";

/**
 * Geocode a business address in the browser with Mapbox (r54 E17). The
 * public token is restricted to the site's domains, so this only works from
 * the browser. No token, a slow answer (over 4 s), no match, or a match in
 * another country: null - the save goes ahead and the server may still use
 * the UK postcode (geocodeServer.ts).
 */
export async function geocodeAddressInBrowser(parts: {
  addressLine?: unknown;
  localArea?: unknown;
  city?: unknown;
  postcode?: unknown;
  country: string;
}): Promise<Coordinates | null> {
  const url = mapboxGeocodeUrl(addressQuery(parts), parts.country, mapboxToken());
  if (!url) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    return parseMapboxGeocode(await response.json(), parts.country);
  } catch {
    return null;
  }
}

/** The fields a "where" save sends: the pin, or nothing. */
export async function wherePin(where: Record<string, unknown>, country: string): Promise<{ latitude?: number; longitude?: number }> {
  if (!String(where.addressLine || "").trim()) return {};
  const pin = await geocodeAddressInBrowser({ addressLine: where.addressLine, localArea: where.localArea, city: where.city, postcode: where.postcode, country });
  return pin ? { latitude: pin.latitude, longitude: pin.longitude } : {};
}
