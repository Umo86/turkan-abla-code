import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceRateLimit, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { LISTED_PAYMENT_STATUSES, firstNameOf, paymentSplit } from "@/lib/payouts";
import { localeFromRequest } from "@/utils/locale";
import { manualRefundDueMinor } from "@/lib/manualRefund";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

const LIMIT = 20;

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * The caller's last 20 online payments, for the Payouts tab.
 *
 * Scoped to the CALLER's own business: business_id is the verified uid, and no
 * query parameter or body is read, so one business can never list another's
 * takings. Owner only - staff (role "staff") are refused. Banned accounts are
 * refused by requireServerUser.
 *
 * Only what the owner needs is returned: the split in minor units, the
 * currency, the status, the date, the service and the customer's FIRST name.
 * No Stripe ids, no emails, no error messages.
 */
export async function GET(req: Request) {
  const t = makeT(apiMessages, localeFromRequest(req));
  try {
    const user = await requireServerUser(req);
    if (user.role !== "business") {
      return NextResponse.json({ error: t("stripe.ownerOnly") }, { status: 403 });
    }
    enforceRateLimit(`payouts-list:${user.uid}`, 60, 10 * 60 * 1000);

    const admin = getSupabaseAdmin();
    const { data: rows, error } = await admin
      .from("booking_payments")
      .select("id, booking_id, business_id, currency, gross_minor, commission_minor, refunded_minor, refunded_commission_minor, status, kind, channel, created_at, metadata")
      .eq("business_id", user.uid)
      .in("status", [...LISTED_PAYMENT_STATUSES])
      .order("created_at", { ascending: false })
      .limit(LIMIT);
    if (error) throw new Error(error.message);

    const payments = ((rows ?? []) as Record<string, unknown>[]).filter((row) => String(row.business_id) === user.uid);
    const bookingIds = [...new Set(payments.map((row) => row.booking_id).filter((id): id is string => typeof id === "string" && id.length > 0))];

    const bookingsById = new Map<string, Record<string, unknown>>();
    if (bookingIds.length > 0) {
      const { data: bookings, error: bookingsError } = await admin
        .from("bookings")
        .select("id, business_id, service_name, customer_name, date_str, time_str")
        .eq("business_id", user.uid)
        .in("id", bookingIds);
      if (bookingsError) throw new Error(bookingsError.message);
      for (const booking of (bookings ?? []) as Record<string, unknown>[]) {
        if (String(booking.business_id) === user.uid) bookingsById.set(String(booking.id), booking);
      }
    }

    return NextResponse.json({
      payments: payments.map((row) => {
        const split = paymentSplit(row);
        const booking = typeof row.booking_id === "string" ? bookingsById.get(row.booking_id) : undefined;
        return {
          id: String(row.id),
          bookingId: booking ? String(booking.id) : null,
          createdAt: isoOrNull(row.created_at),
          currency: String(row.currency || "gbp"),
          kind: String(row.kind || "full"),
          serviceName: booking ? String(booking.service_name || "") : "",
          customerFirstName: booking ? firstNameOf(booking.customer_name) : "",
          ...split,
          // Round 5 (G4): a refund the business must make itself (own keys gone).
          manualRefundDueMinor: manualRefundDueMinor(row.metadata, row.refunded_minor),
        };
      }),
    });
  } catch (error: unknown) {
    console.error("payouts payments list error:", error);
    const message = publicErrorMessage(error, t("stripe.paymentsListFailed"), localeFromRequest(req));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
