import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid, rowToGiftCard } from "@/lib/commerceRows";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { formatMoney } from "@/lib/i18n/format";
import { canUseStore } from "@/lib/plans";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { GIFT_CARD_MAX_MINOR, GIFT_CARD_MIN_MINOR, isValidIssueAmountMinor, suspendNeedsConfirmation } from "@/lib/giftCards";
import { GiftCardIssueError, issueBusinessGiftCard } from "@/lib/giftCardsServer";
import { hasRefundHold } from "@/lib/giftCardRefund";
import { businessCurrency } from "@/lib/entitlements";

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(request, ["customer", "business"]);
    const column = user.role === "business" ? "business_id" : "owner_id";
    const { data, error } = await getSupabaseAdmin().from("gift_cards").select("*").eq(column, user.uid);
    if (error) throw new Error(error.message);
    const business = user.role === "business";
    const giftCards = (data ?? []).map((row) => {
      const card = rowToGiftCard(row as Record<string, unknown>);
      return {
        id: card.id, businessId: card.businessId, currency: card.currency, maskedCode: card.maskedCode,
        initialBalanceMinor: card.initialBalanceMinor, balanceMinor: card.balanceMinor, status: card.status,
        recipientName: card.recipientName || "", expiresAt: card.expiresAt, createdAt: card.createdAt,
        // The business's own ledger: who it went to, whether it was paid for,
        // and every balance movement (never the code itself).
        ...(business ? { recipientEmail: card.recipientEmail || "", orderId: card.orderId, history: card.history } : {}),
      };
    });
    return NextResponse.json({ giftCards });
  }
  catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("giftCards.loadFailed"), locale) }, { status: serverErrorStatus(error) }); }
}

/**
 * The business issues a real gift card (H1): a random code, stored only as a
 * hash and a masked form, a whole number of pence within the limits, and -
 * when a client is chosen - emailed to that client. The plain code is in
 * this response once, so the owner can also hand it over in person.
 */
export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`gift-card-issue:${user.uid}`, 30, 60 * 60 * 1000);
    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    if (!canUseStore(await resolveBusinessPlan(user.uid))) {
      return NextResponse.json({ error: t("products.paidPlanRequired"), planLimitReached: true }, { status: 403 });
    }
    const amountMinor = body.amountMinor;
    if (!isValidIssueAmountMinor(amountMinor)) {
      const currency = await businessCurrency(user.uid);
      return NextResponse.json({
        error: t("giftCards.amountInvalid", {
          min: formatMoney(GIFT_CARD_MIN_MINOR, currency),
          max: formatMoney(GIFT_CARD_MAX_MINOR, currency),
        }),
      }, { status: 400 });
    }
    const clientId = typeof body.clientId === "string" && body.clientId ? body.clientId : null;
    const issued = await issueBusinessGiftCard({ businessId: user.uid, amountMinor, clientId, issuedBy: user.uid });
    const card = issued.card;
    return NextResponse.json({
      giftCard: {
        id: card.id, currency: card.currency, maskedCode: card.maskedCode, initialBalanceMinor: card.initialBalanceMinor,
        balanceMinor: card.balanceMinor, status: card.status, recipientName: card.recipientName, recipientEmail: card.recipientEmail,
        expiresAt: card.expiresAt, orderId: null, history: card.history,
      },
      code: issued.code,
      emailed: issued.emailed,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof GiftCardIssueError) {
      return NextResponse.json({ error: t("giftCards.clientNotFound") }, { status: 404 });
    }
    return NextResponse.json({ error: publicErrorMessage(error, t("giftCards.issueFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request); const user = await requireServerRole(request, ["business"]); const raw = await request.json().catch(() => null); const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>; const id = String(body.id || ""); const status = body.status === "active" ? "active" : "suspended";
    if (!isUuid(id)) return NextResponse.json({ error: t("giftCards.notFound") }, { status: 404 });
    const admin = getSupabaseAdmin();
    const { data: existing } = await admin.from("gift_cards").select("*").eq("id", id).eq("business_id", user.uid).maybeSingle();
    if (!existing) return NextResponse.json({ error: t("giftCards.notFound") }, { status: 404 });
    const card = rowToGiftCard(existing as Record<string, unknown>);
    // Suspending a card a customer PAID for, with money still on it, takes
    // that money away: only once the owner confirms it was refunded or
    // settled (L8). Recorded in the card's history either way.
    if (status === "suspended" && suspendNeedsConfirmation(card) && body.confirmPaidBalance !== true) {
      return NextResponse.json({
        error: t("giftCards.paidBalanceConfirm", { amount: formatMoney(card.balanceMinor, card.currency) }),
        needsConfirmation: true,
      }, { status: 409 });
    }
    // Reactivating cannot bring back a card that is used up or expired.
    if (status === "active" && (card.balanceMinor <= 0 || (card.expiresAt !== null && card.expiresAt <= Date.now()))) {
      return NextResponse.json({ error: t("giftCards.cannotReactivate") }, { status: 409 });
    }
    if (!["active", "suspended"].includes(String(body.status)) || card.reservedMinor > 0 || hasRefundHold(card.history)) {
      return NextResponse.json({ error: t("giftCards.locked") }, { status: 409 });
    }
    if (status === "active" && card.orderId) {
      const { data: source } = await admin.from("orders").select("order_status").eq("id", card.orderId).eq("business_id", user.uid).maybeSingle();
      if (!source || source.order_status === "cancelled") return NextResponse.json({ error: t("giftCards.locked") }, { status: 409 });
    }
    const history = [...card.history, { type: status === "active" ? "reactivated" : "suspended", balanceMinor: card.balanceMinor, byUserId: user.uid, at: Date.now(), ...(body.confirmPaidBalance === true ? { paidBalanceSettled: true } : {}) }];
    const { data: changed, error } = await admin.from("gift_cards").update({ status, history }).eq("id", id).eq("business_id", user.uid)
      .eq("status", card.status).eq("balance_minor", card.balanceMinor).eq("reserved_minor", 0).select("id");
    if (!error && !changed?.length) return NextResponse.json({ error: t("giftCards.locked") }, { status: 409 });
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, status });
  }
  catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("giftCards.updateFailed"), locale) }, { status: serverErrorStatus(error) }); }
}
