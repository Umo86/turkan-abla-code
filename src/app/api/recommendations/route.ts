import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { listImageUrl } from "@/lib/businessImages";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { rankBusinesses } from "@/lib/recommendations";
import type { BusinessMatchingProfile, CustomerRecommendationPreferences } from "@/lib/onboarding";
import { rowToPublicBusiness, type BusinessRow } from "@/lib/businessMapping";
import { isPublishedBusinessRow, publicMatchingProfile, publicPostcode } from "@/lib/publicDataSafety.mjs";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Vendors matched to what the customer told us during onboarding.
 *
 * Both sides now come from Supabase. Previously the customer's preferences were
 * read from `profiles.recommendation_preferences` while the businesses were
 * fetched from FIRESTORE - two different databases - so onboarding answers could
 * never actually reach a business and every customer saw an empty list.
 *
 * The ranking itself (src/lib/recommendations.ts) is unchanged; it takes plain
 * objects and does not care where they came from.
 */
export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["customer"]);
    await enforceDurableRateLimit(`recommendations:${user.uid}`, 120, 60 * 60 * 1000);

    const preferences = user.profile.recommendationPreferences as CustomerRecommendationPreferences | undefined;
    if (!preferences?.services?.length) return NextResponse.json({ recommendations: [] });

    // Both safety predicates pushed into SQL. `listing_status` is indexed and is
    // the same predicate the RLS policy uses, so this is the path the database
    // already optimises for.
    const { data, error } = await getSupabaseAdmin()
      .from("businesses")
      .select(
        "id, business_name, company_name, slug, logo, header_image, borough, listing_status, trust_state, rating_sum, rating_count, matching_profile, extra"
      )
      .eq("listing_status", "published")
      .not("trust_state", "in", "(rejected,suspended)")
      .limit(500);

    if (error) {
      // Degrade to "no matches" rather than 500ing the customer dashboard.
      console.error("recommendations: business source unavailable:", error.message);
      return NextResponse.json({ recommendations: [] });
    }

    const businesses = ((data ?? []) as BusinessRow[])
      // Belt and braces over the SQL predicates: this also applies the
      // production test-fixture marker check.
      .filter((row) => isPublishedBusinessRow(row))
      .map(rowToPublicBusiness)
      // List payload: images by URL, never inline base64.
      .map((business) => ({
        ...business,
        logo: listImageUrl(business.logo, business.id, "logo"),
        headerImage: listImageUrl(business.headerImage, business.id, "header"),
      }));

    // Ranked on the full rows (distance, postcode match), then stripped to
    // what a listing may show: the raw profile carried the full postcode and
    // exact coordinates of businesses that keep their address private.
    const publishAddressById = new Map(
      ((data ?? []) as BusinessRow[]).map((row) => [row.id, (row.extra as Record<string, unknown> | null)?.publishAddress === true])
    );
    const recommendations = rankBusinesses(preferences, businesses).map((business) => {
      const publishAddress = publishAddressById.get(business.id) === true;
      return {
        ...business,
        postcode: publicPostcode(business.postcode, publishAddress),
        matchingProfile: publicMatchingProfile(business.matchingProfile, publishAddress) as BusinessMatchingProfile | null,
      };
    });
    return NextResponse.json({ recommendations });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("recommendations.loadFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}
