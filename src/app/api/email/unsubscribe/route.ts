export const dynamic = "force-dynamic";

import { timingSafeEqual } from "crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { unsubscribeSignature } from "@/lib/marketingEmail";
import { readMarketingConsent, withdrawEmailConsent } from "@/lib/marketingConsent";
import { syncMarketingConsentToBrevo } from "@/lib/brevo";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Mailing-list unsubscribe, linked from every campaign email footer (and the
 * List-Unsubscribe / List-Unsubscribe-Post headers).
 *
 * The link carries an HMAC of the uid rather than a session: recipients click
 * from their inbox where they are usually signed out, and an unsubscribe that
 * demands a login first is a spam report waiting to happen. The signature stops
 * anyone unsubscribing other people by guessing ids.
 *
 * GET renders a confirm page; the actual withdrawal happens on POST. Mail
 * scanners and link-prefetchers routinely follow every GET in an email, and
 * with the old do-it-on-GET behaviour they were silently unsubscribing people
 * who never clicked. POST serves both the confirm button and RFC 8058
 * one-click (List-Unsubscribe-Post), which mail clients send as a POST.
 */

function page(title: string, body: string, back: string, confirmForm?: { action: string; button: string }): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="font-family: system-ui, sans-serif; background:#f7f7f7; margin:0; padding:48px 16px;">
  <div style="max-width:420px; margin:0 auto; background:#fff; border-radius:24px; padding:40px 32px; text-align:center; box-shadow:0 1px 3px rgba(0,0,0,.06);">
    <h1 style="font-size:22px; margin:0 0 12px;">${title}</h1>
    <p style="color:#555; font-size:15px; line-height:1.6; margin:0;">${body}</p>
    ${confirmForm ? `<form method="post" action="${confirmForm.action}" style="margin:24px 0 0;"><button type="submit" style="background:#000; color:#fff; border:0; cursor:pointer; font-weight:700; font-size:14px; padding:12px 28px; border-radius:999px;">${confirmForm.button}</button></form>` : ""}
    <a href="/" style="display:inline-block; margin-top:${confirmForm ? "12px" : "24px"}; color:#555; text-decoration:underline; font-size:13px;">${back}</a>
  </div>
</body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

function validParams(request: Request): { uid: string; sig: string } | null {
  const url = new URL(request.url);
  const uid = url.searchParams.get("uid") || "";
  const sig = url.searchParams.get("sig") || "";
  if (!/^[0-9a-f-]{36}$/i.test(uid) || !/^[0-9a-f]{64}$/i.test(sig)) return null;
  const expected = Buffer.from(unsubscribeSignature(uid), "hex");
  const provided = Buffer.from(sig, "hex");
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  return { uid, sig };
}

async function applyUnsubscribe(uid: string): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data: profile } = await admin.from("profiles").select("extra, email, role").eq("id", uid).maybeSingle();
  // Already deleted account - nothing to unsubscribe.
  if (!profile) return;
  const extra = (profile.extra && typeof profile.extra === "object" ? profile.extra : {}) as Record<string, unknown>;
  // Two writes in one: the legacy boolean keeps any old reader honest, and
  // the consent record gains a withdrawnAt stamp - the withdrawal itself is
  // evidence and has to be dated (UK GDPR record-keeping).
  const withdrawn = withdrawEmailConsent(readMarketingConsent(extra), new Date().toISOString());
  const { error } = await admin
    .from("profiles")
    .update({
      extra: {
        ...extra,
        marketingOptIn: false,
        marketing: withdrawn,
      },
    })
    .eq("id", uid);
  if (error) throw new Error(error.message);

  // Mirror the withdrawal to Brevo: out of BOTH lists, immediately. The DB
  // record above is the truth and already says withdrawn.
  await syncMarketingConsentToBrevo({
    email: String(profile.email || ""),
    role: profile.role === "business" ? "business" : "customer",
    consent: withdrawn,
  });
}

export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  const render = (titleKey: Parameters<typeof t>[0], bodyKey: Parameters<typeof t>[0]) =>
    page(t(titleKey), t(bodyKey), t("unsubscribe.back"));
  const params = validParams(request);
  if (!params) return render("unsubscribe.linkTitle", "unsubscribe.linkIncomplete");
  const url = new URL(request.url);
  return page(
    t("unsubscribe.confirmTitle"),
    t("unsubscribe.confirmBody"),
    t("unsubscribe.back"),
    { action: `${url.pathname}${url.search}`, button: t("unsubscribe.confirmButton") }
  );
}

export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  const render = (titleKey: Parameters<typeof t>[0], bodyKey: Parameters<typeof t>[0]) =>
    page(t(titleKey), t(bodyKey), t("unsubscribe.back"));
  try {
    const params = validParams(request);
    if (!params) return render("unsubscribe.linkTitle", "unsubscribe.linkAltered");
    await applyUnsubscribe(params.uid);
    return render("unsubscribe.doneTitle", "unsubscribe.doneBody");
  } catch (error) {
    console.error("unsubscribe error:", error);
    return render("unsubscribe.errorTitle", "unsubscribe.errorBody");
  }
}
