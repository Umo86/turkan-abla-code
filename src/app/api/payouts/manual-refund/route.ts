import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { manualRefundDueMinor, withManualRefundResolved } from "@/lib/manualRefund";
import { writeAdminAudit } from "@/lib/adminApi";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Round 5 (G4): the owner says they refunded a "Refund owed" payment in their
 * own Stripe Dashboard ("Mark as refunded" in the Payments tab), so the note
 * goes away.
 *
 * Body: { paymentId, action: "mark_refunded" }. Owner only (the "business"
 * role; staff and customers refused), the payment must belong to the
 * CALLER's business, and it must have a refund owed. Nothing is sent to
 * Stripe; the record is kept (resolvedAt / resolvedBy) and the action is
 * audited.
 */
export async function POST(req: Request) {
  const locale = localeFromRequest(req);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(req);
    const user = await requireServerRole(req, ["business"]);
    await enforceDurableRateLimit(`payouts-mark-refunded:${user.uid}`, 30, 60 * 60 * 1000);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const paymentId = typeof body.paymentId === "string" ? body.paymentId : "";
    if (body.action !== "mark_refunded" || !/^[0-9a-f-]{36}$/i.test(paymentId)) {
      return NextResponse.json({ error: t("payouts.markRefundedInvalid") }, { status: 400 });
    }
    const admin = getSupabaseAdmin();
    const { data: row, error } = await admin
      .from("booking_payments")
      .select("id, business_id, currency, refunded_minor, metadata")
      .eq("id", paymentId)
      .eq("business_id", user.uid)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row || String(row.business_id) !== user.uid) {
      return NextResponse.json({ error: t("payouts.markRefundedInvalid") }, { status: 404 });
    }
    const owed = manualRefundDueMinor(row.metadata, row.refunded_minor);
    const metadata = withManualRefundResolved(row.metadata, user.uid, row.refunded_minor);
    // Nothing owed (already marked, or refunded since): nothing to do.
    if (!metadata) return NextResponse.json({ success: true, manualRefundDueMinor: 0 });
    const { error: updateError } = await admin.from("booking_payments").update({ metadata }).eq("id", paymentId).eq("business_id", user.uid);
    if (updateError) throw new Error(updateError.message);
    await writeAdminAudit({
      adminUid: user.uid,
      adminEmail: user.email,
      action: "business.manual_refund.marked_refunded",
      targetPath: `booking_payments/${paymentId}`,
      diff: { amountMinor: owed, currency: String(row.currency || "gbp") },
    });
    return NextResponse.json({ success: true, manualRefundDueMinor: 0 });
  } catch (error: unknown) {
    console.error("payouts mark refunded error:", error instanceof Error ? error.name : typeof error);
    const message = publicErrorMessage(error, t("payouts.markRefundedFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
