"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { formatNumber } from "@/lib/i18n/format";
import { adminHeaders } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

interface Row {
  business_id: string;
  name: string;
  country: string | null;
  email_credits: number;
  sms_credits: number;
  paused: boolean;
  paused_reason: string | null;
  email_purchased: number;
  sms_purchased: number;
  purchases: number;
  emails_30d: number;
  sms_30d: number;
  campaigns_30d: number;
  complaints_30d: number;
}

/** /gs - CRM credit balances, purchases and sending volume per business, with the pause switch. */
export default function CrmAdminTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const n = (v: number) => formatNumber(locale, Number(v) || 0);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/crm", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("crm.loadFailed"));
      setRows(result.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("crm.loadFailed"));
    }
  }, [idToken, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (row: Row) => {
    let reason = "";
    if (!row.paused) {
      reason = window.prompt(t("crm.pauseReason")) ?? "";
    }
    setBusy(row.business_id);
    try {
      const response = await fetch("/api/admin/crm", {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ businessId: row.business_id, paused: !row.paused, reason }),
      });
      if (!response.ok) throw new Error(t("crm.saveFailed"));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("crm.saveFailed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <h2 className="text-2xl font-bold">{t("crm.title")}</h2>
      <p className="mt-1 mb-4 text-sm text-gray-600">{t("crm.intro")}</p>
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {rows === null ? null : rows.length === 0 ? (
        <p className="text-sm text-gray-600">{t("crm.empty")}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.business_id} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold break-words">{row.name || row.business_id}</p>
                  <p className="text-xs text-gray-500">{row.country || "GB"} · {t("crm.purchasedTotals", { email: n(row.email_purchased), sms: n(row.sms_purchased) })}</p>
                  {row.paused && row.paused_reason && <p className="text-xs text-red-700">{row.paused_reason}</p>}
                </div>
                <button
                  type="button"
                  disabled={busy === row.business_id}
                  onClick={() => void toggle(row)}
                  className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold ${row.paused ? "bg-black text-white btn-hover" : "border border-red-200 text-red-700 hover:bg-red-50"}`}
                >
                  {row.paused ? t("crm.resume") : t("crm.pause")}
                </button>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4 lg:grid-cols-7">
                {[
                  ["crm.col.email", n(row.email_credits)],
                  ["crm.col.sms", n(row.sms_credits)],
                  ["crm.col.purchases", n(row.purchases)],
                  ["crm.col.sent30", `${n(row.emails_30d)} / ${n(row.sms_30d)}`],
                  ["crm.col.campaigns", n(row.campaigns_30d)],
                  ["crm.col.complaints", n(row.complaints_30d)],
                  ["crm.col.status", row.paused ? t("crm.paused") : t("crm.active")],
                ].map(([key, value]) => (
                  <div key={key} className="rounded-lg bg-gray-50 p-2">
                    <dt className="text-xs text-gray-500">{t(key as "crm.col.email")}</dt>
                    <dd className="font-bold">{value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
