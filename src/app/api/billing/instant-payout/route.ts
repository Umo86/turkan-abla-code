import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import {
  INSTANT_PAYOUT_MIN_AMOUNT_MINOR,
  formatGbp,
  instantPayoutFeeMinor,
} from "@/lib/billingCatalogue";
import { getVendorConnectAccount } from "@/lib/paymentsServer";
import { billOneOffFee } from "@/lib/subscriptionsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Same-day payout of a vendor's available Stripe balance, for a fee -
 * LEGACY EXPRESS ACCOUNTS ONLY. A business on its own (owner-controlled)
 * Stripe account manages payouts, including instant ones, in its own Stripe
 * Dashboard, between it and Stripe; this route refuses it.
 *
 * The fee cannot be netted off the payout: the money sits in the CONNECTED
 * account's balance and Stripe has no connected -> platform transfer. It is
 * billed as an invoice item on the vendor's own Stripe customer instead, so it
 * lands on their next invoice.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`instant-payout:${user.uid}`, 10, 60 * 60 * 1000);

    const vendor = await getVendorConnectAccount(user.uid);
    if (!vendor?.accountId) {
      return NextResponse.json({ error: t("billing.connectPayoutAccount") }, { status: 409 });
    }
    if (!vendor.chargesEnabled) {
      return NextResponse.json({ error: t("billing.payoutAccountNotReady") }, { status: 409 });
    }
    if (vendor.kind === "standard") {
      return NextResponse.json({ error: t("billing.payoutsInOwnStripe") }, { status: 409 });
    }

    const stripe = getStripe();
    const admin = getSupabaseAdmin();

    // Only the instant-eligible portion can go out same-day; the rest follows
    // the normal schedule.
    // The connected account's balance, not the platform's - so stripeAccount
    // goes in the request OPTIONS, not the params.
    const balance = await stripe.balance.retrieve({}, { stripeAccount: vendor.accountId });
    const instantGbp = (balance.instant_available ?? []).find((entry) => entry.currency === "gbp");
    const available = instantGbp?.amount ?? 0;

    if (available < INSTANT_PAYOUT_MIN_AMOUNT_MINOR) {
      return NextResponse.json(
        {
          error: t("billing.instantPayoutMinimum", {
            minimum: formatGbp(INSTANT_PAYOUT_MIN_AMOUNT_MINOR),
            available: formatGbp(Math.max(0, available)),
          }),
          availableMinor: Math.max(0, available),
        },
        { status: 409 }
      );
    }

    const feeMinor = instantPayoutFeeMinor(available);

    const { data: requestRow, error: insertError } = await admin
      .from("payout_requests")
      .insert({ business_id: user.uid, amount_minor: available, fee_minor: feeMinor, status: "pending" })
      .select("id")
      .single();
    if (insertError) throw new Error(insertError.message);

    let payoutId: string;
    try {
      const payout = await stripe.payouts.create(
        {
          amount: available,
          currency: "gbp",
          method: "instant",
          metadata: { businessId: user.uid, payoutRequestId: requestRow.id },
        },
        { stripeAccount: vendor.accountId, idempotencyKey: `instant-payout-${requestRow.id}` }
      );
      payoutId = payout.id;
    } catch (payoutError) {
      await admin
        .from("payout_requests")
        .update({
          status: "failed",
          failure_message: payoutError instanceof Error ? payoutError.message : "Payout failed.",
        })
        .eq("id", requestRow.id);
      throw payoutError;
    }

    // Bill the fee only once the payout actually left, so a failed payout is
    // never charged for.
    let invoiceItemId: string | null = null;
    try {
      invoiceItemId = await billOneOffFee({
        businessId: user.uid,
        email: user.email,
        amountMinor: feeMinor,
        description: `Same-day payout fee — ${formatGbp(available)} paid out instantly`,
        idempotencyKey: `instant-payout-fee-${requestRow.id}`,
      });
    } catch (feeError) {
      // The vendor has their money; an unbilled fee is a reconciliation problem,
      // not a reason to fail their request.
      console.error("Instant payout fee billing failed:", requestRow.id, feeError);
    }

    await admin
      .from("payout_requests")
      .update({ stripe_payout_id: payoutId, stripe_invoice_item_id: invoiceItemId, status: "paid" })
      .eq("id", requestRow.id);

    return NextResponse.json({
      success: true,
      payoutId,
      amountMinor: available,
      feeMinor,
      netMinor: available - feeMinor,
    });
  } catch (error: unknown) {
    console.error("instant payout error:", error);
    const message = publicErrorMessage(error, t("billing.instantPayoutFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
