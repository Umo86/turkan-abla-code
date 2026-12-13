import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Cancels priority placement at the end of the paid period. The business keeps
 * the placement they have already paid for; the webhook flips it off when Stripe
 * reports the subscription as ended.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);

    const { data: business, error: readError } = await getSupabaseAdmin()
      .from("businesses")
      .select("extra")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    const extra = (business?.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
    const boost = extra.searchBoost as { subscriptionId?: string } | undefined;
    if (!boost?.subscriptionId) {
      return NextResponse.json({ error: t("boost.noActiveSubscription") }, { status: 404 });
    }

    const subscription = await getStripe().subscriptions.update(boost.subscriptionId, {
      cancel_at_period_end: true,
    });

    return NextResponse.json({
      ok: true,
      cancelAt: subscription.cancel_at ? subscription.cancel_at * 1000 : null,
    });
  } catch (error: unknown) {
    console.error("search boost cancel error:", error);
    const message = publicErrorMessage(error, t("boost.cancelFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
