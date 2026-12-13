/**
 * Google Places - the SERVER half. Fetches the rating snapshot the client is
 * never trusted to supply (see googlePlaces.ts for the trust rule).
 *
 * Brevo contract: optional integration, silently degrades. Without
 * GOOGLE_MAPS_SERVER_API_KEY the details import still works end to end - the
 * "on Google" badge simply never appears. Nothing here ever throws into a
 * caller, and neither the key nor the request URL may appear in any log or
 * error message: the API routes echo error.message to the browser.
 *
 * Why a second key: the browser key (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) is
 * referrer-restricted, so Google rejects it for server-to-server calls.
 */

import {
  isValidGooglePlaceId,
  mapsUriFallback,
  shouldRefreshSnapshot,
  type GooglePlaceSnapshot,
} from "./googlePlaces.ts";

// Trimmed + first-token, same paste tolerance as the browser key
// (src/lib/mapsKey.ts) - a trailing newline in a Vercel paste once broke the
// discover map silently; the server key gets the same protection.
function serverKey(): string {
  return (process.env.GOOGLE_MAPS_SERVER_API_KEY || "").trim().split(/\s+/)[0] || "";
}

export function isGooglePlacesServerConfigured(): boolean {
  return Boolean(serverKey());
}

export type PlaceFetchResult =
  | { kind: "ok"; snapshot: GooglePlaceSnapshot }
  | { kind: "gone" } // the listing no longer exists on Google
  | { kind: "unavailable" }; // transient or config failure - keep what we have

const GOOGLE_MAPS_URI = /^https:\/\/(maps\.google\.com\/|www\.google\.com\/maps)/;

/**
 * Places API (New) Place Details, field-masked to exactly the three fields
 * the badge needs (rating/userRatingCount bill as Pro SKU - one call per
 * business per 24h at most, throttled by shouldRefreshSnapshot).
 */
export async function fetchGooglePlaceSnapshot(placeId: string): Promise<PlaceFetchResult> {
  try {
    const key = serverKey();
    if (!key || !isValidGooglePlaceId(placeId)) return { kind: "unavailable" };
    const response = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      headers: {
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "rating,userRatingCount,googleMapsUri",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(4000),
    });
    if (response.status === 404) {
      console.warn("[googlePlaces] listing gone from Google");
      return { kind: "gone" };
    }
    if (!response.ok) {
      // Status only - never the body, which can echo the request URL.
      console.warn("[googlePlaces] details fetch failed:", response.status);
      return { kind: "unavailable" };
    }
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const rating = Number(body.rating);
    const ratingCount = Number(body.userRatingCount);
    const rawUri = typeof body.googleMapsUri === "string" ? body.googleMapsUri : "";
    return {
      kind: "ok",
      snapshot: {
        placeId,
        // A review-less listing omits both fields; stored as zeros the badge
        // predicate refuses, while fetchedAt still throttles re-fetching.
        rating: Number.isFinite(rating) ? Math.round(rating * 10) / 10 : 0,
        ratingCount: Number.isInteger(ratingCount) && ratingCount > 0 ? ratingCount : 0,
        mapsUri: GOOGLE_MAPS_URI.test(rawUri) ? rawUri : mapsUriFallback(placeId),
        fetchedAt: Date.now(),
      },
    };
  } catch {
    console.warn("[googlePlaces] details fetch errored");
    return { kind: "unavailable" };
  }
}

/**
 * What businesses.extra.googlePlace should be after a save/refresh that
 * carries `placeId`. Shared by the onboarding route, the profile PATCH and
 * the refresh endpoint so link/refresh semantics cannot drift:
 *
 *  - fresh-enough existing snapshot for the SAME id -> kept as-is (a failed
 *    or throttled refresh must never bump fetchedAt and extend the 30-day
 *    display window)
 *  - listing gone -> bare `{ placeId }`, dropping the stale numbers now
 *  - fetch unavailable / unconfigured -> existing record kept for the same
 *    id, else bare `{ placeId }` (link recorded, numbers pending)
 */
export async function resolveGooglePlaceRecord(existing: unknown, placeId: string): Promise<Record<string, unknown>> {
  const existingRecord =
    existing && typeof existing === "object" && (existing as Record<string, unknown>).placeId === placeId
      ? (existing as Record<string, unknown>)
      : null;
  if (!isGooglePlacesServerConfigured() || !shouldRefreshSnapshot(existing, placeId)) {
    return existingRecord ?? { placeId };
  }
  const result = await fetchGooglePlaceSnapshot(placeId);
  if (result.kind === "ok") return result.snapshot as unknown as Record<string, unknown>;
  if (result.kind === "gone") return { placeId };
  return existingRecord ?? { placeId };
}
