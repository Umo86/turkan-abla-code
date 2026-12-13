import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { verifyOptOutToken } from "@/lib/crm/tokens";
import { optOutClient } from "@/lib/crm/crmServer";
import { optOutPage } from "@/lib/crm/optOutPage";

export const dynamic = "force-dynamic";

/**
 * SMS opt-out link: turkanabla.com/o/<token>, appended to every CRM marketing
 * text ("Opt out: ..."). Inbound "STOP" replies are not wired up (the shared
 * alphanumeric sender cannot receive replies), so this link IS the opt-out.
 * GET confirms (phones fetch link previews), POST opts out - immediately and
 * for this one business. Listed in proxy.ts ALWAYS_OPEN so the coming-soon
 * gate never hides it.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const locale = localeFromRequest(request);
  const t = makeT(crmMessages, locale);
  if (!verifyOptOutToken(token, "sms")) return optOutPage({ title: t("optout.invalidTitle"), body: t("optout.invalidBody"), back: t("optout.back"), lang: locale });
  return optOutPage({
    title: t("optout.smsConfirmTitle"),
    body: t("optout.smsConfirmBody"),
    back: t("optout.back"),
    lang: locale,
    form: { action: `/o/${token}`, button: t("optout.smsConfirmButton") },
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const locale = localeFromRequest(request);
  const t = makeT(crmMessages, locale);
  const clientId = verifyOptOutToken(token, "sms");
  if (!clientId) return optOutPage({ title: t("optout.invalidTitle"), body: t("optout.invalidBody"), back: t("optout.back"), lang: locale });
  try {
    const result = await optOutClient(clientId, "sms", "sms_optout");
    return optOutPage({ title: t("optout.doneTitle"), body: t("optout.smsDoneBody", { business: result?.businessName || "Turkan Abla" }), back: t("optout.back"), lang: locale });
  } catch (error) {
    console.error("[crm] sms opt-out failed:", error);
    return optOutPage({ title: t("optout.errorTitle"), body: t("optout.errorBody"), back: t("optout.back"), lang: locale });
  }
}
