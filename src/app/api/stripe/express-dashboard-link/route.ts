import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { COUNTRY_NOT_SUPPORTED, takesOnlinePayments } from "@/lib/markets";
import { getStripe } from "@/lib/stripeClient";
import { usesDirectCharges } from "@/lib/connectRouting";

/** The full Stripe Dashboard, where an owner-controlled account signs in. */
const STRIPE_DASHBOARD_URL = "https://dashboard.stripe.com/";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Where the CALLER manages their own Stripe account: balance, payout
 * schedule, payouts, bank details and Stripe's own fees.
 *
 *  - An owner-controlled account (every account since 5 Dec 2026) has the
 *    full Stripe Dashboard: the owner signs in to dashboard.stripe.com with
 *    their own Stripe login, so the link is simply that.
 *  - A legacy Express account gets a one-time Express dashboard login link.
 *
 * Security:
 *  - requireServerUser verifies the Supabase token and refuses banned accounts
 *    (profiles.extra.isBanned) before anything else runs.
 *  - Only the "business" role (the owner) passes. Staff have role "staff".
 *  - The connected account id is read from the caller's OWN businesses row
 *    (id = the verified uid). The request body and query string are never
 *    read, so a caller cannot ask for another business's dashboard.
 *  - Durable rate limit: every call mints a Stripe login link.
 */
export async function POST(req: Request) {
  const t = makeT(apiMessages, localeFromRequest(req));
  try {
    const user = await requireServerUser(req);
    if (user.role !== "business") {
      return NextResponse.json({ error: t("stripe.ownerOnly") }, { status: 403 });
    }
    if (user.profile.isBanned === true) {
      return NextResponse.json({ error: t("stripe.ownerOnly") }, { status: 403 });
    }
    await enforceDurableRateLimit(`express-dashboard:${user.uid}`, 30, 60 * 60 * 1000);

    const { data: business, error: readError } = await getSupabaseAdmin()
      .from("businesses")
      .select("id, stripe_connect_account_id, stripe_connect_account_type, stripe_connect_details_submitted, matching_profile")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    // Ownership: the row must exist and be the caller's own.
    if (!business || String(business.id) !== user.uid) {
      return NextResponse.json({ error: t("stripe.ownerOnly") }, { status: 403 });
    }

    const matchingProfile = (business.matching_profile ?? {}) as Record<string, unknown>;
    if (!takesOnlinePayments(matchingProfile.country)) {
      return NextResponse.json({ error: t("stripe.countryNoPayouts"), code: COUNTRY_NOT_SUPPORTED }, { status: 400 });
    }

    const accountId = (business.stripe_connect_account_id as string | null) || "";
    if (!accountId) {
      return NextResponse.json({ error: t("stripe.noAccountConnected") }, { status: 400 });
    }
    // The business's own full Stripe Dashboard: it signs in there itself.
    if (usesDirectCharges(business.stripe_connect_account_type)) {
      return NextResponse.json({ url: STRIPE_DASHBOARD_URL });
    }
    // Stripe refuses login links for an account that has not finished
    // onboarding; say so plainly instead of surfacing Stripe's error.
    if (business.stripe_connect_details_submitted !== true) {
      return NextResponse.json({ error: t("stripe.finishOnboardingFirst") }, { status: 409 });
    }

    // Stripe's own error text (account type, onboarding state, ids) is never
    // shown to the owner: log it, answer with our own sentence.
    let url: string;
    try {
      url = (await getStripe().accounts.createLoginLink(accountId)).url;
    } catch (stripeError: unknown) {
      console.error("express-dashboard-link stripe error:", stripeError);
      return NextResponse.json({ error: t("stripe.dashboardLinkFailed") }, { status: 502 });
    }
    return NextResponse.json({ url });
  } catch (error: unknown) {
    console.error("express-dashboard-link error:", error);
    const message = publicErrorMessage(error, t("stripe.dashboardLinkFailed"), localeFromRequest(req));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
