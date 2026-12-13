"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Mail, MessageSquare, Plus, Send, CalendarClock } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { formatDateTime, formatNumber } from "@/lib/i18n/format";
import { currencySymbol } from "@/lib/markets";
import { crmFetch, type CrmOverview } from "@/lib/crm/crmClient";
import { EMAIL_TEMPLATES, type EmailImageChoice, type EmailTemplateId } from "@/lib/crm/content";
import { MAX_SMS_SEGMENTS, composeMarketingSms, smsOptOutSuffix, smsSegments } from "@/lib/crm/sms";
import EmailPreview from "./EmailPreview";
import ConfirmDialog from "@/components/ConfirmDialog";

type Channel = "email" | "sms";

interface CampaignRow {
  id: string;
  channel: Channel;
  name: string;
  status: string;
  scheduled_at: string;
  finished_at: string | null;
  created_at: string;
  recipients: number;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  failed: number;
  credits_spent: number;
  allowance_spent: number;
}

interface AudienceResult {
  counts: { matched: number; marketable: number; excluded: Record<string, number> };
  recipients: number;
  capped: boolean;
  unitsPerMessage: number;
  funding: { ok: boolean; fromAllowance: number; fromCredits: number; shortfall: number };
  quietHoursNow: boolean;
}

const STATUS_KEYS: Record<string, "campaigns.status.scheduled" | "campaigns.status.sending" | "campaigns.status.sent" | "campaigns.status.failed" | "campaigns.status.cancelled"> = {
  scheduled: "campaigns.status.scheduled",
  sending: "campaigns.status.sending",
  sent: "campaigns.status.sent",
  failed: "campaigns.status.failed",
  cancelled: "campaigns.status.cancelled",
};

const STATUS_STYLE: Record<string, string> = {
  scheduled: "bg-blue-50 text-blue-700",
  sending: "bg-amber-50 text-amber-800",
  sent: "bg-green-50 text-green-700",
  failed: "bg-red-50 text-red-700",
  cancelled: "bg-gray-100 text-gray-600",
};

const TEMPLATE_KEYS: Record<EmailTemplateId, "composer.template.classic" | "composer.template.offer" | "composer.template.minimal"> = {
  classic: "composer.template.classic",
  offer: "composer.template.offer",
  minimal: "composer.template.minimal",
};

const inputClass = "min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm focus:border-black focus:outline-none";

export default function CampaignsPanel({
  overview,
  currency,
  tags,
  onGoToCredits,
  onChanged,
  composeOnOpen = false,
}: {
  overview: CrmOverview;
  currency: string;
  tags: string[];
  onGoToCredits: () => void;
  onChanged: () => void;
  composeOnOpen?: boolean;
}) {
  const t = useT(crmMessages);
  const { locale } = useLocale();
  const [composing, setComposing] = useState(composeOnOpen);
  const [campaigns, setCampaigns] = useState<CampaignRow[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await crmFetch<{ campaigns: CampaignRow[] }>("/api/crm/campaigns");
      setCampaigns(result.campaigns);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("err.loadFailed"));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  // The campaign waiting for "Cancel this scheduled campaign?" (r28: the
  // in-app ConfirmDialog, as on the bookings screen, not window.confirm).
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const cancel = async (id: string) => {
    setCancelling(true);
    try {
      await crmFetch(`/api/crm/campaigns/${id}`, { method: "DELETE" });
      setNotice(t("campaigns.cancelled"));
      onChanged();
      void load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("err.generic"));
    } finally {
      setCancelling(false);
      setConfirmCancel(null);
    }
  };

  if (composing) {
    return (
      <CampaignComposer
        overview={overview}
        currency={currency}
        tags={tags}
        onBack={() => setComposing(false)}
        onGoToCredits={onGoToCredits}
        onDone={(message) => {
          setComposing(false);
          setNotice(message);
          onChanged();
          void load();
        }}
      />
    );
  }

  const n = (v: number) => formatNumber(locale, v);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t("campaigns.history")}</h2>
        <button type="button" onClick={() => setComposing(true)} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-black px-4 text-sm font-semibold text-white btn-hover">
          <Plus size={16} aria-hidden /> {t("campaigns.new")}
        </button>
      </div>
      {notice && <p role="status" className="mb-4 rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {campaigns === null ? (
        <p className="text-sm text-gray-500">{t("shell.loading")}</p>
      ) : campaigns.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-gray-600">{t("campaigns.empty")}</div>
      ) : (
        <ul className="space-y-3">
          {campaigns.map((c) => (
            <li key={c.id} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-semibold text-gray-900 break-words">
                    {c.channel === "email" ? <Mail size={16} aria-hidden /> : <MessageSquare size={16} aria-hidden />}
                    {c.name}
                  </p>
                  <p className="text-xs text-gray-500">{formatDateTime(locale, new Date(c.finished_at || c.scheduled_at))}</p>
                </div>
                <span className={`rounded px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[c.status] ?? "bg-gray-100"}`}>{STATUS_KEYS[c.status] ? t(STATUS_KEYS[c.status]) : c.status}</span>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center sm:grid-cols-7">
                {[
                  ["campaigns.stat.recipients", c.recipients],
                  ["campaigns.stat.sent", c.sent],
                  ["campaigns.stat.delivered", c.delivered],
                  ["campaigns.stat.opened", c.channel === "email" ? c.opened : null],
                  ["campaigns.stat.clicked", c.channel === "email" ? c.clicked : null],
                  ["campaigns.stat.failed", c.failed],
                ].map(([key, value]) => (
                  <div key={key as string} className="rounded-lg bg-gray-50 p-2">
                    <dt className="text-[12px] text-gray-500">{t(key as "campaigns.stat.sent")}</dt>
                    <dd className="font-bold">{value === null ? "—" : n(value as number)}</dd>
                  </div>
                ))}
                <div className="col-span-3 rounded-lg bg-gray-50 p-2 sm:col-span-1">
                  <dt className="text-[12px] text-gray-500">{t("campaigns.stat.cost")}</dt>
                  <dd className="text-sm font-bold">{t("campaigns.cost", { credits: n(c.credits_spent), free: n(c.allowance_spent) })}</dd>
                </div>
              </dl>
              {c.status === "scheduled" && (
                <button type="button" onClick={() => setConfirmCancel(c.id)} className="mt-3 min-h-[44px] rounded-lg border border-gray-200 px-4 text-sm font-semibold text-gray-700 btn-hover">
                  {t("campaigns.cancel")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-gray-500">{t("campaigns.notTracked")}</p>
      <ConfirmDialog
        open={confirmCancel !== null}
        title={t("campaigns.cancel")}
        message={t("campaigns.cancelConfirm")}
        busy={cancelling}
        onConfirm={() => {
          if (confirmCancel) void cancel(confirmCancel);
        }}
        onCancel={() => setConfirmCancel(null)}
      />
    </div>
  );
}

function CampaignComposer({
  overview,
  currency,
  tags,
  onBack,
  onDone,
  onGoToCredits,
}: {
  overview: CrmOverview;
  currency: string;
  tags: string[];
  onBack: () => void;
  onDone: (message: string) => void;
  onGoToCredits: () => void;
}) {
  const t = useT(crmMessages);
  const { locale } = useLocale();
  const [channel, setChannel] = useState<Channel>("email");
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<EmailTemplateId>("classic");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [buttonLabel, setButtonLabel] = useState("");
  const [buttonUrl, setButtonUrl] = useState("");
  const [image, setImage] = useState<EmailImageChoice>("none");
  const [segment, setSegment] = useState({ notVisitedDays: "", visitedWithinDays: "", birthdayThisMonth: false, tag: "", service: "", minSpend: "", visitorType: "any" as "any" | "new" | "returning" });
  const [when, setWhen] = useState<"now" | "later">("now");
  const [sendAt, setSendAt] = useState("");
  const [audience, setAudience] = useState<AudienceResult | null>(null);
  const [counting, setCounting] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const messageLocale = locale === "tr" ? "tr" : "en";

  const segmentPayload = useMemo(
    () => ({
      notVisitedDays: Number(segment.notVisitedDays) || null,
      visitedWithinDays: Number(segment.visitedWithinDays) || null,
      birthdayThisMonth: segment.birthdayThisMonth,
      tag: segment.tag || null,
      service: segment.service.trim() || null,
      minSpendMinor: Math.round((Number(segment.minSpend) || 0) * 100) || null,
      visitorType: segment.visitorType,
    }),
    [segment]
  );

  // Live count, debounced.
  useEffect(() => {
    let cancelled = false;
    setCounting(true);
    const id = window.setTimeout(async () => {
      try {
        const result = await crmFetch<AudienceResult>("/api/crm/audience", { body: { channel, segment: segmentPayload, body, locale: messageLocale } });
        if (!cancelled) setAudience(result);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : t("err.generic"));
      } finally {
        if (!cancelled) setCounting(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [channel, segmentPayload, body, messageLocale, t]);

  const sampleOptOut = "turkanabla.com/o/XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
  const smsSuffix = smsOptOutSuffix(overview.business.name, sampleOptOut, messageLocale);
  const smsText = composeMarketingSms(body, overview.business.name, sampleOptOut, messageLocale);
  const smsInfo = smsSegments(smsText);
  const smsTooLong = channel === "sms" && smsInfo.segments > MAX_SMS_SEGMENTS;
  const n = (v: number) => formatNumber(locale, v);
  const imageUrl = image === "header" ? overview.business.headerUrl : image === "logo" ? overview.business.logoUrl : "";
  const canSend =
    !sending &&
    !smsTooLong &&
    (audience?.recipients ?? 0) > 0 &&
    audience?.funding.ok === true &&
    body.trim().length >= (channel === "email" ? 10 : 5) &&
    (channel === "sms" || subject.trim().length >= 3) &&
    (when === "now" || Boolean(sendAt)) &&
    !(channel === "sms" && when === "now" && audience?.quietHoursNow);

  const submit = async () => {
    setSending(true);
    setError("");
    try {
      const result = await crmFetch<{ status: string; sent?: number; failed?: number }>("/api/crm/campaigns", {
        body: {
          channel,
          name,
          locale: messageLocale,
          segment: segmentPayload,
          template,
          subject,
          body,
          buttonLabel,
          buttonUrl,
          image,
          sendAt: when === "later" && sendAt ? new Date(sendAt).toISOString() : null,
        },
      });
      onDone(result.status === "scheduled" ? t("composer.done.scheduled") : t("composer.done.sent", { sent: n(result.sent ?? 0), failed: n(result.failed ?? 0) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("err.campaignFailed"));
      setConfirming(false);
    } finally {
      setSending(false);
    }
  };

  const excluded = audience?.counts.excluded ?? {};
  return (
    <div>
      <button type="button" onClick={onBack} className="mb-4 flex min-h-[44px] items-center gap-2 text-sm font-semibold text-gray-700">
        <ArrowLeft size={16} aria-hidden /> {t("composer.back")}
      </button>
      <h2 className="mb-4 text-xl font-bold">{t("composer.title")}</h2>
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          {/* Channel */}
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">{t("composer.channel")}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["email", "sms"] as Channel[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={channel === c}
                  onClick={() => setChannel(c)}
                  className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold ${channel === c ? "border-black bg-black text-white" : "border-gray-200 bg-white text-gray-700"}`}
                >
                  {c === "email" ? <Mail size={16} aria-hidden /> : <MessageSquare size={16} aria-hidden />}
                  {t(c === "email" ? "composer.channel.email" : "composer.channel.sms")}
                </button>
              ))}
            </div>
            {channel === "sms" && <p className="mt-2 text-xs text-gray-600">{t("warn.turkeySms")}</p>}
          </fieldset>

          <label className="block">
            <span className="mb-1 block text-sm font-semibold">{t("composer.name")}</span>
            <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </label>

          {/* Audience */}
          <fieldset className="rounded-2xl border border-gray-100 bg-white p-4">
            <legend className="px-1 text-sm font-semibold">{t("composer.audience")}</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs text-gray-600">{t("composer.segment.notVisited")}</span>
                <input inputMode="numeric" value={segment.notVisitedDays} onChange={(e) => setSegment({ ...segment, notVisitedDays: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="60" className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-gray-600">{t("composer.segment.visitedWithin")}</span>
                <input inputMode="numeric" value={segment.visitedWithinDays} onChange={(e) => setSegment({ ...segment, visitedWithinDays: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="30" className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-gray-600">{t("composer.segment.tag")}</span>
                <select value={segment.tag} onChange={(e) => setSegment({ ...segment, tag: e.target.value })} className={inputClass}>
                  <option value="">{t("clients.filter.anyTag")}</option>
                  {tags.map((tag) => (
                    <option key={tag} value={tag}>{tag}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-gray-600">{t("composer.segment.service")}</span>
                <input value={segment.service} maxLength={60} onChange={(e) => setSegment({ ...segment, service: e.target.value })} placeholder={t("composer.segment.servicePlaceholder")} className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-gray-600">{t("composer.segment.minSpend")} ({currencySymbol(currency)})</span>
                <input inputMode="decimal" value={segment.minSpend} onChange={(e) => setSegment({ ...segment, minSpend: e.target.value.replace(/[^\d.]/g, "").slice(0, 8) })} placeholder="100" className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-gray-600">{t("composer.segment.visitor")}</span>
                <select value={segment.visitorType} onChange={(e) => setSegment({ ...segment, visitorType: e.target.value as "any" | "new" | "returning" })} className={inputClass}>
                  <option value="any">{t("composer.segment.visitor.any")}</option>
                  <option value="new">{t("composer.segment.visitor.new")}</option>
                  <option value="returning">{t("composer.segment.visitor.returning")}</option>
                </select>
              </label>
            </div>
            <label className="mt-3 flex min-h-[44px] items-center gap-3 text-sm">
              <input type="checkbox" checked={segment.birthdayThisMonth} onChange={(e) => setSegment({ ...segment, birthdayThisMonth: e.target.checked })} className="h-5 w-5 rounded border-gray-300" />
              {t("composer.segment.birthday")}
            </label>
            <div className="mt-3 rounded-xl bg-[#FBF6EE] p-3" aria-live="polite">
              {counting && !audience ? (
                <p className="text-sm text-gray-600">{t("composer.counting")}</p>
              ) : audience ? (
                <>
                  <p className="text-base font-bold">{t("composer.count.marketable", { count: audience.counts.marketable })}</p>
                  <p className="text-xs text-gray-600">{t("composer.count.matched", { count: audience.counts.matched })}</p>
                  <p className="mt-1 text-xs text-gray-600">
                    {t("composer.count.excluded", {
                      noConsent: n((excluded.no_consent ?? 0) + (excluded.withdrawn ?? 0)),
                      unsubscribed: n(excluded.suppressed ?? 0),
                      noAddress: n((excluded.no_address ?? 0) + (excluded.sms_destination ?? 0)),
                    })}
                  </p>
                  {channel === "sms" && (excluded.turkey ?? 0) > 0 && <p className="mt-1 text-xs text-amber-800">{t("composer.count.turkey", { count: excluded.turkey ?? 0 })}</p>}
                  {audience.capped && <p className="mt-1 text-xs text-amber-800">{t("composer.count.capped", { max: n(audience.recipients) })}</p>}
                </>
              ) : null}
            </div>
          </fieldset>

          {/* Content */}
          {channel === "email" && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">{t("composer.template")}</legend>
              <div className="grid grid-cols-3 gap-2">
                {EMAIL_TEMPLATES.map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={template === id}
                    onClick={() => setTemplate(id)}
                    className={`min-h-[44px] rounded-xl border text-sm font-semibold ${template === id ? "border-black bg-black text-white" : "border-gray-200 bg-white"}`}
                  >
                    {t(TEMPLATE_KEYS[id])}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {channel === "email" && (
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">{t("composer.subject")}</span>
              <input value={subject} maxLength={120} onChange={(e) => setSubject(e.target.value)} className={inputClass} />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-sm font-semibold">{t("composer.body")}</span>
            <textarea
              value={body}
              maxLength={channel === "email" ? 5000 : 480}
              onChange={(e) => setBody(e.target.value)}
              rows={channel === "email" ? 8 : 4}
              className="w-full rounded-xl border border-gray-200 bg-white p-3 text-base focus:border-black focus:outline-none sm:text-sm"
            />
            {channel === "email" ? (
              <span className="mt-1 block text-xs text-gray-600">{t("composer.bodyHintEmail")}</span>
            ) : (
              <span className="mt-1 block space-y-1 text-xs text-gray-600">
                <span className={`block font-semibold ${smsTooLong ? "text-red-600" : "text-gray-800"}`}>
                  {t("composer.sms.counter", { chars: n(smsInfo.characters), segments: n(smsInfo.segments), encoding: smsInfo.encoding })}
                </span>
                <span className="block break-words">{t("composer.sms.suffix", { suffix: smsSuffix.trim() })}</span>
                {smsInfo.encoding === "UCS-2" && <span className="block">{t("composer.sms.unicode")}</span>}
                {smsTooLong && <span className="block text-red-600">{t("composer.sms.tooLong", { max: MAX_SMS_SEGMENTS })}</span>}
              </span>
            )}
          </label>
          {channel === "email" && (
            <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <legend className="mb-1 text-sm font-semibold">{t("composer.button")}</legend>
              <label className="block">
                <span className="mb-1 block text-xs text-gray-600">{t("composer.buttonLabel")}</span>
                <input value={buttonLabel} maxLength={40} onChange={(e) => setButtonLabel(e.target.value)} placeholder={t("composer.buttonLabelPlaceholder")} className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-gray-600">{t("composer.buttonUrl")}</span>
                <input type="url" inputMode="url" value={buttonUrl} maxLength={500} onChange={(e) => setButtonUrl(e.target.value)} placeholder="https://" className={inputClass} />
              </label>
            </fieldset>
          )}
          {channel === "email" && (
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">{t("composer.image")}</span>
              <select value={image} onChange={(e) => setImage(e.target.value as EmailImageChoice)} className={inputClass}>
                <option value="none">{t("composer.image.none")}</option>
                {overview.business.headerUrl && <option value="header">{t("composer.image.header")}</option>}
                {overview.business.logoUrl && <option value="logo">{t("composer.image.logo")}</option>}
              </select>
              {!overview.business.published && <span className="mt-1 block text-xs text-gray-600">{t("warn.notPublished")}</span>}
            </label>
          )}
          {channel === "email" && overview.business.turkey && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{t("warn.turkeyIys")}</p>}

          {/* When */}
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">{t("composer.when")}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["now", "later"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={when === w}
                  onClick={() => setWhen(w)}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold ${when === w ? "border-black bg-black text-white" : "border-gray-200 bg-white"}`}
                >
                  {w === "now" ? <Send size={14} aria-hidden /> : <CalendarClock size={14} aria-hidden />}
                  {t(w === "now" ? "composer.when.now" : "composer.when.later")}
                </button>
              ))}
            </div>
            {when === "later" && (
              <>
                <input type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} className={`${inputClass} mt-2`} />
                <p className="mt-1 text-xs text-gray-600">{t("composer.when.hint")}</p>
              </>
            )}
            {channel === "sms" && <p className="mt-1 text-xs text-gray-600">{t("composer.quiet")}</p>}
            {channel === "sms" && when === "now" && audience?.quietHoursNow && <p className="mt-1 text-xs font-semibold text-amber-800">{t("composer.quietNow")}</p>}
          </fieldset>

          {/* Cost */}
          {audience && (
            <div className="rounded-2xl border border-gray-100 bg-white p-4">
              <p className="text-sm font-semibold">{t("composer.cost.title")}</p>
              {channel === "sms" && <p className="text-xs text-gray-600">{t("composer.cost.perMessage", { count: audience.unitsPerMessage })}</p>}
              <p className="mt-1 text-lg font-bold">
                {channel === "email"
                  ? t("composer.cost.email", { free: n(audience.funding.fromAllowance), credits: n(audience.funding.fromCredits) })
                  : t("composer.cost.sms", { credits: n(audience.funding.fromCredits) })}
              </p>
              {!audience.funding.ok && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-red-600">{t("composer.cost.short", { short: n(audience.funding.shortfall) })}</p>
                  <button type="button" onClick={onGoToCredits} className="min-h-[44px] rounded-lg bg-[#F2BE71] px-4 text-sm font-semibold text-black btn-hover-gold">
                    {t("composer.buyCredits")}
                  </button>
                </div>
              )}
              <p className="mt-2 text-xs text-gray-600">{t("composer.cost.reserved")}</p>
            </div>
          )}

          <button
            type="button"
            disabled={!canSend}
            onClick={() => setConfirming(true)}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-black px-6 text-base font-semibold text-white disabled:opacity-40 btn-hover"
          >
            {when === "now" ? <Send size={16} aria-hidden /> : <CalendarClock size={16} aria-hidden />}
            {t(when === "now" ? "composer.send" : "composer.schedule")}
          </button>
        </div>

        {/* Preview */}
        <div className="min-w-0">
          {channel === "email" ? (
            <EmailPreview
              template={template}
              locale={messageLocale}
              subject={subject || t("branding.sample.subject")}
              body={body || t("branding.sample.body")}
              buttonLabel={buttonLabel}
              buttonUrl={buttonUrl}
              imageUrl={imageUrl}
              branding={overview.branding}
              business={{
                name: overview.business.name,
                logoUrl: overview.business.logoUrl,
                address: overview.business.address,
                email: overview.branding.replyTo || overview.business.ownerEmail,
                phone: overview.business.phone,
              }}
            />
          ) : (
            <div>
              <p className="mb-2 text-sm font-semibold text-gray-700">{t("composer.preview")}</p>
              <div className="mx-auto max-w-[340px] rounded-[2rem] border-8 border-black bg-gray-100 p-4">
                <p className="text-center text-xs text-gray-500">TurkanAbla</p>
                <div className="mt-3 max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm bg-white p-3 text-sm text-gray-900 shadow-sm">
                  {body.trim() ? smsText : composeMarketingSms(t("branding.sample.body").split("\n")[0], overview.business.name, sampleOptOut, messageLocale)}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {confirming && audience && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="crm-confirm-title">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <h3 id="crm-confirm-title" className="font-playfair text-lg font-bold">{t("composer.confirmTitle")}</h3>
            <p className="mt-2 text-sm text-gray-700">{t("composer.confirmBody", { count: audience.recipients })}</p>
            <p className="mt-2 text-sm font-semibold">
              {channel === "email"
                ? t("composer.cost.email", { free: n(audience.funding.fromAllowance), credits: n(audience.funding.fromCredits) })
                : t("composer.cost.sms", { credits: n(audience.funding.fromCredits) })}
            </p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setConfirming(false)} className="min-h-[44px] rounded-lg px-4 text-sm font-semibold text-gray-600 btn-hover">
                {t("consent.cancel")}
              </button>
              <button type="button" disabled={sending} onClick={() => void submit()} className="min-h-[44px] rounded-lg bg-black px-5 text-sm font-semibold text-white disabled:opacity-50 btn-hover">
                {sending ? t("composer.sending") : t("composer.confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
