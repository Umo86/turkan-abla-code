import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { getStripe } from "@/lib/stripeClient";
import { loadOwnKeys, ownKeysCustomerFor } from "@/lib/businessStripeKeysServer";

/**
 * Saves a customer's card for later, off-session use.
 *
 * This is what makes deposits and no-show fees possible: the card is attached to
 * the customer's Stripe Customer with `off_session` usage, so
 * chargeNoShowFee() can charge it without them present.
 *
 * Card only - Klarna does not support setup_future_usage or off-session reuse.
 *
 * r58: with `{ businessId }` for a business that uses its OWN Stripe keys,
 * the card is saved INSIDE that business's own Stripe account, on a Customer
 * kept per business AND account (business_stripe_customers) - the only card
 * chargeNoShowFee will use for that business. The answer then carries the
 * business's publishable key for Stripe.js. Without businessId (or for any
 * other business) the card is saved on the platform as before.
 */
export async function POST(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(req);
    const user = await requireServerUser(req);
    await enforceDurableRateLimit(`setup-intent:${user.uid}`, 20, 60 * 60 * 1000);

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" && /^[0-9a-f-]{36}$/i.test(body.businessId) ? body.businessId : "";
    if (businessId) {
      const own = await loadOwnKeys(businessId);
      if (own && own.chargesEnabled) {
        const customer = await ownKeysCustomerFor(own, businessId, { id: user.uid, email: user.email }, true);
        const ownIntent = await own.stripe.setupIntents.create({
          customer: customer ?? undefined,
          payment_method_types: ["card"],
          usage: "off_session",
          metadata: { purpose: "no_show_card", businessId, customerId: user.uid },
        });
        return NextResponse.json({ clientSecret: ownIntent.client_secret, publishableKey: own.publishableKey });
      }
    }

    const stripe = getStripe();
    const admin = getSupabaseAdmin();

    const { data: profile, error: readError } = await admin
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    let stripeCustomerId = (profile?.stripe_customer_id as string | null) || undefined;

    if (!stripeCustomerId) {
      const customer = await stripe.customers.create(
        { email: user.email || undefined, metadata: { supabaseUid: user.uid } },
        { idempotencyKey: `customer-${user.uid}` }
      );
      stripeCustomerId = customer.id;
      const { error: writeError } = await admin
        .from("profiles")
        .update({ stripe_customer_id: stripeCustomerId })
        .eq("id", user.uid);
      if (writeError) throw new Error(writeError.message);
    }

    const setupIntent = await stripe.setupIntents.create({
      customer: stripeCustomerId,
      payment_method_types: ["card"],
      // Required for the later off-session no-show charge.
      usage: "off_session",
    });

    return NextResponse.json({ clientSecret: setupIntent.client_secret, publishableKey: null });
  } catch (error: unknown) {
    console.error("create-setup-intent error:", error);
    const message = publicErrorMessage(error, t("stripe.setupIntentFailed"), localeFromRequest(req));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
