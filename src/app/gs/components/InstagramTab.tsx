"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { formatDateTime } from "@/lib/i18n/format";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { adminHeaders } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

/** Shape of GET /api/admin/instagram. The token itself is never sent to the browser. */
type InstagramStatus =
  | { configured: false }
  | {
      configured: true;
      source: "database" | "env";
      lastFour: string;
      expiresAt: string | null;
      updatedAt: string | null;
      username: string | null;
    };

export default function InstagramTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [status, setStatus] = useState<InstagramStatus | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/instagram", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("instagram.loadFailed"));
      setStatus(result.instagram as InstagramStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("instagram.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  useEffect(() => {
    load();
  }, [load]);

  const knownCodes = ["no-token", "bad-format", "rejected", "unknown-action", "storage"] as const;
  /** The server sends a stable `code`; show our translated text for it (plus Instagram's own words when given). */
  const messageFor = (result: { code?: string; detail?: string; error?: string }, fallback: string) => {
    const code = knownCodes.find((known) => known === result.code);
    if (!code) return result.error || fallback;
    const base = t(`instagram.err.${code}` as const);
    return result.detail ? `${base} ${t("instagram.err.detail", { detail: result.detail })}` : base;
  };

  const call = async (method: "POST" | "DELETE", body: Record<string, unknown> | undefined, success: (result: { username?: string | null }) => string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/instagram", {
        method,
        headers: await adminHeaders(idToken),
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(messageFor(result, t("instagram.updateFailed")));
      if (result.instagram) setStatus(result.instagram as InstagramStatus);
      setNotice(success(result));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("instagram.updateFailed"));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    await call("POST", { action: "save", token: draft.trim() }, (result) => {
      setDraft("");
      return t("instagram.saved", { username: result.username ?? "?" });
    });
  };
  const test = () => call("POST", { action: "test" }, (result) => t("instagram.testOk", { username: result.username ?? "?" }));
  const clear = () => {
    if (!window.confirm(t("instagram.confirmClear"))) return;
    return call("DELETE", undefined, () => t("instagram.cleared"));
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("instagram.title")}</h1>
        <button onClick={load} className="min-h-[44px] px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.refresh")}</button>
      </div>

      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}
      {notice && <div className="mb-4 p-4 bg-green-50 border border-green-200 text-green-800 rounded-xl text-sm">{notice}</div>}

      <div className="bg-white rounded-2xl shadow-sm p-4 sm:p-6 max-w-2xl break-words">
        <p className="mb-6 text-sm text-gray-600">{t("instagram.intro")}</p>

        <h2 className="mb-2 text-sm font-semibold text-gray-900">{t("instagram.status")}</h2>
        {loading || !status ? (
          <p className="text-gray-500 text-sm">{t("state.loading")}</p>
        ) : !status.configured ? (
          <p className="text-sm text-gray-700">{t("instagram.notSet")}</p>
        ) : (
          <ul className="space-y-1 text-sm text-gray-700">
            <li className="font-semibold text-gray-900">{t("instagram.set", { last4: status.lastFour || "????" })}</li>
            <li>{t(status.source === "env" ? "instagram.source.env" : "instagram.source.database")}</li>
            {status.username && <li>{t("instagram.account", { username: status.username })}</li>}
            <li>
              {status.expiresAt
                ? t("instagram.expires", { date: formatDateTime(locale, new Date(status.expiresAt)) })
                : t("instagram.expiresUnknown")}
            </li>
            {status.updatedAt && <li>{t("instagram.updated", { date: formatDateTime(locale, new Date(status.updatedAt)) })}</li>}
          </ul>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            onClick={test}
            disabled={busy || !status?.configured}
            className="min-h-[44px] rounded-xl border border-gray-300 px-5 py-3 text-sm font-semibold text-gray-900 disabled:opacity-50 btn-hover"
          >
            {t("instagram.test")}
          </button>
          <button
            onClick={clear}
            disabled={busy || !status?.configured || status.source !== "database"}
            className="min-h-[44px] rounded-xl border border-red-200 px-5 py-3 text-sm font-semibold text-red-700 disabled:opacity-50"
          >
            {t("instagram.clear")}
          </button>
        </div>

        <div className="mt-8">
          <label htmlFor="instagram-token" className="block text-sm font-semibold text-gray-900">{t("instagram.pasteLabel")}</label>
          <textarea
            id="instagram-token"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("instagram.pastePlaceholder")}
            rows={3}
            autoComplete="off"
            spellCheck={false}
            className="mt-2 w-full rounded-xl border border-gray-200 px-4 py-3 font-mono text-xs outline-none focus:border-accent"
          />
          <button
            onClick={save}
            disabled={busy || draft.trim().length === 0}
            className="mt-3 min-h-[44px] rounded-xl bg-accent px-6 py-3 text-sm font-bold text-black disabled:opacity-50 btn-hover-gold"
          >
            {busy ? t("action.saving") : t("instagram.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
