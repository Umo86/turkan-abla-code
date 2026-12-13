import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { normalizePaymentMethods } from "@/lib/paymentMethods";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceRateLimit, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { ownKeysStatus } from "@/lib/businessStripeKeysServer";

/**
 * The stored Connect state, without calling Stripe.
 *
 * The dashboard used to read this from Firestore in the browser, but the app
 * signs in with Supabase now - so that read had no identity, was refused by the
 * rules, and the panel showed every vendor as unconnected no matter what.
 */
export async function GET(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(req, ["business"]);

    const { data: business, error } = await getSupabaseAdmin()
      .from("businesses")
      .select(
        "stripe_connect_account_id, stripe_connect_charges_enabled, stripe_connect_payouts_enabled, stripe_connect_details_submitted, payment_methods"
      )
      .eq("id", user.uid)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const own = await ownKeysStatus(user.uid);

    return NextResponse.json({
      // How the owner said customers pay (src/lib/paymentMethods.ts): a
      // cash-only business is not nagged to connect Stripe.
      paymentMethods: normalizePaymentMethods(business?.payment_methods),
      accountId: (business?.stripe_connect_account_id as string | null) ?? null,
      chargesEnabled: business?.stripe_connect_charges_enabled === true,
      payoutsEnabled: business?.stripe_connect_payouts_enabled === true,
      detailsSubmitted: business?.stripe_connect_details_submitted === true,
      // r58: the business's own Stripe keys (they take precedence over
      // Connect). Only whether they are saved, usable HERE (decryptable,
      // this site's mode, feature on, 0069 applied) and can take charges.
      ownKeys: {
        connected: own.connected,
        usable: own.usable,
        chargesEnabled: own.usable,
      },
    });
  } catch (error: unknown) {
    console.error("connect-status read error:", error);
    const message = publicErrorMessage(error, t("stripe.statusLoadFailed"), localeFromRequest(req));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

// Refreshes a business's Stripe Connect onboarding status directly from Stripe.
// The account.updated webhook keeps these columns fresh in the background; this
// route exists so the dashboard can reflect onboarding the instant a vendor
// returns from Stripe, without waiting for the event.
export async function POST(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(req, ["business"]);
    // Each call reads the account from Stripe; the Payouts tab calls it on
    // open and on return from onboarding, so a generous per-instance cap.
    enforceRateLimit(`connect-status:${user.uid}`, 60, 10 * 60 * 1000);
    const admin = getSupabaseAdmin();

    const { data: business, error: readError } = await admin
      .from("businesses")
      .select("stripe_connect_account_id")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    const accountId = business?.stripe_connect_account_id as string | null;
    if (!accountId) {
      return NextResponse.json({ error: t("stripe.noAccountConnected") }, { status: 400 });
    }

    // Stripe's error text is logged, never echoed to the owner.
    let account: Awaited<ReturnType<ReturnType<typeof getStripe>["accounts"]["retrieve"]>>;
    try {
      account = await getStripe().accounts.retrieve(accountId);
    } catch (stripeError: unknown) {
      console.error("connect-status stripe error:", stripeError);
      return NextResponse.json({ error: t("stripe.statusCheckFailed") }, { status: 502 });
    }

    const status = {
      chargesEnabled: !!account.charges_enabled,
      payoutsEnabled: !!account.payouts_enabled,
      detailsSubmitted: !!account.details_submitted,
    };
    // What Stripe still needs, for the Payouts tab's "restricted" state. Only
    // the requirement KEYS (e.g. "external_account") and the disabled reason
    // are returned - never the values the owner submitted.
    const requirementsDue = [
      ...new Set([...(account.requirements?.past_due ?? []), ...(account.requirements?.currently_due ?? [])]),
    ];
    const disabledReason = account.requirements?.disabled_reason ?? null;

    const { error: writeError } = await admin
      .from("businesses")
      .update({
        stripe_connect_charges_enabled: status.chargesEnabled,
        stripe_connect_payouts_enabled: status.payoutsEnabled,
        stripe_connect_details_submitted: status.detailsSubmitted,
        stripe_connect_updated_at: new Date().toISOString(),
      })
      .eq("id", user.uid);
    if (writeError) throw new Error(writeError.message);

    return NextResponse.json({ ...status, requirementsDue, disabledReason });
  } catch (error: unknown) {
    console.error("connect-status error:", error);
    const message = publicErrorMessage(error, t("stripe.statusCheckFailed"), localeFromRequest(req));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
