import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { getStripe } from "@/lib/stripeClient";

/**
 * Removes a saved card, or the whole Stripe customer on account deletion.
 *
 * Reads `profiles.stripe_customer_id` to match where create-setup-intent writes
 * (it previously read Firestore, so it could never find a customer saved by the
 * ported route).
 */
export async function POST(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerUser(req);
    const body = await req.json().catch(() => ({}));

    const admin = getSupabaseAdmin();
    const { data: profile, error } = await admin
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", user.uid)
      .maybeSingle();
    if (error) throw new Error(error.message);

    const stripeCustomerId = profile?.stripe_customer_id as string | null;
    if (!stripeCustomerId) return NextResponse.json({ success: true });

    const stripe = getStripe();

    if (body?.deleteCustomer) {
      await stripe.customers.del(stripeCustomerId);
      await admin.from("profiles").update({ stripe_customer_id: null }).eq("id", user.uid);
      return NextResponse.json({ success: true });
    }

    const paymentMethodId = typeof body?.paymentMethodId === "string" ? body.paymentMethodId : "";
    if (!paymentMethodId) {
      return NextResponse.json({ error: t("stripe.paymentMethodIdRequired") }, { status: 400 });
    }

    // Confirm the card is actually this customer's before detaching it. Without
    // this check any signed-in user could detach any card in the account by id.
    const paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);
    const owner = typeof paymentMethod.customer === "string" ? paymentMethod.customer : paymentMethod.customer?.id;
    if (owner !== stripeCustomerId) {
      return NextResponse.json({ error: t("stripe.cardNotOnAccount") }, { status: 403 });
    }

    await stripe.paymentMethods.detach(paymentMethodId);
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error("detach-payment-method error:", error);
    const message = publicErrorMessage(error, t("stripe.detachFailed"), localeFromRequest(req));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
