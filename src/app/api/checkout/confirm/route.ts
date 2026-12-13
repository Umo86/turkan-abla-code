import { NextResponse } from "next/server";
import { enforceDurableRateLimit, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { assertDirectOrderSession, settlePaidOrder } from "@/lib/commerceServer";
import { isOwnKeysLedger } from "@/lib/connectRouting";
import { OwnKeysUnavailableError, stripeForLedger } from "@/lib/businessStripeKeysServer";
import { OfferVoucherRefundedError, issueOfferVoucher } from "@/lib/offerVoucherServer";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Verifies a completed Stripe Checkout Session belongs to the caller, then
// issues the voucher via the purchase_offer_voucher RPC - one atomic insert +
// sold increment, idempotent on the session id, service-role only. This
// replaces the old Firestore transaction (and an older comment here claiming
// the voucher was written client-side, which stopped being true the moment
// vouchers moved to Postgres).
export async function POST(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(req, ["customer"]);
    await enforceDurableRateLimit(`checkout-confirm:${user.uid}`, 60, 15 * 60 * 1000);

    const { sessionId, stripeAccount: rawAccount, businessId: rawBusiness } = await req.json();
    if (!sessionId || typeof sessionId !== "string") {
      return NextResponse.json({ error: t("boost.missingSessionId") }, { status: 400 });
    }
    // A session made on the business's OWN Stripe account (direct charge) is
    // read from there; the success URL carries which one. Never trusted on its
    // own: fulfilment below checks that account really is the business's.
    // r58: "own:acct_..." = made with the business's OWN keys; then the URL
    // also names the business, whose key alone can read it.
    const stripeAccount =
      typeof rawAccount === "string" && (/^acct_[A-Za-z0-9]{6,64}$/.test(rawAccount) || isOwnKeysLedger(rawAccount)) ? rawAccount : null;
    const businessId = typeof rawBusiness === "string" && /^[0-9a-f-]{36}$/i.test(rawBusiness) ? rawBusiness : null;
    if (isOwnKeysLedger(stripeAccount) && !businessId) {
      return NextResponse.json({ error: t("boost.missingSessionId") }, { status: 400 });
    }

    let where: Awaited<ReturnType<typeof stripeForLedger>>;
    try {
      where = await stripeForLedger(stripeAccount, businessId);
    } catch (locationError) {
      // Round 5 (G4): own keys removed or replaced (or the wrong business in
      // the URL) - not a server fault: tell the customer what to do.
      if (locationError instanceof OwnKeysUnavailableError) {
        return NextResponse.json({ error: t("checkout.confirmUnavailable"), code: "own_keys_unavailable" }, { status: 409 });
      }
      throw locationError;
    }
    const session = await where.stripe.checkout.sessions.retrieve(sessionId, {}, where.requestOptions);
    // Read with that business's key: it must be that business's session.
    if (isOwnKeysLedger(stripeAccount) && String(session.metadata?.businessId || "") !== businessId) {
      return NextResponse.json({ error: t("checkout.sessionNotYours") }, { status: 403 });
    }

    if (session.metadata?.customerId !== user.uid) {
      return NextResponse.json({ error: t("checkout.sessionNotYours") }, { status: 403 });
    }
    if (session.payment_status !== "paid") {
      return NextResponse.json({ error: t("checkout.paymentIncomplete") }, { status: 400 });
    }

    if (session.metadata?.orderId) {
      if (stripeAccount) await assertDirectOrderSession(session.metadata.orderId, session, stripeAccount);
      const settled = await settlePaidOrder(
        session.metadata.orderId,
        typeof session.payment_intent === "string" ? session.payment_intent : null,
      );
      if (settled.refunded) {
        return NextResponse.json({ error: t("checkout.orderReleasedRefunded"), refunded: true }, { status: 409 });
      }
      return NextResponse.json({ order: settled.order, isNew: true });
    }

    try {
      const { voucher, isNew } = await issueOfferVoucher(session, stripeAccount);
      return NextResponse.json({ voucher, isNew });
    } catch (issueError) {
      if (issueError instanceof OfferVoucherRefundedError) {
        return NextResponse.json({ error: t("checkout.dealSoldOutRefunded"), refunded: true }, { status: 409 });
      }
      throw issueError;
    }
  } catch (error: unknown) {
    console.error("checkout confirm error:", error);
    const message = publicErrorMessage(error, t("checkout.confirmFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
