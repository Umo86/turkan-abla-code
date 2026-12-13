"use client";

import { useEffect, useState } from "react";
import { Cake, HeartHandshake, Star } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { formatDateTime } from "@/lib/i18n/format";
import { crmFetch } from "@/lib/crm/crmClient";
import { composeMarketingSms, smsSegments } from "@/lib/crm/sms";

type Kind = "birthday" | "winback" | "review_request";

interface Automation {
  kind: Kind;
  enabled: boolean;
  channel: "email" | "sms";
  subject: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
  days: number;
  locale: "en" | "tr";
  lastRunAt: string | null;
  pausedReason: string | null;
}

const META: Record<Kind, { title: "auto.birthday.title" | "auto.winback.title" | "auto.review.title"; desc: "auto.birthday.desc" | "auto.winback.desc" | "auto.review.desc"; icon: typeof Cake }> = {
  birthday: { title: "auto.birthday.title", desc: "auto.birthday.desc", icon: Cake },
  winback: { title: "auto.winback.title", desc: "auto.winback.desc", icon: HeartHandshake },
  review_request: { title: "auto.review.title", desc: "auto.review.desc", icon: Star },
};

const inputClass = "min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm focus:border-black focus:outline-none";

export default function AutomationsPanel({ businessName }: { businessName: string }) {
  const t = useT(crmMessages);
  const [items, setItems] = useState<Automation[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    crmFetch<{ automations: Automation[] }>("/api/crm/automations")
      .then((r) => setItems(r.automations))
      .catch((e) => setError(e instanceof Error ? e.message : t("err.loadFailed")));
  }, [t]);

  if (error) return <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>;
  if (!items) return <p className="text-sm text-gray-500">{t("shell.loading")}</p>;
  return (
    <div>
      <p className="mb-2 text-sm text-gray-700">{t("auto.intro")}</p>
      <p className="mb-4 text-xs text-gray-600">{t("auto.consentNote")}</p>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {items.map((item) => (
          <AutomationCard key={item.kind} initial={item} businessName={businessName} />
        ))}
      </div>
    </div>
  );
}

function AutomationCard({ initial, businessName }: { initial: Automation; businessName: string }) {
  const t = useT(crmMessages);
  const { locale } = useLocale();
  const [a, setA] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const meta = META[a.kind];
  const Icon = meta.icon;
  const sms = smsSegments(composeMarketingSms(a.body, businessName, "turkanabla.com/o/XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX", a.locale));

  const save = async (next: Automation) => {
    setSaving(true);
    setMessage(null);
    try {
      await crmFetch("/api/crm/automations", { method: "PUT", body: next });
      setA({ ...next, pausedReason: null });
      setMessage({ ok: true, text: t("auto.saved") });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : t("err.saveFailed") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="flex flex-col rounded-2xl border border-gray-100 bg-white p-4 shadow-sm" aria-labelledby={`auto-${a.kind}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`auto-${a.kind}`} className="flex items-center gap-2 font-bold">
            <Icon size={18} aria-hidden className="text-[#B8862F]" /> {t(meta.title)}
          </h3>
          <p className="text-sm text-gray-600">{t(meta.desc)}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={a.enabled}
          aria-label={t("auto.toggle", { name: t(meta.title) })}
          disabled={saving}
          onClick={() => void save({ ...a, enabled: !a.enabled })}
          className={`relative flex h-11 w-[72px] shrink-0 items-center rounded px-1 transition ${a.enabled ? "bg-black" : "bg-gray-200"}`}
        >
          <span className={`h-8 w-8 rounded-full bg-white shadow transition ${a.enabled ? "translate-x-[30px] bg-[#F2BE71]" : ""}`} />
          <span className="sr-only">{a.enabled ? t("auto.enabled") : t("auto.disabled")}</span>
        </button>
      </div>
      {a.pausedReason === "no_credits" && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{t("auto.pausedNoCredits")}</p>}

      <div className="mt-4 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {(["email", "sms"] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={a.channel === c}
              onClick={() => setA({ ...a, channel: c })}
              className={`min-h-[44px] rounded-xl border text-sm font-semibold ${a.channel === c ? "border-black bg-black text-white" : "border-gray-200"}`}
            >
              {t(c === "email" ? "composer.channel.email" : "composer.channel.sms")}
            </button>
          ))}
        </div>
        {a.kind !== "birthday" && (
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">{t(a.kind === "winback" ? "auto.days.winback" : "auto.days.review")}</span>
            <input inputMode="numeric" value={a.days} onChange={(e) => setA({ ...a, days: Math.min(365, Number(e.target.value.replace(/\D/g, "")) || 1) })} className={inputClass} />
          </label>
        )}
        {a.channel === "email" && (
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">{t("composer.subject")}</span>
            <input value={a.subject} maxLength={120} onChange={(e) => setA({ ...a, subject: e.target.value })} className={inputClass} />
          </label>
        )}
        <label className="block">
          <span className="mb-1 block text-xs text-gray-600">{t("composer.body")}</span>
          <textarea value={a.body} maxLength={a.channel === "email" ? 2000 : 480} rows={5} onChange={(e) => setA({ ...a, body: e.target.value })} className="w-full rounded-xl border border-gray-200 p-3 text-base sm:text-sm" />
          {a.channel === "sms" && (
            <span className="mt-1 block text-xs text-gray-600">{t("composer.sms.counter", { chars: sms.characters, segments: sms.segments, encoding: sms.encoding })}</span>
          )}
        </label>
        {a.channel === "email" && (
          <div className="grid grid-cols-1 gap-2">
            <label className="block">
              <span className="mb-1 block text-xs text-gray-600">{t("composer.buttonLabel")}</span>
              <input value={a.buttonLabel} maxLength={40} onChange={(e) => setA({ ...a, buttonLabel: e.target.value })} className={inputClass} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-gray-600">{t("composer.buttonUrl")}</span>
              <input type="url" value={a.buttonUrl} maxLength={500} onChange={(e) => setA({ ...a, buttonUrl: e.target.value })} className={inputClass} />
            </label>
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500">{a.lastRunAt ? t("auto.lastRun", { date: formatDateTime(locale, new Date(a.lastRunAt)) }) : t("auto.neverRun")}</p>
        <button type="button" disabled={saving} onClick={() => void save(a)} className="min-h-[44px] rounded-xl bg-black px-5 text-sm font-semibold text-white disabled:opacity-50 btn-hover">
          {t("auto.save")}
        </button>
      </div>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-2 text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
    </section>
  );
}
