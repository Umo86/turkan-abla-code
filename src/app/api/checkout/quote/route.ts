import { NextResponse } from "next/server";
import { buildTrustedCheckout, type CheckoutInput } from "@/lib/commerceServer";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try { await requireAppCheck(request); const user = await requireServerRole(request, ["customer"]); await enforceDurableRateLimit(`checkout-quote:${user.uid}`, 40, 15 * 60 * 1000); const trusted = await buildTrustedCheckout(user.uid, await request.json() as CheckoutInput); return NextResponse.json({ quote: trusted.quote }); }
  catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("checkout.quoteFailed"), locale) }, { status: serverErrorStatus(error) === 500 ? 400 : serverErrorStatus(error) }); }
}
