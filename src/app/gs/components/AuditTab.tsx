"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { formatDateTime } from "@/lib/i18n/format";
import { adminHeaders, AdminAuditEntry } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

interface WebhookErrorRow {
  id: string;
  type: string;
  receivedAt: string | null;
  processedAt: string | null;
  error: string;
}

interface WebhookRecentRow {
  id: string;
  type: string;
  receivedAt: string | null;
  processedAt: string | null;
}

interface OpsData {
  webhookErrors: WebhookErrorRow[];
  webhookRecent: WebhookRecentRow[];
}

export default function AuditTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [entries, setEntries] = useState<AdminAuditEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [ops, setOps] = useState<OpsData | null>(null);
  const [opsError, setOpsError] = useState("");
  const [runningJob, setRunningJob] = useState<"" | "reminders" | "nurture" | "quiet-deals" | "expire-pending" | "brevo">("");
  const [jobResult, setJobResult] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/audit?limit=100", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("audit.loadFailed"));
      setEntries(result.entries || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("audit.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  const loadOps = useCallback(async () => {
    setOpsError("");
    try {
      const response = await fetch("/api/admin/ops", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("ops.loadFailed"));
      setOps(result as OpsData);
    } catch (err) {
      setOpsError(err instanceof Error ? err.message : t("ops.loadFailed"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  useEffect(() => {
    load();
    loadOps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runJob = async (job: "reminders" | "nurture" | "quiet-deals" | "expire-pending") => {
    if (runningJob) return;
    // These sweeps send real emails / release real bookings, same as the cron.
    if (!window.confirm(t("ops.confirmRun"))) return;
    setRunningJob(job);
    setJobResult("");
    setOpsError("");
    try {
      const response = await fetch("/api/admin/ops", {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ job }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("ops.runFailed"));
      // The sweep's own JSON is the entire result - show it verbatim.
      setJobResult(JSON.stringify(result, null, 2));
    } catch (err) {
      setOpsError(err instanceof Error ? err.message : t("ops.runFailed"));
    } finally {
      setRunningJob("");
    }
  };

  const runBrevoSync = async () => {
    if (runningJob) return;
    setRunningJob("brevo");
    setJobResult("");
    setOpsError("");
    try {
      const response = await fetch("/api/admin/brevo-sync", {
        method: "POST",
        headers: await adminHeaders(idToken),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("ops.runFailed"));
      setJobResult(t("ops.brevoResult", { synced: result.synced, skipped: result.skipped }));
    } catch (err) {
      setOpsError(err instanceof Error ? err.message : t("ops.runFailed"));
    } finally {
      setRunningJob("");
    }
  };

  const opsDate = (value: string | null) => (value ? formatDateTime(locale, new Date(value)) : "-");

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("audit.title")}</h1>
        <button onClick={() => { load(); loadOps(); }} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.refresh")}</button>
      </div>
      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}

      {/* ---- Ops panel: webhook health + manual cron triggers ---- */}
      <div className="mb-8 space-y-4">
        <h2 className="text-lg font-bold text-gray-900">{t("ops.title")}</h2>
        {opsError && <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{opsError}</div>}

        <div className="bg-white rounded-2xl shadow-sm p-4">
          <h3 className="font-semibold text-gray-900 mb-1">{t("ops.cronTitle")}</h3>
          <p className="text-xs text-gray-500 mb-3">{t("ops.cronNote")}</p>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => runJob("reminders")}
              disabled={!!runningJob}
              className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold disabled:opacity-50 btn-hover"
            >
              {runningJob === "reminders" ? t("ops.running") : t("ops.runReminders")}
            </button>
            <button
              onClick={() => runJob("nurture")}
              disabled={!!runningJob}
              className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold disabled:opacity-50 btn-hover"
            >
              {runningJob === "nurture" ? t("ops.running") : t("ops.runNurture")}
            </button>
            <button
              onClick={() => runJob("quiet-deals")}
              disabled={!!runningJob}
              className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold disabled:opacity-50 btn-hover"
            >
              {runningJob === "quiet-deals" ? t("ops.running") : t("ops.runQuietDeals")}
            </button>
            <button
              onClick={() => runJob("expire-pending")}
              disabled={!!runningJob}
              className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold disabled:opacity-50 btn-hover"
            >
              {runningJob === "expire-pending" ? t("ops.running") : t("ops.runExpirePending")}
            </button>
            <button
              onClick={runBrevoSync}
              disabled={!!runningJob}
              className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold disabled:opacity-50 btn-hover"
            >
              {runningJob === "brevo" ? t("ops.running") : t("ops.runBrevoSync")}
            </button>
          </div>
          {jobResult && (
            <div className="mt-3">
              <p className="text-xs font-semibold text-gray-500 mb-1">{t("ops.result")}</p>
              <pre className="p-3 bg-gray-50 rounded-xl text-xs overflow-x-auto max-h-64">{jobResult}</pre>
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-gray-900">{t("ops.webhookErrors")}</h3>
          </div>
          {!ops || ops.webhookErrors.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">{t("ops.noErrors")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left text-gray-500">
                  <th className="p-4">{t("ops.col.type")}</th>
                  <th className="p-4">{t("ops.col.received")}</th>
                  <th className="p-4">{t("ops.col.error")}</th>
                </tr>
              </thead>
              <tbody>
                {ops.webhookErrors.map((row) => (
                  <tr key={row.id} className="border-b border-gray-50 align-top">
                    <td className="p-4 font-mono text-xs">{row.type}</td>
                    <td className="p-4 whitespace-nowrap text-xs text-gray-500">{opsDate(row.receivedAt)}</td>
                    <td className="p-4 text-xs text-red-700 max-w-md break-words">{row.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
          <div className="p-4 border-b border-gray-100">
            <h3 className="font-semibold text-gray-900">{t("ops.webhookRecent")}</h3>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-gray-500">
                <th className="p-4">{t("ops.col.type")}</th>
                <th className="p-4">{t("ops.col.received")}</th>
                <th className="p-4">{t("ops.col.processed")}</th>
              </tr>
            </thead>
            <tbody>
              {(ops?.webhookRecent ?? []).map((row) => (
                <tr key={row.id} className="border-b border-gray-50">
                  <td className="p-4 font-mono text-xs">{row.type}</td>
                  <td className="p-4 whitespace-nowrap text-xs text-gray-500">{opsDate(row.receivedAt)}</td>
                  <td className="p-4 whitespace-nowrap text-xs text-gray-500">{opsDate(row.processedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("audit.col.time")}</th>
              <th className="p-4">{t("audit.col.admin")}</th>
              <th className="p-4">{t("audit.col.action")}</th>
              <th className="p-4">{t("audit.col.target")}</th>
              <th className="p-4">{t("audit.col.diff")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={5}>{t("state.loading")}</td></tr>
            ) : entries.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={5}>{t("audit.empty")}</td></tr>
            ) : (
              entries.map((entry) => (
                <tr key={entry.id} className="border-b border-gray-50 align-top">
                  <td className="p-4 whitespace-nowrap text-xs text-gray-500">{formatDateTime(locale, new Date(entry.at))}</td>
                  <td className="p-4 text-xs">{entry.adminEmail || entry.adminUid}</td>
                  {/* action and targetPath are raw system identifiers, not copy. */}
                  <td className="p-4 font-mono text-xs">{entry.action}</td>
                  <td className="p-4 font-mono text-xs">{entry.targetPath}</td>
                  <td className="p-4">
                    {entry.diff ? (
                      <button onClick={() => setExpanded(expanded === entry.id ? null : entry.id)} className="text-xs text-gray-500 underline">
                        {expanded === entry.id ? t("action.hide") : t("action.show")}
                      </button>
                    ) : (
                      <span className="text-xs text-gray-300">-</span>
                    )}
                    {expanded === entry.id && entry.diff && (
                      <pre className="mt-2 p-2 bg-gray-50 rounded-lg text-xs max-w-xs overflow-x-auto">{JSON.stringify(entry.diff, null, 2)}</pre>
                    )}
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
