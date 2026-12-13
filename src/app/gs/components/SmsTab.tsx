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

/** Ledger reasons are STORED values; only the label beside them is translated. */
const REASON_LABELS: Record<string, LabelKey> = {
  purchase: "smsReason.purchase",
  grant: "smsReason.grant",
  reminder: "smsReason.reminder",
  manual_reminder: "smsReason.manual_reminder",
  refund: "smsReason.refund",
  adjustment: "smsReason.adjustment",
  allowance: "smsReason.allowance",
  allowance_refund: "smsReason.allowance_refund",
};

const PLAN_NAME_LABELS: Record<string, LabelKey> = {
  free: "planName.free",
  small: "planName.small",
  big: "planName.big",
};

interface SmsRow {
  businessId: string;
  name: string;
  planId: string;
  allowance: number;
  allowanceUsed: number;
  creditBalance: number;
  lastSendAt: string | null;
}

interface LedgerEntry {
  id: string;
  delta: number;
  reason: string;
  balanceAfter: number;
  bookingId: string | null;
  providerMessageId: string | null;
  createdAt: string | null;
}

interface SmsDetail {
  planId: string;
  allowance: number;
  allowanceUsed: number;
  allowanceRemaining: number;
  creditBalance: number;
  ledger: LedgerEntry[];
}

interface AdjustState {
  businessId: string;
  name: string;
  delta: string;
  note: string;
  saving: boolean;
  error: string;
}

export default function SmsTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [rows, setRows] = useState<SmsRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");
  const [detailFor, setDetailFor] = useState<{ businessId: string; name: string } | null>(null);
  const [detail, setDetail] = useState<SmsDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [adjusting, setAdjusting] = useState<AdjustState | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/sms", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("sms.loadFailed"));
      setRows(result.rows || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sms.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetail = useCallback(
    async (businessId: string, name: string) => {
      setDetailFor({ businessId, name });
      setDetail(null);
      setDetailLoading(true);
      try {
        const response = await fetch(`/api/admin/sms?businessId=${encodeURIComponent(businessId)}`, {
          headers: await adminHeaders(idToken),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || t("sms.loadFailed"));
        setDetail(result as SmsDetail);
      } catch (err) {
        setError(err instanceof Error ? err.message : t("sms.loadFailed"));
        setDetailFor(null);
      } finally {
        setDetailLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [idToken]
  );

  const submitAdjust = async () => {
    if (!adjusting || adjusting.saving) return;
    const delta = Number(adjusting.delta);
    if (!Number.isInteger(delta) || delta === 0) {
      setAdjusting({ ...adjusting, error: t("sms.adjust.invalidDelta") });
      return;
    }
    setAdjusting({ ...adjusting, saving: true, error: "" });
    try {
      const response = await fetch("/api/admin/sms", {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ businessId: adjusting.businessId, delta, note: adjusting.note }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("sms.adjust.failed"));
      setBanner(t("sms.adjust.done", { balance: result.balance }));
      setAdjusting(null);
      await load();
      // A ledger drawer left open now shows a stale list - refresh it too.
      if (detailFor) await openDetail(detailFor.businessId, detailFor.name);
    } catch (err) {
      setAdjusting({
        ...adjusting,
        saving: false,
        error: err instanceof Error ? err.message : t("sms.adjust.failed"),
      });
    }
  };

  const dateLabel = (value: string | null) => (value ? formatDateTime(locale, new Date(value)) : "-");

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-bold text-gray-900">{t("sms.title")}</h1>
        <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.refresh")}</button>
      </div>
      <p className="mb-6 text-sm text-gray-500 max-w-2xl">{t("sms.emailOnlyNote")}</p>

      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}
      {banner && <div className="mb-4 p-4 bg-green-50 border border-green-200 text-green-700 rounded-xl text-sm">{banner}</div>}

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("table.business")}</th>
              <th className="p-4">{t("sms.col.plan")}</th>
              <th className="p-4">{t("sms.col.allowanceUsed")}</th>
              <th className="p-4">{t("sms.col.remaining")}</th>
              <th className="p-4">{t("sms.col.credits")}</th>
              <th className="p-4">{t("sms.col.lastSend")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={7}>{t("state.loading")}</td></tr>
            ) : rows.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={7}>{t("sms.empty")}</td></tr>
            ) : (
              rows.map((row) => (
                <tr key={row.businessId} className="border-b border-gray-50">
                  <td className="p-4">{row.name || row.businessId}</td>
                  <td className="p-4">{PLAN_NAME_LABELS[row.planId] ? t(PLAN_NAME_LABELS[row.planId]) : row.planId}</td>
                  <td className="p-4">{row.allowanceUsed} / {row.allowance}</td>
                  <td className="p-4">{Math.max(0, row.allowance - row.allowanceUsed)}</td>
                  <td className="p-4">{row.creditBalance}</td>
                  <td className="p-4 whitespace-nowrap text-xs text-gray-500">{dateLabel(row.lastSendAt)}</td>
                  <td className="p-4 whitespace-nowrap space-x-3">
                    <button onClick={() => openDetail(row.businessId, row.name || row.businessId)} className="text-accent-ink font-semibold">
                      {t("sms.view")}
                    </button>
                    <button
                      onClick={() => setAdjusting({ businessId: row.businessId, name: row.name || row.businessId, delta: "", note: "", saving: false, error: "" })}
                      className="text-amber-600 font-semibold"
                    >
                      {t("sms.adjust")}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Ledger detail */}
      <AdminModal
        isOpen={!!detailFor}
        title={detailFor ? t("sms.detail.title", { name: detailFor.name }) : ""}
        onClose={() => setDetailFor(null)}
      >
        {detailLoading || !detail ? (
          <p className="text-sm text-gray-500">{t("state.loading")}</p>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1 text-sm text-gray-700">
              <p>{t("sms.detail.allowance", { used: detail.allowanceUsed, allowance: detail.allowance })}</p>
              <p>{t("sms.detail.credits", { count: detail.creditBalance })}</p>
            </div>
            {detail.ledger.length === 0 ? (
              <p className="text-sm text-gray-500">{t("sms.detail.empty")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-left text-gray-500">
                      <th className="py-2 pr-3">{t("sms.ledger.date")}</th>
                      <th className="py-2 pr-3">{t("sms.ledger.change")}</th>
                      <th className="py-2 pr-3">{t("sms.ledger.reason")}</th>
                      <th className="py-2">{t("sms.ledger.balance")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.ledger.map((entry) => (
                      <tr key={entry.id} className="border-b border-gray-50">
                        <td className="py-2 pr-3 whitespace-nowrap text-xs text-gray-500">{dateLabel(entry.createdAt)}</td>
                        <td className={`py-2 pr-3 font-semibold ${entry.delta > 0 ? "text-green-600" : entry.delta < 0 ? "text-red-600" : "text-gray-500"}`}>
                          {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                        </td>
                        <td className="py-2 pr-3">{REASON_LABELS[entry.reason] ? t(REASON_LABELS[entry.reason]) : entry.reason}</td>
                        <td className="py-2">{entry.balanceAfter}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </AdminModal>

      {/* Adjust credits */}
      <AdminModal isOpen={!!adjusting} title={t("sms.adjust.title")} onClose={() => setAdjusting(null)}>
        {adjusting && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">{adjusting.name}</p>
            {adjusting.error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{adjusting.error}</div>
            )}
            <label className="block text-sm">
              <span className="text-gray-600">{t("sms.adjust.delta")}</span>
              <input
                type="number"
                step="1"
                value={adjusting.delta}
                onChange={(e) => setAdjusting({ ...adjusting, delta: e.target.value })}
                className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl"
              />
            </label>
            <p className="text-xs text-gray-500">{t("sms.adjust.positiveHint")}</p>
            <p className="text-xs text-gray-500">{t("sms.adjust.negativeHint")}</p>
            <label className="block text-sm">
              <span className="text-gray-600">{t("sms.adjust.note")}</span>
              <textarea
                value={adjusting.note}
                onChange={(e) => setAdjusting({ ...adjusting, note: e.target.value.slice(0, 500) })}
                className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl"
                rows={2}
              />
            </label>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setAdjusting(null)} className="flex-1 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl btn-hover">
                {t("action.cancel")}
              </button>
              <button
                onClick={submitAdjust}
                disabled={adjusting.saving}
                className="flex-1 py-2 bg-black text-white font-semibold rounded-xl disabled:opacity-50 btn-hover"
              >
                {adjusting.saving ? t("action.saving") : t("sms.adjust.submit")}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
