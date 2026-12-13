import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { grantPlacementSlot, refundSoldOutSlot } from "@/lib/placementSlotsServer";
import { grantOfferBoost } from "@/lib/offersServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Same-session fallback so the dashboard reflects a purchase immediately instead
 * of waiting on the webhook. Shares its idempotency key with the webhook (the
 * checkout session id), so whichever arrives first wins and the other is a no-op.
 *
 * Covers both offer boosts and the placement slots - the placement success
 * URL returns to /dashboard carrying a session_id for exactly this reason, and
 * without this branch a placement bought while the webhook secret was unset
 * would look like it had never been paid for.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);

    const { sessionId } = await request.json();
    if (!sessionId || typeof sessionId !== "string") {
      return NextResponse.json({ error: t("boost.missingSessionId") }, { status: 400 });
    }

    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    const purpose = session.metadata?.purpose;
    // "offer_listing" is gone: publishing an offer is part of the plan and
    // never opens a checkout, so there is no listing payment left to confirm.
    if (purpose !== "offer_boost" && purpose !== "placement_boost") {
      return NextResponse.json({ error: t("boost.notPromotionPurchase") }, { status: 400 });
    }
    if (session.metadata?.businessId !== user.uid) {
      return NextResponse.json({ error: t("boost.paymentOtherAccount") }, { status: 403 });
    }
    if (session.payment_status !== "paid") {
      return NextResponse.json({ error: t("boost.paymentNotCompleted") }, { status: 400 });
    }

    if (purpose === "placement_boost") {
      const outcome = await grantPlacementSlot({
        sessionId: session.id,
        businessId: user.uid,
        kind: session.metadata?.kind === "homepage" ? "homepage" : "category",
        category: String(session.metadata?.category || "") || undefined,
        days: Number(session.metadata?.days || 7),
        amountMinor: session.amount_total ?? 0,
        currency: session.currency ?? "gbp",
      });
      // Whichever of webhook/confirm arrives first does the refund on a lost
      // race; the sold_out marker row makes the other one see 'duplicate', so
      // the money can only go back once. The UI shows a distinct refunded
      // notice for this outcome.
      if (outcome === "sold_out") await refundSoldOutSlot(session);
      return NextResponse.json({ ok: true, outcome });
    }

    const granted = await grantOfferBoost({
      sessionId: session.id,
      offerId: String(session.metadata?.offerId),
      businessId: user.uid,
      amountMinor: session.amount_total ?? 0,
      currency: session.currency ?? "gbp",
    });

    return NextResponse.json({ ok: true, granted });
  } catch (error: unknown) {
    console.error("boost confirm error:", error);
    const message = publicErrorMessage(error, t("boost.confirmFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
