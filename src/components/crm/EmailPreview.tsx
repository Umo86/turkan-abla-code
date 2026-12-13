"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { makeT } from "@/lib/i18n/t";
import { renderCrmEmail } from "@/lib/crm/emailTemplate";
import type { CrmBranding, EmailTemplateId } from "@/lib/crm/content";

/**
 * Live preview of a CRM email, rendered by the SAME function the server
 * sends with (renderCrmEmail), in a sandboxed iframe. Desktop = 600px email
 * column, mobile = 375px.
 */
export default function EmailPreview({
  template,
  locale,
  subject,
  body,
  buttonLabel,
  buttonUrl,
  imageUrl,
  branding,
  business,
  initialMode = "desktop",
  title,
}: {
  template: EmailTemplateId;
  locale: "en" | "tr";
  subject: string;
  body: string;
  buttonLabel?: string;
  buttonUrl?: string;
  imageUrl?: string;
  branding: CrmBranding;
  business: { name: string; logoUrl?: string; address?: string; email?: string; phone?: string };
  initialMode?: "desktop" | "mobile";
  title?: string;
}) {
  const t = useT(crmMessages);
  const [mode, setMode] = useState<"desktop" | "mobile">(initialMode);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(640);
  // Grow the frame to the email's own height so nothing is cut off. The frame
  // runs no scripts (sandbox without allow-scripts); allow-same-origin only
  // lets this parent measure it.
  const fit = () => {
    const doc = frame.current?.contentDocument;
    if (doc?.body) setHeight(Math.max(400, doc.body.scrollHeight));
  };
  useEffect(() => {
    // A width change (desktop/mobile) reflows the email without a new load.
    const id = window.setTimeout(() => {
      const doc = frame.current?.contentDocument;
      if (doc?.body) setHeight(Math.max(400, doc.body.scrollHeight));
    }, 50);
    return () => window.clearTimeout(id);
  }, [mode]);
  const html = useMemo(() => {
    // The email footer is in the EMAIL's language, not the dashboard's.
    const et = makeT(crmMessages, locale);
    return renderCrmEmail({
      template,
      locale,
      subject: subject || " ",
      body,
      buttonLabel,
      buttonUrl: buttonUrl || (buttonLabel ? "https://turkanabla.com" : ""),
      imageUrl,
      branding,
      business,
      recipient: { firstName: "Ayşe" },
      unsubscribeUrl: "https://turkanabla.com/api/crm/unsubscribe?t=preview",
      copy: {
        sentVia: et("email.footer.sentVia", { business: business.name }),
        reason: et("email.footer.reason", { business: business.name }),
        unsubscribe: et("email.footer.unsubscribe"),
        fallbackName: et("email.footer.fallbackName"),
        greeting: et("email.footer.greeting"),
      },
    }).html;
  }, [template, locale, subject, body, buttonLabel, buttonUrl, imageUrl, branding, business]);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-700">{title ?? t("composer.preview")}</p>
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5" role="group" aria-label={t("composer.preview")}>
          {(["desktop", "mobile"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`flex min-h-[44px] items-center gap-1.5 rounded-md px-3 text-sm ${mode === m ? "bg-black text-white" : "text-gray-600"}`}
            >
              {m === "desktop" ? <Monitor size={14} aria-hidden /> : <Smartphone size={14} aria-hidden />}
              {t(m === "desktop" ? "composer.preview.desktop" : "composer.preview.mobile")}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-[#F4F1EC]">
        <iframe
          ref={frame}
          title={t("composer.preview")}
          srcDoc={html}
          sandbox="allow-same-origin"
          onLoad={fit}
          className="mx-auto block border-0 bg-[#F4F1EC]"
          style={{ width: mode === "mobile" ? "min(375px, 100%)" : "100%", height }}
        />
      </div>
    </div>
  );
}
