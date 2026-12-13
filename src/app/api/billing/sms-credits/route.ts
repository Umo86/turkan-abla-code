import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { SMS_CREDITS_PURPOSE, SMS_PACKS, isSmsPackId } from "@/lib/billingCatalogue";
import { getOrCreateStripeCustomer } from "@/lib/subscriptionsServer";
import { smsCreditBalance } from "@/lib/entitlements";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Buys a prepaid SMS credit pack.
 *
 * One-off Checkout, not a metered subscription: the platform is never out of
 * pocket for Infobip, the vendor can never receive a surprise bill, and sending
 * simply stops at a zero balance. Credits are added by the webhook (via
 * add_sms_credits, idempotent on the session id) — never here, because the
 * customer has not paid yet at this point.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`sms-credits:${user.uid}`, 20, 60 * 60 * 1000);

    const body = (await request.json()) as { pack?: unknown; returnTo?: unknown };
    if (!isSmsPackId(body.pack)) {
      return NextResponse.json({ error: t("billing.invalidCreditPack") }, { status: 400 });
    }
    const pack = SMS_PACKS[body.pack];

    const origin = request.headers.get("origin") || new URL(request.url).origin;
    const customerId = await getOrCreateStripeCustomer(user.uid, user.email);

    // Prices are read from the server-side catalogue; the browser only ever
    // names which pack it wants.
    const priceId = process.env[pack.envVar];

    const session = await getStripe().checkout.sessions.create({
      mode: "payment",
      customer: customerId,
      line_items: [
        priceId
          ? { price: priceId, quantity: 1 }
          : {
              // Falls back to inline pricing so credit packs still work before
              // the Stripe Price objects are created.
              price_data: {
                currency: "gbp",
                product_data: { name: `${pack.label} — Turkan Abla SMS credits` },
                unit_amount: pack.priceMinor,
              },
              quantity: 1,
            },
      ],
      // Packs are bought from Settings or from CRM > Credits; come back to where they were bought.
      success_url: body.returnTo === "crm" ? `${origin}/dashboard?tab=clients&crm=credits&credits=purchased` : `${origin}/dashboard?tab=settings&credits=purchased`,
      cancel_url: body.returnTo === "crm" ? `${origin}/dashboard?tab=clients&crm=credits&credits=cancelled` : `${origin}/dashboard?tab=settings&credits=cancelled`,
      metadata: {
        purpose: SMS_CREDITS_PURPOSE,
        businessId: user.uid,
        pack: pack.id,
        credits: String(pack.credits),
      },
    });

    if (!session.url) return NextResponse.json({ error: t("common.noCheckoutUrl") }, { status: 502 });
    return NextResponse.json({ url: session.url, credits: pack.credits, balance: await smsCreditBalance(user.uid) });
  } catch (error: unknown) {
    console.error("sms-credits error:", error);
    const message = publicErrorMessage(error, t("billing.creditPurchaseFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
