import { randomBytes } from "crypto";
import React from "react";
import type Stripe from "stripe";
import { VoucherPurchaseEmail } from "@/emails/VoucherPurchaseEmail";
import type { Locale } from "@/lib/i18n/config";
import { DEFAULT_LOCALE, isLocale } from "@/lib/i18n/config";
import { makeT } from "@/lib/i18n/t";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { ledgerBelongsToBusiness, stripeForLedger } from "@/lib/businessStripeKeysServer";

/** Tags offer-deal checkout sessions so the webhook can issue the voucher. */
export const OFFER_VOUCHER_PURPOSE = "offer_voucher";

/** How long a purchased voucher stays redeemable. Deliberately NOT the offer's
 * own expiry: listings now run in paid 7-day windows, and inheriting that
 * window would hand a customer who bought on day 6 a voucher that died the
 * next morning. */
const VOUCHER_VALID_DAYS = 90;

/** Thrown when the deal sold out (or vanished) while the customer was paying.
 * The payment has already been refunded by the time this is thrown. */
export class OfferVoucherRefundedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "OfferVoucherRefundedError";
  }
}

function generateVoucherCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars (0/O, 1/I)
  const bytes = randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return `TA-${code.slice(0, 4)}-${code.slice(4)}`;
}

export type IssuedVoucher = {
  id: string;
  offerId: unknown;
  offerTitle: unknown;
  businessId: unknown;
  businessName: unknown;
  customerId: unknown;
  customerName: unknown;
  customerEmail: unknown;
  code: unknown;
  amountPaid: number;
  currency: string;
  originalPrice: number;
  status: unknown;
  stripeSessionId: unknown;
  purchasedAt: number;
  expiresAt: unknown;
  sessionsTotal?: unknown;
  sessionsRemaining?: unknown;
};

/**
 * Issues the voucher for a paid offer checkout session.
 *
 * Shared by the Stripe webhook (the reliable path - it runs even if the
 * customer closes the tab after paying) and /api/checkout/confirm (the fast
 * path the success page calls). purchase_offer_voucher is idempotent on the
 * session id, so whichever arrives second just reads the existing voucher, and
 * only the call that actually created it sends the email.
 *
 * If the deal sold out between checkout and payment (the checkout route only
 * soft-checks stock), the payment is refunded instead of keeping the money.
 */
export async function issueOfferVoucher(
  session: Stripe.Checkout.Session,
  /**
   * The business's own Stripe account the session lives on (a direct
   * charge), or null/undefined for a session on the platform account.
   */
  stripeAccount?: string | null,
): Promise<{ voucher: IssuedVoucher; isNew: boolean }> {
  const admin = getSupabaseAdmin();
  const metadata = session.metadata || {};
  const offerId = String(metadata.offerId || "");
  const customerId = String(metadata.customerId || "");
  if (!offerId || !customerId) throw new Error("Offer checkout session is missing its offer or customer.");
  if (stripeAccount) await assertDirectOfferSession(session, offerId, stripeAccount);

  const { data: existing } = await admin.from("vouchers").select("id").eq("stripe_session_id", session.id).maybeSingle();
  const isNew = !existing;

  const { data: voucherRow, error: rpcError } = await admin.rpc("purchase_offer_voucher", {
    p_session_id: session.id,
    p_offer: offerId,
    p_customer: customerId,
    p_customer_name: metadata.customerName || "",
    p_customer_email: metadata.customerEmail || session.customer_details?.email || "",
    p_amount: (session.amount_total || 0) / 100,
    p_code: generateVoucherCode(),
    p_expires_at: new Date(Date.now() + VOUCHER_VALID_DAYS * 24 * 60 * 60 * 1000).toISOString(),
  });

  if (rpcError) {
    // The webhook and the success page usually arrive together, and the RPC
    // checks for an existing voucher before it locks the offer. So the slower
    // call can fail on the unique session index - or, on the last unit, see
    // "sold out" - even though the faster call DID issue this session's
    // voucher. Re-read before treating the error as real: refunding here would
    // hand back the money on a live voucher.
    const { data: raced } = await admin.from("vouchers").select("*").eq("stripe_session_id", session.id).maybeSingle();
    if (raced) return { voucher: toIssuedVoucher(raced as Record<string, unknown>, session.currency), isNew: false };
    if (/sold out|no longer exists/i.test(rpcError.message)) {
      await refundOfferSession(session, stripeAccount);
      throw new OfferVoucherRefundedError(rpcError.message);
    }
    throw new Error(rpcError.message);
  }

  const voucher = toIssuedVoucher(voucherRow as Record<string, unknown>, session.currency);

  if (isNew && typeof voucher.customerEmail === "string" && voucher.customerEmail && !isLocalContactVerificationBypassEnabled()) {
    await sendVoucherEmail(voucher, String(metadata.locale || ""));
  }

  return { voucher, isNew };
}

/** camelCase view of a voucher row for the success page, matching the shape
 * the old Firestore doc had. */
function toIssuedVoucher(row: Record<string, unknown>, currency?: string | null): IssuedVoucher {
  return {
    // The charge currency (GBP or EUR), so analytics report the real value.
    currency: String(currency || "gbp").toUpperCase(),
    id: String(row.id ?? ""),
    offerId: row.offer_id,
    offerTitle: row.offer_title,
    businessId: row.business_id,
    businessName: row.business_name,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    code: row.code,
    amountPaid: Number(row.amount_paid ?? 0),
    originalPrice: Number(row.original_price ?? 0),
    status: row.status,
    stripeSessionId: row.stripe_session_id,
    purchasedAt: Number(row.purchased_at ?? 0),
    expiresAt: row.expires_at,
    ...(row.sessions_total ? { sessionsTotal: row.sessions_total, sessionsRemaining: row.sessions_remaining } : {}),
  };
}

async function sendVoucherEmail(voucher: IssuedVoucher, sessionLocale: string): Promise<void> {
  if (typeof voucher.customerEmail !== "string") return;
  {
    // The checkout route stamps the buyer's language on the session, so the
    // webhook can send the email in it too.
    const locale: Locale = isLocale(sessionLocale) ? (sessionLocale as Locale) : DEFAULT_LOCALE;
    const tEmail = makeT(emailMessages, locale);
    try {
      await getResend().emails.send({
        from: `Turkan Abla <${getEmailFrom()}>`,
        to: [voucher.customerEmail],
        subject: tEmail("subject.voucher", { title: String(voucher.offerTitle) }),
        react: React.createElement(VoucherPurchaseEmail, {
          seller: await (await import("./shopReceipt")).sellerIdentity(String(voucher.businessId), String(voucher.businessName || "Turkan Abla")),
          locale,
          customerName: String(voucher.customerName || ""),
          offerTitle: String(voucher.offerTitle || ""),
          businessName: String(voucher.businessName || ""),
          code: String(voucher.code || ""),
          amountPaid: Number(voucher.amountPaid || 0),
        }),
      });
    } catch (emailError) {
      // The voucher exists and shows on the success page and in My Vouchers;
      // a failed email must not make Stripe retry (and re-run) the webhook.
      // Logged with the code so support can resend it by hand.
      console.error(
        "[voucher] email failed - resend manually:",
        { voucherId: voucher.id, email: voucher.customerEmail, code: voucher.code },
        emailError,
      );
    }
  }
}

/**
 * A session on a business's OWN Stripe account was not necessarily created by
 * us - the business has full access to its account and could create one with
 * any metadata. So before a voucher is issued from it: the offer must belong
 * to the business that owns that account, and the amount paid must be the
 * offer's price. (Sessions on the platform account can only come from us.)
 */
async function assertDirectOfferSession(session: Stripe.Checkout.Session, offerId: string, stripeAccount: string): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data: offer, error } = await admin
    .from("special_offers")
    .select("business_id, discounted_price")
    .eq("id", offerId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!offer) throw new Error("Offer checkout session names an unknown offer.");
  // r58: a Connect account id or "own:acct_..." (own keys) - THIS business's.
  const belongs = await ledgerBelongsToBusiness(String(offer.business_id), stripeAccount);
  const expectedMinor = Math.round(Number(offer.discounted_price) * 100);
  if (
    !belongs ||
    String(session.metadata?.businessId || "") !== String(offer.business_id) ||
    (session.amount_total ?? 0) < expectedMinor
  ) {
    throw new Error(`Offer checkout session ${session.id} does not match the offer's business account or price.`);
  }
}

async function refundOfferSession(session: Stripe.Checkout.Session, stripeAccount?: string | null): Promise<void> {
  const paymentIntent =
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntent) {
    // Nothing was refunded, so the buyer must not be told it was: a plain
    // error keeps the webhook retrying and the confirm page honest.
    throw new Error(`Offer sold out but session ${session.id} has no payment_intent to refund.`);
  }
  // The webhook and the confirm route can both reach this; the shared
  // idempotency key makes the second call a no-op instead of a second refund.
  // Refunded where it was paid: the business's own account (direct charge) or
  // back out of the transfer (legacy destination charge). No fee to refund.
  const where = await stripeForLedger(stripeAccount ?? null, String(session.metadata?.businessId || ""));
  await where.stripe.refunds.create(
    { payment_intent: paymentIntent, ...where.refundParams },
    { idempotencyKey: `voucher-soldout-${session.id}`, ...where.requestOptions },
  );
  console.warn("[voucher] offer sold out, refunded:", session.id);
}
