import { NextResponse } from "next/server";
import { getPublicCities } from "@/lib/publicCitiesServer";
import { clientIp, enforceDurableRateLimit, serverErrorStatus } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

/**
 * GET /api/locations - the city suggestions for the customer search boxes
 * (homepage hero search, /discover). Only cities with at least one PUBLISHED
 * listing (src/lib/publicCities.ts, the public API's isPublishedBusinessRow
 * rule), with how many listings each has. No baseline cities: with no
 * listings the list is empty and the boxes suggest nothing.
 *
 * Public: rate-limited per IP like /api/reviews; the data is cached for five
 * minutes on the server (unstable_cache) and at the edge (s-maxage).
 * Response: { cities: { name: string; count: number }[], categories: string[] }
 */
export async function GET(request: Request) {
  try {
    await enforceDurableRateLimit(`public-locations:${clientIp(request)}`, 300, 60 * 60 * 1000);
  } catch (error) {
    const status = serverErrorStatus(error);
    return NextResponse.json({ cities: [] }, { status: status === 429 ? 429 : 500, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const suggestions = await getPublicCities();
    return NextResponse.json(
      Array.isArray(suggestions) ? { cities: suggestions, categories: [] } : suggestions,
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } },
    );
  } catch (error: unknown) {
    console.error("public locations error:", error);
    // Never a made-up list: an outage suggests nothing (free search still works).
    return NextResponse.json({ cities: [] }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}
