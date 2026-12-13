import { NextResponse } from "next/server";
import { DEFAULT_PLATFORM_PRICING, OFFER_BOOST_DAYS, getPlatformPricing } from "@/lib/platformPricing";

export const dynamic = "force-dynamic";

/**
 * Public read of the promotion prices so business-facing UI can show the right
 * figures. Display only - the charge itself always re-reads the price
 * server-side, so a tampered response here cannot change what Stripe bills.
 */
export async function GET() {
  try {
    const pricing = await getPlatformPricing();
    return NextResponse.json(
      { pricing, offerBoostDays: OFFER_BOOST_DAYS },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
    );
  } catch {
    return NextResponse.json(
      { pricing: DEFAULT_PLATFORM_PRICING, offerBoostDays: OFFER_BOOST_DAYS },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}
