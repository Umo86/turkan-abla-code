import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripeClient";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { EMAIL_CREDITS_PURPOSE, EMAIL_PACKS, isEmailPackId } from "@/lib/billingCatalogue";
import { getOrCreateStripeCustomer } from "@/lib/subscriptionsServer";
import { CrmError, crmErrorResponse, crmT, requireCrmOwner } from "@/lib/crm/crmApi";

export const dynamic = "force-dynamic";

/**
 * Buys a prepaid CRM email pack - every plan (Bronze, Silver, Gold), in
 * every country. One-off Checkout, same shape as /api/billing/sms-credits:
 * the browser only names the pack, the price comes from billingCatalogue.ts
 * (a STRIPE_PRICE_EMAIL_* env price when set, else inline price_data), and
 * credits are added by the webhook via add_email_credits (idempotent on the
 * session id) - never here, because nothing has been paid yet.
 */
export async function POST(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    await enforceDurableRateLimit(`email-credits:${user.uid}`, 20, 60 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as { pack?: unknown };
    if (!isEmailPackId(body.pack)) throw new CrmError("err.badPack", 400);
    const pack = EMAIL_PACKS[body.pack];
    if (!process.env.STRIPE_SECRET_KEY) throw new CrmError("err.checkoutUnavailable", 503);

    const origin = request.headers.get("origin") || new URL(request.url).origin;
    let session;
    try {
      const customerId = await getOrCreateStripeCustomer(user.uid, user.email);
      const priceId = process.env[pack.envVar];
      session = await getStripe().checkout.sessions.create({
        mode: "payment",
        customer: customerId,
        line_items: [
          priceId
            ? { price: priceId, quantity: 1 }
            : { price_data: { currency: "gbp", product_data: { name: `${pack.label} - Turkan Abla email credits` }, unit_amount: pack.priceMinor }, quantity: 1 },
        ],
        success_url: `${origin}/dashboard?tab=clients&crm=credits&credits=purchased`,
        cancel_url: `${origin}/dashboard?tab=clients&crm=credits&credits=cancelled`,
        metadata: { purpose: EMAIL_CREDITS_PURPOSE, businessId: user.uid, pack: pack.id, credits: String(pack.credits) },
      });
    } catch (stripeError) {
      // A missing/invalid Stripe price or key on a test site: say so kindly.
      console.error("email-credits checkout error:", stripeError);
      throw new CrmError("err.checkoutUnavailable", 503);
    }
    if (!session.url) throw new CrmError("err.checkoutUnavailable", 502);
    return NextResponse.json({ url: session.url });
  } catch (error) {
    return crmErrorResponse(error, t);
  }
}
