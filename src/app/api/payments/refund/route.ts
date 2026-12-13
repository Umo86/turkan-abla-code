import { NextResponse } from "next/server";
import { stripeForLedger } from "@/lib/businessStripeKeysServer";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { formatMoney } from "@/lib/i18n/format";

/**
 * Refunds a booking payment, in full or in part.
 *
 * Deliberately does NOT write refunded_minor / payment_refunds: the
 * charge.refunded webhook is the single writer for those, so a refund issued
 * from the Stripe dashboard lands in the ledger exactly like one issued here.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    // Admin is the dedicated is_admin column (requireAdmin), never the
    // profile role string. Everyone else must be a business owner.
    const isAdmin = user.profile.isAdmin === true;
    if (isAdmin) await requireAdmin(request);
    else if (user.role !== "business") throw new Error("You are not authorized to perform this action.");
    await enforceDurableRateLimit(`refund:${user.uid}`, 50, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    // One refund per client-generated request id: a retried request returns
    // the same Stripe refund, but two deliberate partial refunds of the same
    // amount (two ids) are both honoured. Keyed on amount alone, the second
    // was silently swallowed and a double-click on "full" was the only guard.
    const refundRequestId = String(body.refundRequestId || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(refundRequestId)) {
      return NextResponse.json({ error: t("refund.requestIdRequired") }, { status: 400 });
    }
    const paymentId = String(body.paymentId || "");
    const reason = String(body.reason || "").slice(0, 200);
    const requestedAmount = body.amountMinor === undefined || body.amountMinor === null ? null : Number(body.amountMinor);

    if (!paymentId) return NextResponse.json({ error: t("refund.missingPaymentId") }, { status: 400 });
    if (requestedAmount !== null && (!Number.isInteger(requestedAmount) || requestedAmount <= 0)) {
      return NextResponse.json({ error: t("refund.invalidAmount") }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const { data: payment, error: readError } = await admin
      .from("booking_payments")
      .select("id, business_id, status, currency, gross_minor, refunded_minor, stripe_payment_intent_id, stripe_direct_account")
      .eq("id", paymentId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!payment) return NextResponse.json({ error: t("refund.paymentNotFound") }, { status: 404 });

    // A business may only refund its own takings; admins may refund anything.
    if (!isAdmin && payment.business_id !== user.uid) {
      return NextResponse.json({ error: t("refund.notAuthorised") }, { status: 403 });
    }

    if (payment.status !== "succeeded" && payment.status !== "partially_refunded") {
      return NextResponse.json(
        { error: t("refund.notSettled") },
        { status: 409 }
      );
    }
    if (!payment.stripe_payment_intent_id) {
      return NextResponse.json({ error: t("refund.noCharge") }, { status: 409 });
    }

    const alreadyRefunded = Number(payment.refunded_minor || 0);
    const refundable = Number(payment.gross_minor) - alreadyRefunded;
    if (refundable <= 0) return NextResponse.json({ error: t("refund.alreadyRefunded") }, { status: 409 });
    if (requestedAmount !== null && requestedAmount > refundable) {
      return NextResponse.json({ error: t("refund.maxAmount", { amount: formatMoney(refundable, payment.currency) }) }, { status: 400 });
    }

    // r58: an own-keys charge is refunded with that business's own key.
    const where = await stripeForLedger(payment.stripe_direct_account, String(payment.business_id || ""));
    const refund = await where.stripe.refunds.create(
      {
        payment_intent: payment.stripe_payment_intent_id,
        ...(requestedAmount !== null ? { amount: requestedAmount } : {}),
        // Refunded where the charge was made (src/lib/connectRouting.ts): on the
        // business's own Stripe account, or back out of a legacy transfer -
        // where any pre-5-Dec-2026 commission is handed back too.
        ...where.refundParams,
        ...(reason ? { metadata: { reason } } : {}),
      },
      { idempotencyKey: `refund-${paymentId}-${refundRequestId.toLowerCase()}`, ...where.requestOptions }
    );

    // An admin refund moves real money on a business's behalf: audit it.
    if (isAdmin) {
      await writeAdminAudit({
        adminUid: user.uid,
        adminEmail: user.email,
        action: "payments.refund",
        targetPath: `booking_payments/${paymentId}`,
        diff: {
          refundId: refund.id,
          amountMinor: refund.amount,
          currency: payment.currency,
          businessId: payment.business_id,
          full: requestedAmount === null,
          reason,
        },
      });
    }

    return NextResponse.json({
      refundId: refund.id,
      status: refund.status,
      amountMinor: refund.amount,
      // The ledger is updated by the charge.refunded webhook, usually within
      // seconds; clients should re-read rather than assume these figures.
      pendingLedgerUpdate: true,
    });
  } catch (error: unknown) {
    console.error("refund error:", error);
    const message = publicErrorMessage(error, t("refund.failed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
