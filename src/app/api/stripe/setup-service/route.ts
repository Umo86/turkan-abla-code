import { NextResponse } from "next/server";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { requestRefusalCode } from "@/lib/businessStripeKeys";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { takesOnlinePayments } from "@/lib/markets";
import { hasOwnKeysRow, ownKeysSchemaReady } from "@/lib/businessStripeKeysServer";
import { SetupServiceUnavailableError, openSetupRequest, startSetupCheckout } from "@/lib/stripeSetupServiceServer";

/**
 * r58: buy the "We set up Stripe for you" service (£9 one-off) - a PLATFORM
 * Stripe Checkout (src/lib/stripeSetupServiceServer.ts). Owner only, blocked
 * for an unverified account, rate limited. Refused when the service is not
 * configured, when the business already has its own keys connected, or when
 * it already has an open request. The request is recorded by the webhook
 * once paid - never here.
 */
export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`stripe-setup-service:${user.uid}`, 10, 60 * 60 * 1000);
    // Before migration 0069 a paid request could not be recorded.
    if (!(await ownKeysSchemaReady())) return NextResponse.json({ error: "unavailable", code: "unavailable" }, { status: 503 });
    // Cash-only countries (Turkey): no card payments, so nothing to set up.
    const { data: business, error } = await getSupabaseAdmin().from("businesses").select("matching_profile").eq("id", user.uid).maybeSingle();
    if (error || !business) throw new Error("Business not found.");
    if (!takesOnlinePayments(((business.matching_profile ?? {}) as Record<string, unknown>).country)) {
      return NextResponse.json({ error: "business_cash_only", code: "business_cash_only" }, { status: 409 });
    }
    if (await hasOwnKeysRow(user.uid)) return NextResponse.json({ error: "already_connected", code: "already_connected" }, { status: 409 });
    if (await openSetupRequest(user.uid)) return NextResponse.json({ error: "already_requested", code: "already_requested" }, { status: 409 });
    const url = await startSetupCheckout({
      businessId: user.uid,
      email: user.email,
      origin: request.headers.get("origin") || new URL(request.url).origin,
      locale: localeFromRequest(request),
    });
    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof SetupServiceUnavailableError) return NextResponse.json({ error: "unavailable", code: "unavailable" }, { status: 503 });
    const status = serverErrorStatus(error);
    console.error("[stripe setup service] checkout failed:", error instanceof Error ? error.name : typeof error);
    const code = requestRefusalCode(status);
    return NextResponse.json({ error: code, code }, { status });
  }
}
