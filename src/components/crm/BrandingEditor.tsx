"use client";

import { useState } from "react";
import { Upload } from "lucide-react";
import { downscaleImage } from "@/lib/imageResize";
import { useLocale, useT } from "@/context/LocaleContext";
import Monogram from "@/components/Monogram";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { crmFetch, type CrmOverview } from "@/lib/crm/crmClient";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { BUTTON_STYLES, DEFAULT_BRANDING, isHexColor, type ButtonStyle, type CrmBranding } from "@/lib/crm/content";
import EmailPreview from "./EmailPreview";

const BUTTON_KEYS: Record<ButtonStyle, "branding.button.rounded" | "branding.button.pill" | "branding.button.square"> = {
  rounded: "branding.button.rounded",
  pill: "branding.button.pill",
  square: "branding.button.square",
};

const inputClass = "min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm focus:border-black focus:outline-none";

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      <span className="flex items-center gap-2">
        <input type="color" value={isHexColor(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-gray-200 bg-white p-1" aria-label={label} />
        <input value={value} maxLength={7} onChange={(e) => onChange(e.target.value)} className={`${inputClass} font-mono uppercase`} aria-label={`${label} (hex)`} />
      </span>
    </label>
  );
}

/** Branding with a LIVE preview rendered by the same function the sender uses. */
export default function BrandingEditor({
  overview,
  onSaved,
  onLogoChanged,
}: {
  overview: CrmOverview;
  onSaved: (branding: CrmBranding) => void;
  onLogoChanged: (logo: string) => void;
}) {
  const t = useT(crmMessages);
  const { locale } = useLocale();
  const [b, setB] = useState<CrmBranding>(overview.branding);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [logo, setLogo] = useState(overview.business.logoUrl);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const result = await crmFetch<{ branding: CrmBranding }>("/api/crm/branding", { method: "PUT", body: b });
      setB(result.branding);
      onSaved(result.branding);
      setMessage({ ok: true, text: t("branding.saved") });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : t("err.saveFailed") });
    } finally {
      setSaving(false);
    }
  };

  // Same validated route the dashboard sidebar uses for the logo.
  const uploadLogo = (file: File | undefined) => {
    if (!file) return;
    void (async () => {
      // r39: resized in the browser first, like every logo upload.
      let dataUrl = "";
      try {
        dataUrl = await downscaleImage(file, 512);
      } catch {
        setMessage({ ok: false, text: t("branding.logoFailed") });
        return;
      }
      try {
        const token = await getSupabaseAccessToken();
        const response = await fetch("/api/account/business-profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ logo: dataUrl }),
        });
        if (!response.ok) throw new Error();
        setLogo(dataUrl);
        onLogoChanged(dataUrl);
      } catch {
        setMessage({ ok: false, text: t("branding.logoFailed") });
      }
    })();
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-5">
        <div>
          <h2 className="text-xl font-bold">{t("branding.title")}</h2>
          <p className="mt-1 text-sm text-gray-600">{t("branding.intro", { business: overview.business.name })}</p>
        </div>

        <div className="flex items-center gap-4 rounded-2xl border border-gray-100 bg-white p-4">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={t("branding.logo")} className="h-16 w-16 shrink-0 rounded-full object-cover" />
          ) : (
            <Monogram name={overview.business.name || "Turkan Abla"} size={64} locale={locale} />
          )}
          <div className="min-w-0 space-y-2">
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-gray-200 px-4 text-sm font-semibold btn-hover">
              <Upload size={16} aria-hidden /> {t("branding.changeLogo")}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => uploadLogo(e.target.files?.[0])} />
            </label>
            <p className="text-xs text-gray-600">{t("branding.logoGuide")}</p>
            <label className="flex min-h-[44px] items-center gap-3 text-sm">
              <input type="checkbox" checked={b.showLogo} onChange={(e) => setB({ ...b, showLogo: e.target.checked })} className="h-5 w-5 rounded border-gray-300" />
              {t("branding.showLogo")}
            </label>
          </div>
        </div>
        {!overview.business.published && <p className="text-xs text-gray-600">{t("warn.notPublished")}</p>}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ColorField label={t("branding.primary")} value={b.primaryColor} onChange={(v) => setB({ ...b, primaryColor: v })} />
          <ColorField label={t("branding.accent")} value={b.accentColor} onChange={(v) => setB({ ...b, accentColor: v })} />
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold">{t("branding.buttonStyle")}</legend>
          <div className="grid grid-cols-3 gap-2">
            {BUTTON_STYLES.map((style) => (
              <button
                key={style}
                type="button"
                aria-pressed={b.buttonStyle === style}
                onClick={() => setB({ ...b, buttonStyle: style })}
                className={`min-h-[44px] border text-sm font-semibold ${style === "pill" ? "rounded" : style === "square" ? "rounded-none" : "rounded-xl"} ${b.buttonStyle === style ? "border-black bg-black text-white" : "border-gray-200 bg-white"}`}
              >
                {t(BUTTON_KEYS[style])}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("branding.signOff")}</span>
          <textarea value={b.signOff} maxLength={200} rows={3} onChange={(e) => setB({ ...b, signOff: e.target.value })} placeholder={t("branding.signOffPlaceholder")} className="w-full rounded-xl border border-gray-200 p-3 text-base sm:text-sm" />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold">{t("branding.replyTo")}</span>
          <input type="email" value={b.replyTo} maxLength={254} onChange={(e) => setB({ ...b, replyTo: e.target.value })} placeholder={overview.business.ownerEmail} className={inputClass} />
          <span className="mt-1 block text-xs text-gray-600">{t("branding.replyToHint", { email: overview.business.ownerEmail || "—" })}</span>
        </label>

        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" disabled={saving} onClick={() => void save()} className="min-h-[48px] rounded-xl bg-black px-6 text-sm font-semibold text-white disabled:opacity-50 btn-hover">
            {t("branding.save")}
          </button>
          <button type="button" onClick={() => setB({ ...DEFAULT_BRANDING, signOff: b.signOff, replyTo: b.replyTo })} className="min-h-[48px] rounded-xl border border-gray-200 px-6 text-sm font-semibold btn-hover">
            {t("branding.reset")}
          </button>
        </div>
        {message && <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
      </div>

      <div className="min-w-0">
        <EmailPreview
          title={t("branding.preview")}
          template="classic"
          locale={locale === "tr" ? "tr" : "en"}
          subject={t("branding.sample.subject")}
          body={t("branding.sample.body")}
          buttonLabel={t("branding.sample.button")}
          buttonUrl="https://turkanabla.com"
          imageUrl={overview.business.headerUrl}
          branding={{ ...b, primaryColor: isHexColor(b.primaryColor) ? b.primaryColor : DEFAULT_BRANDING.primaryColor, accentColor: isHexColor(b.accentColor) ? b.accentColor : DEFAULT_BRANDING.accentColor }}
          business={{ name: overview.business.name, logoUrl: logo, address: overview.business.address, email: b.replyTo || overview.business.ownerEmail, phone: overview.business.phone }}
        />
      </div>
    </div>
  );
}
