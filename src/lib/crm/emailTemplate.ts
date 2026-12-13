/**
 * The ONE renderer for CRM marketing emails. The branding editor's live
 * preview, the campaign composer's preview and the real send all call
 * renderCrmEmail, so what the owner sees is exactly what the client gets.
 *
 * Plain HTML string (no React) so it runs in the browser, in route handlers
 * and under node --test alike. Every business-supplied string is escaped:
 * the body is plain text turned into paragraphs, never HTML.
 */

import {
  applyMergeTags,
  buttonRadius,
  readableTextOn,
  sanitizeBranding,
  type CrmBranding,
  type EmailTemplateId,
} from "./content.ts";

export interface CrmEmailCopy {
  /** "Sent by {businessName} via Turkan Abla" style line, already translated. */
  sentVia: string;
  /** Why they got it: "You are receiving this because you agreed to hear from ...". */
  reason: string;
  unsubscribe: string;
  /** Greeting fallback when the client has no first name ("there" / "Merhaba"). */
  fallbackName: string;
  greeting: string; // e.g. "Hi {firstName}," - {firstName} is substituted here
}

export interface CrmEmailInput {
  template: EmailTemplateId;
  locale: "en" | "tr";
  subject: string;
  previewText?: string;
  body: string;
  buttonLabel?: string;
  buttonUrl?: string;
  /** Absolute https URL of an image from the business's own uploads, or "". */
  imageUrl?: string;
  branding: Partial<CrmBranding> | null | undefined;
  business: { name: string; logoUrl?: string; address?: string; email?: string; phone?: string };
  recipient: { firstName: string };
  unsubscribeUrl: string;
  copy: CrmEmailCopy;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(url: string | undefined): string {
  const value = String(url ?? "").trim();
  return /^https:\/\//i.test(value) || /^mailto:/i.test(value) ? escapeHtml(value) : "";
}

/** Image sources: https, or an inline raster data URL (used by the in-app preview only). */
function safeImgSrc(url: string | undefined): string {
  const value = String(url ?? "").trim();
  if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value)) return value;
  return /^https:\/\//i.test(value) ? escapeHtml(value) : "";
}

/** Escapes, then turns bare https links into anchors and newlines into <br>. */
function paragraphHtml(text: string, linkColor: string): string {
  const escaped = escapeHtml(text);
  const linked = escaped.replace(/https:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:${linkColor};text-decoration:underline;">${url}</a>`);
  return linked.replace(/\n/g, "<br>");
}

export function renderCrmEmail(input: CrmEmailInput): { html: string; text: string; subject: string } {
  const branding = sanitizeBranding(input.branding);
  const primary = branding.primaryColor;
  const accent = branding.accentColor;
  const onPrimary = readableTextOn(primary);
  const onAccent = readableTextOn(accent);
  const businessName = String(input.business.name || "").trim() || "Turkan Abla";
  const vars = { firstName: input.recipient.firstName, businessName, fallbackName: input.copy.fallbackName };
  const subject = applyMergeTags(input.subject, vars).slice(0, 150);
  const body = applyMergeTags(input.body, vars);
  const greeting = applyMergeTags(input.copy.greeting, vars);
  const paragraphs = body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const buttonHref = safeHref(input.buttonUrl);
  const buttonLabel = escapeHtml(String(input.buttonLabel ?? "").trim().slice(0, 40));
  const imageSrc = safeImgSrc(input.imageUrl);
  const logoSrc = branding.showLogo ? safeImgSrc(input.business.logoUrl) : "";
  const radius = buttonRadius(branding.buttonStyle);
  const font = "Helvetica, Arial, sans-serif";
  const serif = "Georgia, 'Times New Roman', serif";
  const template = input.template;

  const header =
    template === "minimal"
      ? `<tr><td style="padding:28px 32px 0 32px;font-family:${font};font-size:13px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:${primary};">${
          logoSrc ? `<img src="${logoSrc}" alt="${escapeHtml(businessName)}" width="40" height="40" style="width:40px;height:40px;border-radius:20px;vertical-align:middle;margin-right:10px;border:0;">` : ""
        }${escapeHtml(businessName)}</td></tr>`
      : `<tr><td align="center" style="background:${primary};padding:28px 24px;">${
          logoSrc ? `<img src="${logoSrc}" alt="${escapeHtml(businessName)}" width="64" height="64" style="display:block;width:64px;height:64px;border-radius:32px;border:2px solid ${accent};margin:0 auto 12px auto;">` : ""
        }<div style="font-family:${font};font-size:12px;font-weight:bold;letter-spacing:3px;text-transform:uppercase;color:${accent};">${escapeHtml(businessName)}</div></td></tr>`;

  const banner =
    template === "offer"
      ? `<tr><td style="background:${accent};padding:22px 32px;font-family:${serif};font-size:26px;line-height:1.25;font-weight:bold;color:${onAccent};text-align:center;">${escapeHtml(subject)}</td></tr>`
      : "";

  const image = imageSrc
    ? `<tr><td style="padding:${template === "minimal" ? "20px 32px 0 32px" : "0"};"><img src="${imageSrc}" alt="" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;${template === "minimal" ? "border-radius:12px;" : ""}"></td></tr>`
    : "";

  const heading =
    template === "offer"
      ? ""
      : `<h1 style="margin:0 0 16px 0;font-family:${serif};font-size:26px;line-height:1.3;font-weight:bold;color:#111111;">${escapeHtml(subject)}</h1>`;

  const button =
    buttonHref && buttonLabel
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px 0;"><tr><td style="background:${template === "offer" ? accent : primary};border-radius:${radius};">
<a href="${buttonHref}" style="display:inline-block;padding:14px 28px;min-width:120px;text-align:center;font-family:${font};font-size:15px;font-weight:bold;color:${template === "offer" ? onAccent : onPrimary};text-decoration:none;border-radius:${radius};">${buttonLabel}</a></td></tr></table>`
      : "";

  const signOff = branding.signOff
    ? `<p style="margin:24px 0 0 0;font-family:${font};font-size:15px;line-height:1.6;color:#333333;">${paragraphHtml(branding.signOff, primary)}</p>`
    : "";

  const identity = [input.business.address, input.business.email, input.business.phone]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean)
    .map(escapeHtml)
    .join(" &middot; ");

  const unsubscribeHref = safeHref(input.unsubscribeUrl);
  // Cut BEFORE escaping, so an entity (&amp;) is never sliced in half.
  const preview = escapeHtml(String(input.previewText || paragraphs[0] || subject).slice(0, 140));

  const html = `<!DOCTYPE html>
<html lang="${input.locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#F4F1EC;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preview}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F1EC;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden;">
${header}
${banner}
${image}
<tr><td style="padding:28px 32px 32px 32px;">
${heading}
<p style="margin:0 0 16px 0;font-family:${font};font-size:16px;line-height:1.6;color:#333333;">${escapeHtml(greeting)}</p>
${paragraphs.map((p) => `<p style="margin:0 0 16px 0;font-family:${font};font-size:16px;line-height:1.6;color:#333333;">${paragraphHtml(p, primary)}</p>`).join("\n")}
${button}
${signOff}
</td></tr>
<tr><td style="border-top:3px solid ${accent};padding:20px 32px 28px 32px;font-family:${font};font-size:12px;line-height:1.6;color:#6B6B6B;">
<p style="margin:0 0 6px 0;font-weight:bold;color:#333333;">${escapeHtml(businessName)}</p>
${identity ? `<p style="margin:0 0 6px 0;">${identity}</p>` : ""}
<p style="margin:0 0 6px 0;">${escapeHtml(input.copy.reason)}</p>
<p style="margin:0 0 6px 0;">${escapeHtml(input.copy.sentVia)}</p>
${unsubscribeHref ? `<p style="margin:8px 0 0 0;"><a href="${unsubscribeHref}" style="color:#333333;text-decoration:underline;font-weight:bold;">${escapeHtml(input.copy.unsubscribe)}</a></p>` : ""}
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    businessName,
    "",
    subject,
    "",
    greeting,
    "",
    ...paragraphs.flatMap((p) => [p, ""]),
    buttonHref && buttonLabel ? `${String(input.buttonLabel).trim()}: ${String(input.buttonUrl).trim()}\n` : "",
    branding.signOff ? `${branding.signOff}\n` : "",
    "--",
    businessName,
    [input.business.address, input.business.email, input.business.phone].filter(Boolean).join(" · "),
    input.copy.reason,
    input.copy.sentVia,
    `${input.copy.unsubscribe}: ${input.unsubscribeUrl}`,
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  return { html, text, subject };
}
