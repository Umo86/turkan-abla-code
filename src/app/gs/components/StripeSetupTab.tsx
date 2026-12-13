"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { formatDateTime } from "@/lib/i18n/format";
import { adminHeaders } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

interface SetupRequest {
  id: string;
  businessId: string;
  businessName: string;
  contactEmail: string;
  contactPhone: string;
  paidAt: string | null;
  status: "open" | "done";
}

const isPlainEmail = (value: string) => /^[^\s@?&#%/:]+@[^\s@?&#%/:]+\.[^\s@?&#%/:]{2,}$/.test(value);
const isE164 = (value: string) => /^\+[1-9]\d{6,14}$/.test(value);

/** r58: paid "We set up Stripe for you" requests, with a done/reopen switch. */
export default function StripeSetupTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [rows, setRows] = useState<SetupRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/stripe-setup", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(t("stripeSetup.loadFailed"));
      setRows(result.requests || []);
    } catch {
      setError(t("stripeSetup.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [idToken, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (id: string, status: "open" | "done") => {
    setBusyId(id);
    setError("");
    try {
      const response = await fetch("/api/admin/stripe-setup", { method: "PATCH", headers: await adminHeaders(idToken), body: JSON.stringify({ id, status }) });
      if (!response.ok) throw new Error("update");
      setRows((current) => current.map((row) => (row.id === id ? { ...row, status } : row)));
    } catch {
      setError(t("stripeSetup.updateFailed"));
    } finally {
      setBusyId("");
    }
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">{t("stripeSetup.title")}</h1>
        <button onClick={() => void load()} className="min-h-[44px] rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white btn-hover">{t("action.refresh")}</button>
      </div>
      <p className="mb-4 text-sm text-gray-500">{t("stripeSetup.subtitle")}</p>
      {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("stripeSetup.col.paid")}</th>
              <th className="p-4">{t("stripeSetup.col.business")}</th>
              <th className="p-4">{t("stripeSetup.col.email")}</th>
              <th className="p-4">{t("stripeSetup.col.phone")}</th>
              <th className="p-4">{t("stripeSetup.col.status")}</th>
              <th className="p-4" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("state.loading")}</td></tr>
            ) : rows.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("stripeSetup.empty")}</td></tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-gray-50 align-top">
                  <td className="whitespace-nowrap p-4">{row.paidAt ? formatDateTime(locale, new Date(row.paidAt)) : "-"}</td>
                  <td className="p-4 font-medium text-gray-900">{row.businessName || row.businessId}</td>
                  <td className="p-4">{isPlainEmail(row.contactEmail) ? <a href={`mailto:${row.contactEmail}`} className="underline">{row.contactEmail}</a> : row.contactEmail || "-"}</td>
                  <td className="whitespace-nowrap p-4">{isE164(row.contactPhone) ? <a href={`tel:${row.contactPhone}`} className="underline">{row.contactPhone}</a> : "-"}</td>
                  <td className="p-4">{row.status === "done" ? t("stripeSetup.status.done") : t("stripeSetup.status.open")}</td>
                  <td className="p-4">
                    <button
                      type="button"
                      disabled={busyId === row.id}
                      onClick={() => void setStatus(row.id, row.status === "done" ? "open" : "done")}
                      className="min-h-[44px] rounded-xl border border-black px-3 py-2 text-xs font-semibold disabled:opacity-50"
                    >
                      {row.status === "done" ? t("stripeSetup.reopen") : t("stripeSetup.markDone")}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
