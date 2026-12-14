import { NextResponse } from "next/server";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { formatMoney } from "@/lib/i18n/format";
import { isValidRedeemAmountMinor, normalizeGiftCardCode } from "@/lib/giftCards";
import { checkGiftCard, redeemGiftCardInPerson, type RedeemResult } from "@/lib/giftCardsServer";
import { isUuid } from "@/lib/commerceRows";
import { resolveBusinessActor } from "@/lib/businessActorServer";

/**
 * In-person gift-card use at the till (H2), by the owner or a staff member
 * with an active seat. action "check" shows the balance; "redeem" takes an
 * amount off in ONE conditional UPDATE (giftCardsServer.ts).
 *
 * Codes carry 64 random bits, and every attempt - right or wrong - counts
 * against a per-person AND a per-business limit, so guessing is pointless.
 */
export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business", "staff"]);
    const actor = await resolveBusinessActor(user);
    if (!actor) return NextResponse.json({ error: t("giftCards.redeem.notAllowed") }, { status: 403 });
    await enforceDurableRateLimit(`gift-card-redeem:${actor.actorId}`, 30, 15 * 60 * 1000);
    await enforceDurableRateLimit(`gift-card-redeem-business:${actor.businessId}`, 120, 15 * 60 * 1000);

    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    const code = normalizeGiftCardCode(body.code);
    if (code.length < 8) return NextResponse.json({ error: t("giftCards.redeem.notFound") }, { status: 404 });

    let result: RedeemResult;
    if (body.action === "redeem") {
      if (!isValidRedeemAmountMinor(body.amountMinor)) {
        return NextResponse.json({ error: t("giftCards.redeem.amountInvalid") }, { status: 400 });
      }
      if (typeof body.requestId !== "string" || !isUuid(body.requestId)) {
        return NextResponse.json({ error: t("giftCards.redeem.refresh") }, { status: 400 });
      }
      result = await redeemGiftCardInPerson({ businessId: actor.businessId, code, amountMinor: body.amountMinor, actorId: actor.actorId, requestId: body.requestId });
    } else {
      result = await checkGiftCard(actor.businessId, code);
    }

    if (result.ok) {
      const card = result.card;
      return NextResponse.json({
        ok: true,
        spentMinor: result.spentMinor,
        giftCard: { id: card.id, maskedCode: card.maskedCode, currency: card.currency, balanceMinor: card.balanceMinor, reservedMinor: card.reservedMinor, status: card.status, expiresAt: card.expiresAt },
      });
    }
    const status = result.reason === "not_found" ? 404 : 409;
    const message =
      result.reason === "insufficient"
        ? t("giftCards.redeem.insufficient", { balance: formatMoney(result.balanceMinor ?? 0, result.currency) })
        : t(result.reason === "expired" ? "giftCards.redeem.expired" : result.reason === "inactive" ? "giftCards.redeem.inactive" : "giftCards.redeem.notFound");
    return NextResponse.json({ error: message, reason: result.reason }, { status });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("giftCards.redeem.failed"), locale) }, { status: serverErrorStatus(error) });
  }
}
