/**
 * Map coordinates for a business address (r54 E17).
 *
 * New businesses never got a pin: nothing wrote matching_profile.latitude /
 * longitude, so Discover's map showed "0 businesses". Now:
 *
 *  1. The BROWSER geocodes the address with Mapbox when the owner saves it
 *     (sign-up "where" step, the checklist's address form, the profile
 *     editor). The site's public token (NEXT_PUBLIC_MAPBOX_TOKEN) is
 *     URL-restricted to the site's own domains, so it only works from the
 *     browser; CSP connect-src already allows https://api.mapbox.com.
 *  2. The SERVER never trusts those numbers beyond a check: real numbers, in
 *     range, not 0,0, and inside the chosen country's rough box
 *     (cleanCoordinates). Anything else is dropped, never an error.
 *  3. A UK business with no usable coordinates gets them from its postcode
 *     through postcodes.io (free, no key) at save time - see
 *     geocodeServer.ts. If that fails too the save goes ahead without a pin.
 *
 * Privacy is unchanged: coordinates are stored exactly and rounded to ~1 km
 * on the way out unless the address is published (publicCoordinate in
 * publicDataSafety.mjs).
 *
 * Import-free so node --test can load it.
 */

export type Coordinates = { latitude: number; longitude: number };

/**
 * Rough boxes [minLat, maxLat, minLng, maxLng] per country, generous at the
 * edges (islands, overseas bits close by). A country not listed is checked
 * for range only.
 */
const COUNTRY_BOXES: Record<string, readonly [number, number, number, number]> = {
  GB: [49.8, 61.0, -8.8, 2.0],
  IM: [54.0, 54.5, -4.9, -4.2],
  JE: [49.1, 49.3, -2.3, -1.9],
  GG: [49.4, 49.8, -2.8, -2.1],
  TR: [35.7, 42.2, 25.5, 45.0],
  IE: [51.3, 55.5, -10.7, -5.9],
  FR: [41.3, 51.2, -5.3, 9.7],
  DE: [47.2, 55.1, 5.8, 15.1],
  NL: [50.7, 53.6, 3.3, 7.3],
  BE: [49.4, 51.6, 2.5, 6.5],
  LU: [49.4, 50.2, 5.7, 6.6],
  IT: [35.4, 47.1, 6.6, 18.6],
  ES: [27.6, 43.9, -18.2, 4.4],
  PT: [32.6, 42.2, -31.3, -6.1],
  AT: [46.3, 49.1, 9.5, 17.2],
  CH: [45.8, 47.9, 5.9, 10.5],
  DK: [54.5, 57.8, 8.0, 15.2],
  SE: [55.3, 69.1, 11.0, 24.2],
  NO: [57.9, 71.2, 4.6, 31.1],
  FI: [59.7, 70.1, 20.5, 31.6],
  PL: [49.0, 54.9, 14.1, 24.2],
  GR: [34.8, 41.8, 19.3, 29.7],
  CY: [34.5, 35.7, 32.2, 34.6],
  BG: [41.2, 44.3, 22.3, 28.7],
  RO: [43.6, 48.3, 20.2, 29.8],
  CZ: [48.5, 51.1, 12.0, 18.9],
  HU: [45.7, 48.6, 16.1, 22.9],
};

/** Do these coordinates fall inside the country's rough box? (true for an unlisted country) */
export function coordinatesInCountry(latitude: number, longitude: number, country: string): boolean {
  const box = COUNTRY_BOXES[String(country || "").toUpperCase()];
  if (!box) return true;
  return latitude >= box[0] && latitude <= box[1] && longitude >= box[2] && longitude <= box[3];
}

/**
 * The server's check of coordinates sent by a browser. Returns them (rounded
 * to 6 decimals, ~10 cm) or null. Never throws.
 */
export function cleanCoordinates(latitude: unknown, longitude: unknown, country: string): Coordinates | null {
  if (latitude === null || latitude === undefined || latitude === "" || longitude === null || longitude === undefined || longitude === "") return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (lat === 0 && lng === 0) return null;
  if (!coordinatesInCountry(lat, lng, country)) return null;
  return { latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lng * 1e6) / 1e6 };
}

/** The address as one search line: "12 Stoke Newington High St, N16 7HU, London". */
export function addressQuery(parts: { addressLine?: unknown; localArea?: unknown; city?: unknown; postcode?: unknown }): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of [parts.addressLine, parts.localArea, parts.postcode, parts.city]) {
    const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
  }
  return out.join(", ").slice(0, 256);
}

/** Mapbox Geocoding API v6 forward search, one result, limited to the country. */
export function mapboxGeocodeUrl(query: string, country: string, token: string): string | null {
  const q = query.trim();
  if (!q || !token) return null;
  const params = new URLSearchParams({ q, limit: "1", access_token: token });
  if (/^[A-Z]{2}$/i.test(country)) params.set("country", country.toLowerCase());
  return `https://api.mapbox.com/search/geocode/v6/forward?${params.toString()}`;
}

/** Coordinates from a Mapbox v6 (or v5) answer, only when in the chosen country. */
export function parseMapboxGeocode(json: unknown, country: string): Coordinates | null {
  const features = json && typeof json === "object" ? (json as { features?: unknown }).features : null;
  if (!Array.isArray(features) || features.length === 0) return null;
  const feature = (features[0] && typeof features[0] === "object" ? features[0] : {}) as Record<string, unknown>;
  const properties = (feature.properties && typeof feature.properties === "object" ? feature.properties : {}) as Record<string, unknown>;
  const context = (properties.context && typeof properties.context === "object" ? properties.context : {}) as Record<string, unknown>;
  const countryCtx = (context.country && typeof context.country === "object" ? context.country : {}) as Record<string, unknown>;
  const foundCountry = String(countryCtx.country_code || "").toUpperCase();
  if (foundCountry && country && foundCountry !== country.toUpperCase()) return null;
  const coordinates = properties.coordinates && typeof properties.coordinates === "object"
    ? properties.coordinates as Record<string, unknown>
    : null;
  const geometry = (feature.geometry && typeof feature.geometry === "object" ? feature.geometry : {}) as Record<string, unknown>;
  const point = Array.isArray(geometry.coordinates) ? geometry.coordinates : Array.isArray(feature.center) ? feature.center : null;
  const lat = coordinates ? coordinates.latitude : point ? point[1] : null;
  const lng = coordinates ? coordinates.longitude : point ? point[0] : null;
  return cleanCoordinates(lat, lng, country);
}

/** A full UK postcode in its stored form ("N16 7HU"), or "" when there is none. */
export function ukFullPostcode(value: unknown): string {
  const text = typeof value === "string" ? value.toUpperCase() : "";
  const match = text.match(/\b([A-PR-UWYZ](?:[0-9][0-9A-HJKPSTUW]?|[A-HK-Y][0-9][0-9ABEHMNPRV-Y]?)) ?([0-9][ABD-HJLNP-UW-Z]{2})\b/);
  return match ? `${match[1]} ${match[2]}` : "";
}

/** postcodes.io lookup address for a full UK postcode. */
export function postcodesIoUrl(postcode: string): string | null {
  const clean = ukFullPostcode(postcode);
  return clean ? `https://api.postcodes.io/postcodes/${encodeURIComponent(clean.replace(" ", ""))}` : null;
}

/** Coordinates from a postcodes.io answer (always GB). */
export function parsePostcodesIo(json: unknown): Coordinates | null {
  const result = json && typeof json === "object" ? (json as { result?: unknown }).result : null;
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  return cleanCoordinates(r.latitude, r.longitude, "GB");
}

/**
 * Did the business address really change? The profile editor shows sign-up's
 * street line written out as "street, town, postcode" (BusinessContext
 * fullAddress), so that exact expansion is the same address, not a move.
 * Anything else that differs is a move ("1 Main Road" -> "21 Main Road,
 * Leeds"), and an old pin must not stay on it.
 */
export function addressMoved(oldAddress: string, newAddress: string, city?: unknown, postcode?: unknown): boolean {
  const before = String(oldAddress || "").trim().toLowerCase();
  const after = String(newAddress || "").trim().toLowerCase();
  if (before === after) return false;
  if (!before) return true;
  const parts = [before];
  for (const value of [city, postcode]) {
    const text = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (text && !parts.join(" ").includes(text)) parts.push(text);
  }
  return after !== parts.join(", ");
}
