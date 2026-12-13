import { NextResponse } from "next/server";
import { paymentSetupError, publicErrorMessage } from "@/lib/publicError";
import { COUNTRY_NOT_SUPPORTED, isStripeConnectCountry, normalizeCountry, takesOnlinePayments } from "@/lib/markets";
import { getStripe } from "@/lib/stripeClient";
import { OWNER_CONTROLLED_ACCOUNT_CONTROLLER } from "@/lib/connectRouting";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { safeInternalRedirect } from "@/lib/onboarding";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Creates (or reuses) the authenticated business's OWN Stripe account and
// returns Stripe's onboarding link. The account id is read from and written to
// public.businesses with the service role, so a caller can never request links
// for another business's connected account.
//
// Since 5 Dec 2026 every new account is OWNER-CONTROLLED: the controller
// properties of a Standard account (src/lib/connectRouting.ts) - the business
// gets the full Stripe Dashboard, Stripe bills its processing fees to the
// business directly, and Stripe collects its own identity checks. Customers'
// card payments are direct charges on that account, with no application fee:
// the money is the business's. We never ask for, see or store a Stripe secret
// key. Businesses that connected earlier keep their (Express) account.
export async function POST(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(req, ["business"]);
    // Each call can create a Stripe account (first time) and always mints an
    // account link - both are Stripe API writes worth bounding.
    await enforceDurableRateLimit(`connect-account:${user.uid}`, 10, 60 * 60 * 1000);
    const stripe = getStripe();
    const admin = getSupabaseAdmin();
    const origin = req.headers.get("origin") || new URL(req.url).origin;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const { data: business, error: readError } = await admin
      .from("businesses")
      .select("stripe_connect_account_id, matching_profile, extra")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    // Outside the Stripe Connect countries (src/lib/markets.ts) a business
    // must never start Connect onboarding - it would stall with no way to
    // finish. Its customers pay at the business instead.
    const matchingProfile = (business?.matching_profile ?? {}) as Record<string, unknown>;
    if (!takesOnlinePayments(matchingProfile.country)) {
      return NextResponse.json(
        { error: t("stripe.countryNoPayouts"), code: COUNTRY_NOT_SUPPORTED },
        { status: 400 }
      );
    }
    // The country Stripe is given: the stored one, or GB for an old row with
    // none (the historical default). It must be in the Stripe Connect list
    // (STRIPE_CONNECT_COUNTRY_CODES) - never anything else.
    const connectCountry = normalizeCountry(matchingProfile.country);
    if (!isStripeConnectCountry(connectCountry)) {
      return NextResponse.json({ error: t("stripe.countryNoPayouts"), code: COUNTRY_NOT_SUPPORTED }, { status: 400 });
    }

    let accountId = (business?.stripe_connect_account_id as string | null) || "";

    if (!accountId) {
      // The legal structure the owner chose in onboarding, so Stripe asks the
      // right questions (a limited company is not an individual). Partnership
      // and "other" are left for Stripe's own onboarding to establish.
      const legalStructure = String(((business?.extra ?? {}) as Record<string, unknown>).legalStructure || "");
      const businessType =
        legalStructure === "limited_company" ? "company" : legalStructure === "sole_trader" || legalStructure === "" ? "individual" : undefined;
      const account = await stripe.accounts.create({
        // Owner-controlled: the same controller properties as a Standard
        // account (full Dashboard, the account pays its own Stripe fees,
        // Stripe holds negative-balance liability and collects requirements).
        controller: {
          fees: { payer: OWNER_CONTROLLED_ACCOUNT_CONTROLLER.fees.payer },
          losses: { payments: OWNER_CONTROLLED_ACCOUNT_CONTROLLER.losses.payments },
          requirement_collection: OWNER_CONTROLLED_ACCOUNT_CONTROLLER.requirement_collection,
          stripe_dashboard: { type: OWNER_CONTROLLED_ACCOUNT_CONTROLLER.stripe_dashboard.type },
        },
        // The BUSINESS's own country (a Stripe Connect country), so Stripe asks
        // for a local bank account and identity documents; customer payments
        // for EU businesses are taken in EUR (src/lib/markets.ts). Fixed at
        // creation - Stripe cannot change an account's country afterwards.
        country: connectCountry,
        email: user.email || undefined,
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        ...(businessType ? { business_type: businessType } : {}),
        metadata: { businessId: user.uid },
      });
      accountId = account.id;

      const { error: writeError } = await admin
        .from("businesses")
        .update({
          stripe_connect_account_id: accountId,
          stripe_connect_account_type: "standard",
          stripe_connect_charges_enabled: account.charges_enabled === true,
          stripe_connect_payouts_enabled: account.payouts_enabled === true,
          stripe_connect_details_submitted: account.details_submitted === true,
          stripe_connect_updated_at: new Date().toISOString(),
        })
        .eq("id", user.uid);
      if (writeError) throw new Error(writeError.message);
    }

    // Where Stripe sends the vendor back to. Parameterised so the onboarding
    // wizard can return into ITSELF rather than dumping the vendor in the
    // dashboard settings tab half-way through signing up. Both paths go through
    // safeInternalRedirect, which rejects absolute URLs, "//" prefixes and
    // backslashes - without that this would be an open redirect, since the
    // values arrive from the request body.
    //
    // The defaults return the owner to the dashboard's Payouts tab, where
    // Connect lives now (it used to sit in Settings and Billing).
    const returnPath = safeInternalRedirect(
      typeof body.returnPath === "string" ? body.returnPath : null,
      "/dashboard?tab=payouts&connect=return"
    );
    const refreshPath = safeInternalRedirect(
      typeof body.refreshPath === "string" ? body.refreshPath : null,
      "/dashboard?tab=payouts&connect=refresh"
    );

    const accountLink = await stripe.accountLinks.create({
      account: accountId,
      // refresh_url is hit when the link EXPIRED or was already used, so it must
      // point somewhere that mints a fresh one - never a static page.
      refresh_url: `${origin}${refreshPath}`,
      return_url: `${origin}${returnPath}`,
      type: "account_onboarding",
    });

    return NextResponse.json({ accountId, url: accountLink.url });
  } catch (error: unknown) {
    console.error("create-connect-account error:", error);
    if (serverErrorStatus(error) !== 500) {
      return NextResponse.json({ error: publicErrorMessage(error, t("stripe.onboardingFailed"), locale) }, { status: serverErrorStatus(error) });
    }
    const failure = paymentSetupError(error, { fallback: t("stripe.onboardingFailed"), unavailable: t("stripe.connectUnavailable") }, locale);
    return NextResponse.json({ error: failure.message, paymentsUnavailable: failure.unavailable }, { status: failure.status });
  }
}
