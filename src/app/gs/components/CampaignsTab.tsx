"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { formatDateTime } from "@/lib/i18n/format";
import { adminHeaders } from "../adminClient";
import AdminModal from "./AdminModal";

const messages = mergeMessages(commonMessages, adminMessages);

type LabelKey = keyof typeof adminMessages.en;

/** Stored campaign statuses - values stay English, labels only. */
const STATUS_LABELS: Record<string, LabelKey> = {
  pending_approval: "campaignStatus.pending_approval",
  approved: "campaignStatus.approved",
  rejected: "campaignStatus.rejected",
  sent: "campaignStatus.sent",
  failed: "campaignStatus.failed",
};
const STATUS_FILTERS = ["pending_approval", "approved", "rejected", "sent", "failed"];

interface CampaignRow {
  id: string;
  business_id: string;
  businessName: string;
  subject: string;
  body: string;
  status: string;
  audience_count: number | null;
  rejection_reason: string | null;
  sent_at: string | null;
  created_at: string | null;
}

export default function CampaignsTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");
  const [viewing, setViewing] = useState<CampaignRow | null>(null);
  const [rejecting, setRejecting] = useState<{ campaign: CampaignRow; reason: string } | null>(null);
  const [sending, setSending] = useState<CampaignRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = status ? `?status=${encodeURIComponent(status)}` : "";
      const response = await fetch(`/api/admin/campaigns${params}`, { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("campaigns.loadFailed"));
      setCampaigns(result.campaigns || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("campaigns.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken, status]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (id: string, action: "approve" | "reject" | "send", reason?: string) => {
    setBusy(true);
    setBanner("");
    setError("");
    try {
      const response = await fetch("/api/admin/campaigns", {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ id, action, ...(reason ? { reason } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("campaigns.actionFailed"));
      if (action === "approve") setBanner(t("campaigns.approved"));
      if (action === "reject") setBanner(t("campaigns.rejected"));
      if (action === "send") setBanner(t("campaigns.sent", { count: result.sent ?? 0 }));
      setRejecting(null);
      setSending(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("campaigns.actionFailed"));
      setRejecting(null);
      setSending(null);
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = (value: string) => (STATUS_LABELS[value] ? t(STATUS_LABELS[value]) : value);
  const dateLabel = (value: string | null) => (value ? formatDateTime(locale, new Date(value)) : "-");

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("campaigns.title")}</h1>
        <div className="flex gap-3">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="px-4 py-2 border border-gray-300 rounded-xl text-sm"
          >
            <option value="">{t("campaigns.allStatuses")}</option>
            {STATUS_FILTERS.map((value) => (
              <option key={value} value={value}>{statusLabel(value)}</option>
            ))}
          </select>
          <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.refresh")}</button>
        </div>
      </div>

      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}
      {banner && <div className="mb-4 p-4 bg-green-50 border border-green-200 text-green-700 rounded-xl text-sm">{banner}</div>}

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("table.business")}</th>
              <th className="p-4">{t("campaigns.col.subject")}</th>
              <th className="p-4">{t("campaigns.col.audience")}</th>
              <th className="p-4">{t("table.status")}</th>
              <th className="p-4">{t("campaigns.col.created")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("state.loading")}</td></tr>
            ) : campaigns.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("campaigns.empty")}</td></tr>
            ) : (
              campaigns.map((campaign) => (
                <tr key={campaign.id} className="border-b border-gray-50">
                  <td className="p-4">{campaign.businessName || campaign.business_id}</td>
                  <td className="p-4 max-w-xs truncate">{campaign.subject}</td>
                  <td className="p-4">{campaign.audience_count ?? "-"}</td>
                  <td className="p-4">{statusLabel(campaign.status)}</td>
                  <td className="p-4 whitespace-nowrap text-xs text-gray-500">{dateLabel(campaign.created_at)}</td>
                  <td className="p-4 whitespace-nowrap space-x-3">
                    <button onClick={() => setViewing(campaign)} className="text-gray-500 font-semibold">{t("action.show")}</button>
                    {campaign.status === "pending_approval" && (
                      <button onClick={() => act(campaign.id, "approve")} disabled={busy} className="text-green-600 font-semibold disabled:opacity-50">
                        {t("campaigns.approve")}
                      </button>
                    )}
                    {["pending_approval", "approved"].includes(campaign.status) && (
                      <>
                        <button onClick={() => setRejecting({ campaign, reason: "" })} disabled={busy} className="text-red-600 font-semibold disabled:opacity-50">
                          {t("campaigns.reject")}
                        </button>
                        <button onClick={() => setSending(campaign)} disabled={busy} className="text-accent-ink font-semibold disabled:opacity-50">
                          {t("campaigns.send")}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Content preview */}
      <AdminModal isOpen={!!viewing} title={t("campaigns.bodyTitle")} onClose={() => setViewing(null)}>
        {viewing && (
          <div className="space-y-3">
            <p className="text-sm font-semibold text-gray-900">{viewing.subject}</p>
            <p className="text-sm text-gray-700 whitespace-pre-wrap">{viewing.body}</p>
            {viewing.rejection_reason && (
              <p className="text-sm text-red-600">{viewing.rejection_reason}</p>
            )}
          </div>
        )}
      </AdminModal>

      {/* Reject with reason */}
      <AdminModal isOpen={!!rejecting} title={t("campaigns.rejectTitle")} onClose={() => setRejecting(null)}>
        {rejecting && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">{rejecting.campaign.subject}</p>
            <label className="block text-sm">
              <span className="text-gray-600">{t("campaigns.rejectReason")}</span>
              <textarea
                value={rejecting.reason}
                onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value.slice(0, 500) })}
                className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl"
                rows={3}
              />
            </label>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setRejecting(null)} className="flex-1 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl btn-hover">
                {t("action.cancel")}
              </button>
              <button
                onClick={() => act(rejecting.campaign.id, "reject", rejecting.reason)}
                disabled={busy}
                className="flex-1 py-2 bg-red-600 text-white font-semibold rounded-xl disabled:opacity-50"
              >
                {busy ? t("action.saving") : t("campaigns.reject")}
              </button>
            </div>
          </div>
        )}
      </AdminModal>

      {/* Send confirm - the irreversible fan-out */}
      <AdminModal isOpen={!!sending} title={t("campaigns.sendConfirmTitle")} onClose={() => setSending(null)}>
        {sending && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">{sending.subject}</p>
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-sm">
              {t("campaigns.sendConfirm")}
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setSending(null)} className="flex-1 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl btn-hover">
                {t("action.cancel")}
              </button>
              <button
                onClick={() => act(sending.id, "send")}
                disabled={busy}
                className="flex-1 py-2 bg-black text-white font-semibold rounded-xl disabled:opacity-50 btn-hover"
              >
                {busy ? t("action.saving") : t("campaigns.send")}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
