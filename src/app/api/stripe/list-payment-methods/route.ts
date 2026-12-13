import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { getStripe } from "@/lib/stripeClient";

/**
 * Lists the cards saved for deposits and no-show fees.
 *
 * Reads `profiles.stripe_customer_id`, which is where
 * /api/stripe/create-setup-intent stores the customer. It previously read
 * Firestore `users/{uid}.stripeCustomerId`, so a card saved through the ported
 * setup-intent route was never listed back.
 */
export async function GET(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerUser(req);

    const { data: profile, error } = await getSupabaseAdmin()
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", user.uid)
      .maybeSingle();
    if (error) throw new Error(error.message);

    const stripeCustomerId = profile?.stripe_customer_id as string | null;
    if (!stripeCustomerId) return NextResponse.json({ cards: [] });

    const methods = await getStripe().paymentMethods.list({ customer: stripeCustomerId, type: "card" });

    const cards = methods.data.map((pm) => ({
      id: pm.id,
      brand: pm.card?.brand,
      last4: pm.card?.last4,
      expMonth: pm.card?.exp_month,
      expYear: pm.card?.exp_year,
    }));

    return NextResponse.json({ cards });
  } catch (error: unknown) {
    console.error("list-payment-methods error:", error);
    const message = publicErrorMessage(error, t("stripe.listFailed"), localeFromRequest(req));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
