"use client";

import { useState } from "react";
import { Mail, MessageSquare, ShieldCheck } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { formatShortDate } from "@/lib/i18n/format";
import { crmFetch, type CrmClientMarketing, type CrmConsentInfo } from "@/lib/crm/crmClient";

type Channel = "email" | "sms";

const SOURCE_KEYS = {
  manual: "consent.source.manual",
  import: "consent.source.import",
  unsubscribe_link: "consent.source.unsubscribe_link",
  sms_optout: "consent.source.sms_optout",
  complaint: "consent.source.complaint",
  bounce: "consent.source.bounce",
  admin: "consent.source.admin",
} as const;

/**
 * Per-channel marketing consent for one client, inside the client drawer.
 * Every change goes through /api/crm/consent (server-only tables, audit
 * trail); an opted-out address cannot be re-subscribed from here.
 */
export default function ClientMarketingPanel({
  clientId,
  hasEmail,
  hasPhone,
  marketing,
  businessName,
  legacyConsent,
  onChanged,
}: {
  clientId: string;
  hasEmail: boolean;
  hasPhone: boolean;
  marketing: CrmClientMarketing | undefined;
  businessName: string;
  legacyConsent: boolean;
  onChanged: (channel: Channel, consent: CrmConsentInfo) => void;
}) {
  const t = useT(crmMessages);
  const { locale } = useLocale();
  const [attestFor, setAttestFor] = useState<Channel | null>(null);
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState<Channel | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const date = (iso?: string | null) => (iso ? formatShortDate(locale, new Date(iso)) : "");
  const channelName = (c: Channel) => t(c === "email" ? "consent.channel.email" : "consent.channel.sms");

  const save = async (channel: Channel, granted: boolean) => {
    setBusy(channel);
    setError("");
    setSaved("");
    try {
      await crmFetch("/api/crm/consent", { body: { clientId, channel, granted, attest: granted } });
      const now = new Date().toISOString();
      onChanged(channel, granted ? { status: "granted", source: "manual", grantedAt: now } : { status: "withdrawn", source: "manual", withdrawnAt: now });
      setSaved(t("consent.saved"));
      setAttestFor(null);
      setAttested(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("err.saveFailed"));
    } finally {
      setBusy(null);
    }
  };

  const row = (channel: Channel) => {
    const consent = marketing?.consent[channel];
    const suppressed = channel === "email" ? marketing?.emailSuppressed : marketing?.smsSuppressed;
    const hasAddress = channel === "email" ? hasEmail : hasPhone;
    const Icon = channel === "email" ? Mail : MessageSquare;
    const granted = consent?.status === "granted" && !suppressed;
    let status: string;
    if (suppressed) status = t("consent.unsubscribed");
    else if (consent?.status === "granted") status = t("consent.granted", { date: date(consent.grantedAt) });
    else if (consent?.status === "withdrawn") status = t("consent.withdrawn", { date: date(consent.withdrawnAt) });
    else status = t("consent.none");
    return (
      <div key={channel} className="flex flex-col gap-2 rounded-xl border border-gray-100 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Icon size={14} aria-hidden /> {channelName(channel)}
          </p>
          <p className={`text-sm ${granted ? "text-green-700" : suppressed ? "text-red-600" : "text-gray-500"}`}>{status}</p>
          {consent && !suppressed && SOURCE_KEYS[consent.source as keyof typeof SOURCE_KEYS] && (
            <p className="text-xs text-gray-500">{t("consent.via", { source: t(SOURCE_KEYS[consent.source as keyof typeof SOURCE_KEYS]) })}</p>
          )}
          {channel === "sms" && hasPhone && marketing && !marketing.smsReachable && <p className="text-xs text-amber-700">{t("consent.notReachable")}</p>}
          {!hasAddress && <p className="text-xs text-gray-500">{t(channel === "email" ? "consent.noAddress.email" : "consent.noAddress.sms")}</p>}
        </div>
        {!suppressed && hasAddress && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (granted) {
                void save(channel, false);
              } else {
                setAttestFor(channel);
                setAttested(false);
              }
            }}
            className={`min-h-[44px] shrink-0 rounded-lg px-4 text-sm font-semibold transition disabled:opacity-50 btn-hover ${granted ? "border border-gray-200 text-gray-700" : "bg-black text-white"}`}
          >
            {granted ? t("consent.withdraw") : t("consent.record")}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-gray-100 bg-white p-4">
      <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-500">
        <ShieldCheck size={12} aria-hidden /> {t("consent.title")}
      </div>
      <p className="mb-3 text-sm text-gray-600">{t("consent.intro")}</p>
      {legacyConsent && !marketing?.consent.email && !marketing?.consent.sms && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{t("consent.legacyNote")}</p>}
      <div className="space-y-2">{(["email", "sms"] as Channel[]).map(row)}</div>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {saved && <p role="status" className="mt-2 text-sm text-green-700">{saved}</p>}

      {attestFor && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="crm-attest-title">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <h3 id="crm-attest-title" className="font-playfair text-lg font-bold">{t("consent.attestTitle")}</h3>
            <p className="mt-2 text-sm text-gray-600">{t("consent.attestBody", { business: businessName, channel: channelName(attestFor) })}</p>
            <label className="mt-4 flex min-h-[44px] items-start gap-3 text-sm text-gray-800">
              <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300" />
              <span>{t("consent.attestCheckbox", { channel: channelName(attestFor) })}</span>
            </label>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setAttestFor(null)} className="min-h-[44px] rounded-lg px-4 text-sm font-semibold text-gray-600 btn-hover">
                {t("consent.cancel")}
              </button>
              <button
                type="button"
                disabled={!attested || busy !== null}
                onClick={() => void save(attestFor, true)}
                className="min-h-[44px] rounded-lg bg-black px-4 text-sm font-semibold text-white disabled:opacity-40 btn-hover"
              >
                {t("consent.attestConfirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
