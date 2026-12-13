import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { verifyOptOutToken } from "@/lib/crm/tokens";
import { optOutClient } from "@/lib/crm/crmServer";
import { optOutPage } from "@/lib/crm/optOutPage";

export const dynamic = "force-dynamic";

/**
 * One-click unsubscribe from ONE business's marketing emails (the footer link
 * and the List-Unsubscribe header of every CRM email).
 *
 * GET shows a confirm page - link scanners and prefetchers follow every GET
 * in an email and must not unsubscribe anyone. POST does it: the confirm
 * button, and RFC 8058 one-click (List-Unsubscribe-Post), which mail clients
 * send as a POST with no session. Honoured immediately and per business.
 */
export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(crmMessages, locale);
  const url = new URL(request.url);
  const clientId = verifyOptOutToken(url.searchParams.get("t"), "email");
  if (!clientId) return optOutPage({ title: t("optout.invalidTitle"), body: t("optout.invalidBody"), back: t("optout.back"), lang: locale });
  return optOutPage({
    title: t("optout.emailConfirmTitle"),
    body: t("optout.emailConfirmBody"),
    back: t("optout.back"),
    lang: locale,
    form: { action: `${url.pathname}${url.search}`, button: t("optout.emailConfirmButton") },
  });
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(crmMessages, locale);
  const url = new URL(request.url);
  const clientId = verifyOptOutToken(url.searchParams.get("t"), "email");
  if (!clientId) return optOutPage({ title: t("optout.invalidTitle"), body: t("optout.invalidBody"), back: t("optout.back"), lang: locale });
  try {
    const result = await optOutClient(clientId, "email", "unsubscribe_link");
    return optOutPage({
      title: t("optout.doneTitle"),
      body: t("optout.emailDoneBody", { business: result?.businessName || "Turkan Abla" }),
      back: t("optout.back"),
      lang: locale,
    });
  } catch (error) {
    console.error("[crm] unsubscribe failed:", error);
    return optOutPage({ title: t("optout.errorTitle"), body: t("optout.errorBody"), back: t("optout.back"), lang: locale });
  }
}
