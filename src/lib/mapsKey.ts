/**
 * The ONE reader for the browser-side Google Maps env pair.
 *
 * Exists because of a real outage: the Vercel value of
 * NEXT_PUBLIC_GOOGLE_MAPS_API_KEY once contained TWO keys separated by a
 * newline (a bad paste). The Maps JS still loaded, so there were no console
 * errors - but tile authentication failed silently and the discover map
 * rendered an empty panel. Trimming and taking the first whitespace-separated
 * token turns that class of paste accident into a WORKING key.
 *
 * Every consumer must read through these helpers - never process.env
 * directly (pinned by tests/google-places.test.mjs).
 */

export function mapsBrowserKey(): string {
  return (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim().split(/\s+/)[0] || "";
}

export function mapsEnabled(): boolean {
  return (process.env.NEXT_PUBLIC_GOOGLE_MAPS_ENABLED || "").trim() === "true";
}
