"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Eye, EyeOff, ShieldAlert, Trash2 } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { profilesMessages } from "@/lib/i18n/messages/profiles";
import { authedFetch } from "@/lib/verifyLaterClient";
import { SALON_NOTES_MAX, type CustomerCard } from "@/lib/customerCard";
import CustomerCardView from "./CustomerCardView";

type Loaded = { card: CustomerCard; salons: { id: string; name: string }[]; businessId: string };

/**
 * Customer settings: "What salons see". Her notes for salons (with the
 * no-health-information warning), Delete, and "Preview what salons see",
 * which renders the very card a chosen salon gets (same API rule, same
 * component as the business view).
 */
export default function SalonCardSettings({ className = "" }: { className?: string }) {
  const t = useT(profilesMessages);
  const ids = useId();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [notes, setNotes] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [preview, setPreview] = useState(false);

  const load = useCallback(async (businessId?: string) => {
    const query = businessId ? `?businessId=${encodeURIComponent(businessId)}` : "";
    const response = await authedFetch(`/api/account/salon-card${query}`, { method: "GET" });
    if (!response.ok) return null;
    return (await response.json()) as Loaded;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void load().then((result) => {
      if (cancelled || !result) return;
      setLoaded(result);
      setNotes(result.card.notes);
      setSaved(result.card.notes);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [load]);

  const save = async (next: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await authedFetch("/api/account/salon-card", { method: "PATCH", body: JSON.stringify({ notes: next }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result.error === "string" && result.error ? result.error : t("card.notes.failed"));
      const stored = typeof result.notes === "string" ? result.notes : next;
      setNotes(stored);
      setSaved(stored);
      setLoaded((current) => (current ? { ...current, card: { ...current.card, notes: stored } } : current));
      setMessage({ tone: "ok", text: stored ? t("card.notes.saved") : t("card.notes.deleted") });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : t("card.notes.failed") });
    } finally {
      setBusy(false);
    }
  };

  const length = [...notes].length;
  const tooLong = length > SALON_NOTES_MAX;

  return (
    <section aria-labelledby={`${ids}-title`} className={`rounded-3xl border border-gray-100 bg-white p-5 shadow-sm sm:p-8 ${className}`} data-salon-card-settings>
      <h2 id={`${ids}-title`} className="font-playfair text-2xl font-bold text-gray-900">{t("card.settings.title")}</h2>
      <p className="mt-1 text-sm text-gray-600">{t("card.settings.intro")}</p>

      <form className="mt-6" noValidate onSubmit={(event) => { event.preventDefault(); if (!tooLong) void save(notes); }}>
        <label htmlFor={`${ids}-notes`} className="block text-sm font-semibold text-gray-900">{t("card.notes.label")}</label>
        <p id={`${ids}-help`} className="mt-1 text-sm text-gray-600">{t("card.notes.help")}</p>
        <p id={`${ids}-warning`} className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <ShieldAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" /> {t("card.notes.healthWarning")}
        </p>
        <textarea
          id={`${ids}-notes`}
          value={notes}
          onChange={(event) => { setNotes(event.target.value); setMessage(null); }}
          rows={4}
          maxLength={SALON_NOTES_MAX + 50}
          aria-describedby={`${ids}-help ${ids}-warning ${ids}-count`}
          aria-invalid={tooLong ? true : undefined}
          className={`mt-3 w-full rounded-xl border px-4 py-3 text-base outline-none focus:border-black ${tooLong ? "border-red-500" : "border-gray-200"}`}
        />
        <p id={`${ids}-count`} className={`mt-1 text-right text-xs ${tooLong ? "font-semibold text-red-700" : "text-gray-500"}`}>{t("card.notes.counter", { count: length, max: SALON_NOTES_MAX })}</p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy || tooLong || notes === saved} className="inline-flex min-h-[48px] items-center rounded-xl bg-black px-6 font-bold text-white disabled:opacity-50 btn-hover">
            {busy ? t("card.notes.saving") : t("card.notes.save")}
          </button>
          {saved && (
            <button type="button" disabled={busy} onClick={() => void save("")} className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 font-semibold text-gray-800 disabled:opacity-50 btn-hover">
              <Trash2 size={16} aria-hidden="true" /> {t("card.notes.delete")}
            </button>
          )}
        </div>
        {message && <p role={message.tone === "error" ? "alert" : "status"} className={`mt-3 text-sm font-medium ${message.tone === "ok" ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
      </form>

      <div className="mt-8 border-t border-gray-100 pt-6">
        <button type="button" onClick={() => setPreview((open) => !open)} aria-expanded={preview} aria-controls={`${ids}-preview`} className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-black bg-white px-5 font-bold text-black btn-hover">
          {preview ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />} {preview ? t("card.preview.close") : t("card.preview.open")}
        </button>

        {preview && (
          <div id={`${ids}-preview`} className="mt-5 space-y-4" data-salon-card-preview>
            <h3 className="font-bold text-gray-900">{t("card.preview.title")}</h3>
            {loaded && loaded.salons.length > 1 && (
              <div>
                <label htmlFor={`${ids}-salon`} className="mb-1.5 block text-sm font-semibold text-gray-900">{t("card.preview.salon")}</label>
                <select
                  id={`${ids}-salon`}
                  value={loaded.businessId}
                  onChange={(event) => { void load(event.target.value).then((result) => { if (result) setLoaded({ ...result, card: { ...result.card, notes: saved } }); }); }}
                  className="min-h-[48px] w-full rounded-xl border border-gray-300 bg-white px-3 text-base sm:w-auto"
                >
                  {loaded.salons.map((salon) => <option key={salon.id} value={salon.id}>{salon.name || salon.id.slice(0, 8)}</option>)}
                </select>
              </div>
            )}
            {loaded && loaded.salons.length === 0 && <p className="text-sm text-gray-600">{t("card.preview.noBookings")}</p>}
            {loaded && <CustomerCardView card={{ ...loaded.card, notes: saved }} mode="preview" />}
            <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
              <p className="font-semibold text-gray-900">{t("card.preview.hiddenTitle")}</p>
              <p className="mt-1">{t("card.preview.hiddenList")}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
