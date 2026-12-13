import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, requireServerRole, enforceDurableRateLimit, serverErrorStatus } from "@/lib/serverAuth";
import { getPlatformPricing } from "@/lib/platformPricing";
import { getOrCreateStripeCustomer } from "@/lib/subscriptionsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Starts a recurring Checkout Session for priority placement in search results.
 * Weekly or monthly; price is always read server-side from platformConfig.
 *
 * The subscription state itself lives in `businesses.extra.searchBoost`,
 * written by boostServer via the Stripe webhook once payment lands.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`boost-search:${user.uid}`, 20, 60 * 60 * 1000);

    const { interval } = await request.json();
    if (interval !== "week" && interval !== "month") {
      return NextResponse.json({ error: t("boost.chooseSearchPlan") }, { status: 400 });
    }

    const { data: business, error: readError } = await getSupabaseAdmin()
      .from("businesses")
      .select("extra")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    const extra = (business?.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
    const existing = extra.searchBoost as { active?: boolean; subscriptionId?: string } | undefined;
    if (existing?.active === true && existing.subscriptionId) {
      return NextResponse.json({ error: t("boost.searchAlreadyActive") }, { status: 400 });
    }

    // The vendor's one billing customer (vendor_subscriptions), so this
    // subscription, the seat item and the TR membership all invoice the same
    // Stripe record.
    const customerId = await getOrCreateStripeCustomer(user.uid, user.email || "");

    const pricing = await getPlatformPricing();
    const unitAmount = interval === "week" ? pricing.searchBoostWeeklyMinor : pricing.searchBoostMonthlyMinor;
    const origin = request.headers.get("origin") || new URL(request.url).origin;

    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [{
        price_data: {
          currency: "gbp",
          product_data: {
            name: "Priority search placement",
            description: "Ranks your business above standard listings in Turkan Abla search results.",
          },
          unit_amount: unitAmount,
          recurring: { interval },
        },
        quantity: 1,
      }],
      success_url: `${origin}/dashboard?placement=success`,
      cancel_url: `${origin}/dashboard?placement=cancelled`,
      metadata: { purpose: "search_boost", businessId: user.uid, interval },
      subscription_data: {
        metadata: { purpose: "search_boost", businessId: user.uid, interval },
      },
    });

    return NextResponse.json({ url: session.url });
  } catch (error: unknown) {
    console.error("search boost checkout error:", error);
    const message = publicErrorMessage(error, t("boost.searchCheckoutFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
