import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { createBillingPortalSession } from "@/lib/subscriptionsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Opens the Stripe-hosted billing portal so vendors can update their card,
// download invoices and cancel without us building any of that UI.
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`billing-portal:${user.uid}`, 20, 60 * 60 * 1000);

    const origin = request.headers.get("origin") || new URL(request.url).origin;
    const url = await createBillingPortalSession(user.uid, user.email, origin);
    return NextResponse.json({ url });
  } catch (error: unknown) {
    console.error("billing portal error:", error);
    const message = publicErrorMessage(error, t("billing.portalFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
