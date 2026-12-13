"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, MessageSquare, Loader2, CheckCircle2, Clock3, XCircle } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { formatMoneyGbp, formatNumber } from "@/lib/i18n/format";

const messages = mergeMessages(commonMessages, catalogueMessages);

/** The £50 blast is platform revenue, so it is always GBP. */
const BLAST_PRICE_MINOR = 5000;

const SMS_SEGMENTS = ["all", "new", "loyal", "lapsed", "high_spender", "birthday_soon"] as const;
type SmsSegment = (typeof SMS_SEGMENTS)[number];

interface Campaign {
  id: string;
  subject: string;
  body: string;
  status: "pending_payment" | "pending_approval" | "approved" | "rejected" | "sent" | "failed";
  channel?: "email" | "sms";
  segment?: string | null;
  audience_count: number | null;
  rejection_reason: string | null;
  sent_at: string | null;
  created_at: string;
}

// The status values are stored on the campaign row; only the chip label is
// translated.
const STATUS_CHIP: Record<Campaign["status"], { labelKey: `campaignStatus.${Campaign["status"]}`; className: string }> = {
  pending_payment: { labelKey: "campaignStatus.pending_payment", className: "bg-amber-50 text-amber-700" },
  pending_approval: { labelKey: "campaignStatus.pending_approval", className: "bg-blue-50 text-blue-700" },
  approved: { labelKey: "campaignStatus.approved", className: "bg-blue-50 text-blue-700" },
  rejected: { labelKey: "campaignStatus.rejected", className: "bg-red-50 text-red-600" },
  sent: { labelKey: "campaignStatus.sent", className: "bg-green-50 text-green-700" },
  failed: { labelKey: "campaignStatus.failed", className: "bg-red-50 text-red-600" },
};

/**
 * Compose card for business marketing campaigns (Growth tab).
 *
 * Email: pay £50 -> platform review -> sent to every opted-in Turkan Abla
 * member. SMS: no payment step - costs 1 SMS credit per recipient and goes to
 * the business's OWN customers who opted in to SMS marketing; same review
 * queue before anything is dispatched.
 */
export default function EmailBlastCard({ priceLabel = formatMoneyGbp(BLAST_PRICE_MINOR) }: { priceLabel?: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [channel, setChannel] = useState<"email" | "sms">("email");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [segment, setSegment] = useState<SmsSegment>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  const authedFetch = useCallback(async (method: "GET" | "POST", payload?: Record<string, unknown>) => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("error.signInAgain"));
    const response = await fetch("/api/campaigns", {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(await getAppCheckHeader().catch(() => ({}))),
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("blast.error.reachFailed"));
    return result;
  }, [t]);

  const refresh = useCallback(() => {
    authedFetch("GET")
      .then((result) => setCampaigns(result.campaigns || []))
      .catch(() => { /* the compose form still works */ });
  }, [authedFetch]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const hasOpenCampaign = campaigns.some((campaign) => ["pending_payment", "pending_approval", "approved"].includes(campaign.status));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (channel === "sms") {
        const result = await authedFetch("POST", { channel: "sms", body, segment });
        setNotice(t("blast.smsSubmitted", { count: formatNumber(locale, Number(result.audience || 0)) }));
        setBody("");
        setBusy(false);
        refresh();
        return;
      }
      const result = await authedFetch("POST", { subject, body });
      window.location.href = result.url;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("blast.error.startFailed"));
      setBusy(false);
    }
  };

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
      <h3 className="text-xl font-bold font-playfair mb-1 flex items-center gap-2">
        <Mail size={20} className="text-accent-ink" /> {t("blast.title")}
      </h3>
      <div className="flex rounded bg-gray-100 p-1 mb-4 max-w-sm">
        <button
          type="button"
          onClick={() => { setChannel("email"); setError(""); setNotice(""); }}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded text-xs font-bold transition ${channel === "email" ? "bg-white shadow text-black" : "text-gray-500 hover:text-gray-800"}`}
        >
          <Mail size={14} /> {t("blast.channelEmail")}
        </button>
        <button
          type="button"
          onClick={() => { setChannel("sms"); setError(""); setNotice(""); }}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded text-xs font-bold transition ${channel === "sms" ? "bg-white shadow text-black" : "text-gray-500 hover:text-gray-800"}`}
        >
          <MessageSquare size={14} /> {t("blast.channelSms")}
        </button>
      </div>
      <p className="text-sm text-gray-500 mb-6">
        {channel === "email" ? t("blast.intro", { price: priceLabel }) : t("blast.smsIntro")}
      </p>

      {campaigns.length > 0 && (
        <div className="mb-6 space-y-2">
          {campaigns.slice(0, 3).map((campaign) => {
            const chip = STATUS_CHIP[campaign.status];
            return (
              <div key={campaign.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-gray-800 flex items-center gap-1.5">
                    {campaign.channel === "sms" ? <MessageSquare size={13} className="shrink-0 text-accent-ink" /> : <Mail size={13} className="shrink-0 text-accent-ink" />}
                    <span className="truncate">{campaign.subject}</span>
                  </p>
                  {campaign.status === "sent" && campaign.audience_count != null && (
                    <p className="text-xs text-gray-500 flex items-center gap-1"><CheckCircle2 size={12} className="text-green-600" /> {t("blast.sentTo", { count: campaign.audience_count, total: formatNumber(locale, campaign.audience_count) })}</p>
                  )}
                  {campaign.status === "rejected" && campaign.rejection_reason && (
                    <p className="text-xs text-red-500 flex items-center gap-1"><XCircle size={12} /> {campaign.rejection_reason}</p>
                  )}
                  {["pending_approval", "approved"].includes(campaign.status) && (
                    <p className="text-xs text-gray-500 flex items-center gap-1"><Clock3 size={12} /> {t("blast.reviewTime")}</p>
                  )}
                </div>
                <span className={`rounded px-2.5 py-1 text-xs font-bold ${chip.className}`}>{t(chip.labelKey)}</span>
              </div>
            );
          })}
        </div>
      )}

      {notice && <p className="mb-4 rounded-xl bg-green-50 border border-green-100 px-4 py-3 text-sm text-green-700">{notice}</p>}

      {hasOpenCampaign ? (
        <p className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">{t("blast.inProgress")}</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {channel === "email" && (
            <div>
              <label htmlFor="blast-subject" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("blast.subject")}</label>
              <input
                id="blast-subject"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                maxLength={120}
                required
                placeholder={t("blast.subjectPlaceholder")}
                className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
              />
            </div>
          )}
          {channel === "sms" && (
            <div>
              <label htmlFor="blast-segment" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("blast.smsSegment")}</label>
              <select
                id="blast-segment"
                value={segment}
                onChange={(event) => setSegment(event.target.value as SmsSegment)}
                className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
              >
                {SMS_SEGMENTS.map((value) => (
                  <option key={value} value={value}>{t(`blast.segment.${value}`)}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="blast-body" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
              {channel === "sms" ? t("blast.smsMessage") : t("blast.message")}
            </label>
            <textarea
              id="blast-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              maxLength={channel === "sms" ? 450 : 5000}
              required
              rows={channel === "sms" ? 3 : 5}
              placeholder={channel === "sms" ? t("blast.smsPlaceholder") : t("blast.messagePlaceholder")}
              className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition resize-y"
            />
            {channel === "sms" && (
              <p className="mt-1 flex items-center justify-between text-xs text-gray-500">
                <span>{t("blast.smsSuffixNote")}</span>
                <span className="font-mono">{body.length}/450</span>
              </p>
            )}
          </div>
          {error && <p className="rounded-xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={busy} className="rounded-xl bg-black px-6 py-3 text-sm font-bold text-white transition disabled:opacity-50 btn-hover">
            {busy
              ? <span className="flex items-center gap-2"><Loader2 size={15} className="animate-spin" /> {t("blast.opening")}</span>
              : channel === "sms"
                ? t("blast.smsSubmit")
                : t("blast.submit", { price: priceLabel })}
          </button>
        </form>
      )}
    </div>
  );
}
