import "server-only";

import { escapeHtml } from "./emailTemplate.ts";

/** The small standalone page behind CRM opt-out links (email and SMS). */
export function optOutPage(opts: { title: string; body: string; back: string; lang: string; form?: { action: string; button: string } }): Response {
  const { title, body, back, lang, form } = opts;
  return new Response(
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#F4F1EC;margin:0;padding:48px 16px;">
  <main style="max-width:420px;margin:0 auto;background:#fff;border-radius:24px;padding:40px 28px;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.06);border-top:4px solid #F2BE71;">
    <h1 style="font-size:22px;margin:0 0 12px;color:#111;">${escapeHtml(title)}</h1>
    <p style="color:#444;font-size:16px;line-height:1.6;margin:0;">${escapeHtml(body)}</p>
    ${form ? `<form method="post" action="${escapeHtml(form.action)}" style="margin:24px 0 0;"><button type="submit" style="background:#111;color:#fff;border:0;cursor:pointer;font-weight:700;font-size:16px;min-height:48px;padding:12px 28px;border-radius:999px;">${escapeHtml(form.button)}</button></form>` : ""}
    <a href="/" style="display:inline-block;margin-top:20px;color:#444;text-decoration:underline;font-size:14px;min-height:44px;line-height:44px;">${escapeHtml(back)}</a>
  </main>
</body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } }
  );
}
