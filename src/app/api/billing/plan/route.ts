import { NextResponse } from "next/server";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { LegacyMembershipError, startPlanCheckout } from "@/lib/subscriptionsServer";
import { parsePaidPlan, parsePlanInterval } from "@/lib/planBilling";
import { paymentSetupError, publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Self-serve Silver/Gold plan purchase and change (POST { planId, interval }).
 *
 * The same plans in every country, always billed in GBP.
 * A business with no plan subscription gets a Stripe Checkout URL (the first
 * paid plan starts with a two-month free trial); one with a live plan
 * subscription is switched in place with proration. Cancelling and card
 * changes go through /api/billing/portal.
 */
export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`plan-checkout:${user.uid}`, 20, 60 * 60 * 1000);

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const planId = parsePaidPlan(body.planId);
    const interval = parsePlanInterval(body.interval);
    if (!planId || !interval) {
      return NextResponse.json({ error: t("billing.planInvalid") }, { status: 400 });
    }
    const origin = request.headers.get("origin") || new URL(request.url).origin;
    const result = await startPlanCheckout(user.uid, planId, interval, { email: user.email, origin });
    if (result.status === "checkout_required") return NextResponse.json({ url: result.url });
    if (result.status === "admin_assigned") {
      return NextResponse.json({ error: t("billing.planAdminAssigned") }, { status: 409 });
    }
    return NextResponse.json({ success: true, status: result.status });
  } catch (error: unknown) {
    if (error instanceof LegacyMembershipError) {
      return NextResponse.json({ error: t(error.messageKey), legacyMembership: true }, { status: error.status });
    }
    console.error("plan checkout error:", error);
    if (serverErrorStatus(error) !== 500) {
      return NextResponse.json({ error: publicErrorMessage(error, t("billing.planCheckoutFailed"), locale) }, { status: serverErrorStatus(error) });
    }
    const failure = paymentSetupError(error, { fallback: t("billing.planCheckoutFailed"), unavailable: t("billing.paymentsUnavailable") }, locale);
    return NextResponse.json({ error: failure.message, paymentsUnavailable: failure.unavailable }, { status: failure.status });
  }
}
