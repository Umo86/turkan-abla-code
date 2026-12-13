"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarOff, Loader2, Plus, X } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import type { Locale } from "@/lib/i18n/config";
import { formatShortDate } from "@/lib/i18n/format";
import { commonMessages } from "@/lib/i18n/messages/common";
import { peopleMessages } from "@/lib/i18n/messages/people";

const messages = mergeMessages(commonMessages, peopleMessages);

/**
 * Booking annual leave and other dated absences.
 *
 * Used by BOTH dashboards: a staff member manages their own, and the business
 * owner sees the whole team and can book on anyone's behalf (`canPickStaff`).
 * The days block new bookings everywhere the moment they are saved - the
 * public booking picker greys them out and the API refuses them, including
 * for the owner (see src/app/api/bookings/route.ts).
 *
 * Mobile first: fields stack, every control clears a 44px tap target, and the
 * date inputs are native so phones show their own date wheel.
 */

type TimeOffKindLabelKey =
  | "timeOff.kind.annualLeave"
  | "timeOff.kind.sick"
  | "timeOff.kind.training"
  | "timeOff.kind.other";

/**
 * `id` is the STORED value (it goes to /api/staff/time-off and comes back on
 * every row), so it stays English and byte-identical. Only `labelKey` is
 * translated.
 */
const KINDS: { id: string; labelKey: TimeOffKindLabelKey }[] = [
  { id: "annual_leave", labelKey: "timeOff.kind.annualLeave" },
  { id: "sick", labelKey: "timeOff.kind.sick" },
  { id: "training", labelKey: "timeOff.kind.training" },
  { id: "other", labelKey: "timeOff.kind.other" },
];

export interface TimeOffEntry {
  id: string;
  staffId: string;
  staffName?: string;
  startDate: string;
  endDate: string;
  kind: string;
  note: string;
}

interface ClashingBooking {
  id: string;
  dateStr: string;
  time: string;
  customerName: string;
  serviceName: string;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

/**
 * "2026-08-10" -> "Mon 10 Aug 2026" / "10 Ağu 2026 Pzt".
 *
 * DISPLAY ONLY. The stored value stays the yyyy-MM-dd key it arrived as - it is
 * compared with string ordering all over this file.
 */
function pretty(locale: Locale, dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateStr;
  return formatShortDate(locale, date);
}

function nights(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T12:00:00`);
  const end = Date.parse(`${endDate}T12:00:00`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 1;
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

export default function TimeOffManager({
  canPickStaff = false,
  team = [],
}: {
  /** Owners may book leave for anyone on the team. */
  canPickStaff?: boolean;
  team?: { id: string; name: string }[];
}) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [entries, setEntries] = useState<TimeOffEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [clashes, setClashes] = useState<ClashingBooking[]>([]);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<TimeOffEntry | null>(null);

  const [form, setForm] = useState({
    startDate: "",
    endDate: "",
    kind: "annual_leave",
    note: "",
    staffId: "",
  });

  const show = useCallback((dateStr: string) => pretty(locale, dateStr), [locale]);

  const range = useCallback(
    (startDate: string, endDate: string) =>
      endDate && endDate !== startDate
        ? t("timeOff.range", { start: show(startDate), end: show(endDate) })
        : show(startDate),
    [show, t]
  );

  const authHeaders = useCallback(async () => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("auth.signInAgain"));
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(await getAppCheckHeader().catch(() => ({}))),
    };
  }, [t]);

  const load = useCallback(async () => {
    const headers = await authHeaders();
    const response = await fetch("/api/staff/time-off", { headers });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("timeOff.error.loadFailed"));
    setEntries(result.timeOff || []);
  }, [authHeaders, t]);

  useEffect(() => {
    void load()
      .catch((caught) => setError(caught instanceof Error ? caught.message : t("timeOff.error.loadFailed")))
      .finally(() => setLoading(false));
  }, [load, t]);

  const submit = async (confirmOverlap = false) => {
    setError("");
    setNotice("");
    setClashes([]);
    setNeedsConfirm(false);
    if (!form.startDate) return setError(t("timeOff.error.chooseFirstDay"));
    const endDate = form.endDate || form.startDate;
    if (endDate < form.startDate) return setError(t("timeOff.error.endBeforeStart"));

    setSaving(true);
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/staff/time-off", {
        method: "POST",
        headers,
        body: JSON.stringify({ ...form, endDate, ...(confirmOverlap ? { confirmOverlap: true } : {}) }),
      });
      const result = await response.json();
      // Appointments already booked in those dates: shown, and saved only
      // once the owner confirms (QA M5).
      if (response.status === 409 && result.code === "bookings_overlap") {
        setClashes(result.existingBookings || []);
        setNeedsConfirm(true);
        return;
      }
      if (!response.ok) throw new Error(result.error || t("timeOff.error.saveFailed"));

      setEntries((current) =>
        [...current, result.timeOff as TimeOffEntry].sort((a, b) => a.startDate.localeCompare(b.startDate))
      );
      setClashes(result.existingBookings || []);
      setNotice(
        t("timeOff.notice.blocked", {
          start: show(result.timeOff.startDate),
          end: show(result.timeOff.endDate),
        })
      );
      setForm({ startDate: "", endDate: "", kind: form.kind, note: "", staffId: form.staffId });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("timeOff.error.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (entry: TimeOffEntry) => {
    setError("");
    setNotice("");
    try {
      const headers = await authHeaders();
      const response = await fetch(`/api/staff/time-off?id=${encodeURIComponent(entry.id)}`, {
        method: "DELETE",
        headers,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || t("timeOff.error.cancelFailed"));
      setEntries((current) => current.filter((item) => item.id !== entry.id));
      setNotice(t("timeOff.notice.cancelled"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("timeOff.error.cancelFailed"));
    } finally {
      setCancelTarget(null);
    }
  };

  const { upcoming, past } = useMemo(() => {
    const today = todayStr();
    return {
      upcoming: entries.filter((entry) => entry.endDate >= today),
      past: entries.filter((entry) => entry.endDate < today),
    };
  }, [entries]);

  return (
    <section className="space-y-6">
      <div>
        <h3 className="font-bold flex items-center gap-2">
          <CalendarOff size={18} className="text-accent-ink" /> {t("timeOff.title")}
        </h3>
        <p className="text-xs text-gray-500">{t("timeOff.subtitle")}</p>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-700">{notice}</p>}

      {clashes.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-bold text-amber-900">
            {t("timeOff.clashCount", { count: clashes.length })}
          </p>
          <p className="mt-1 text-xs text-amber-800">{t(needsConfirm ? "timeOff.clashBodyBefore" : "timeOff.clashBody")}</p>
          <ul className="mt-3 space-y-1 text-xs text-amber-900">
            {clashes.map((booking) => (
              <li key={booking.id}>
                {t("timeOff.clashLine", {
                  date: show(booking.dateStr),
                  time: booking.time,
                  service: booking.serviceName,
                  customer: booking.customerName,
                })}
              </li>
            ))}
          </ul>
          {needsConfirm && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={saving} onClick={() => void submit(true)} className="min-h-11 rounded-xl bg-black px-4 text-sm font-bold text-white disabled:opacity-50 btn-hover">{t("timeOff.confirmOverlap")}</button>
              <button type="button" disabled={saving} onClick={() => { setNeedsConfirm(false); setClashes([]); }} className="min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm font-bold text-gray-700 btn-hover">{t("timeOff.changeDates")}</button>
            </div>
          )}
        </div>
      )}

      {/* Request form */}
      <div className="rounded-2xl border border-gray-100 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {canPickStaff && team.length > 0 && (
            <label className="sm:col-span-2 block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-gray-500">{t("timeOff.field.who")}</span>
              <select
                value={form.staffId}
                onChange={(e) => setForm({ ...form, staffId: e.target.value })}
                className="min-h-11 w-full rounded-xl border border-gray-200 bg-white px-4 text-base focus:border-accent focus:outline-none"
              >
                <option value="">{t("timeOff.field.me")}</option>
                {team.map((member) => (
                  <option key={member.id} value={member.id}>{member.name}</option>
                ))}
              </select>
            </label>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-gray-500">{t("timeOff.field.firstDay")}</span>
            <input
              type="date"
              min={todayStr()}
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value, endDate: form.endDate || e.target.value })}
              className="min-h-11 w-full rounded-xl border border-gray-200 px-4 text-base focus:border-accent focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-gray-500">{t("timeOff.field.lastDay")}</span>
            <input
              type="date"
              min={form.startDate || todayStr()}
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-gray-200 px-4 text-base focus:border-accent focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-gray-500">{t("timeOff.field.type")}</span>
            <select
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-gray-200 bg-white px-4 text-base focus:border-accent focus:outline-none"
            >
              {KINDS.map((kind) => (
                <option key={kind.id} value={kind.id}>{t(kind.labelKey)}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-gray-500">{t("timeOff.field.note")}</span>
            <input
              type="text"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              placeholder={t("timeOff.field.notePlaceholder")}
              className="min-h-11 w-full rounded-xl border border-gray-200 px-4 text-base focus:border-accent focus:outline-none"
            />
          </label>
        </div>

        {form.startDate && (
          <p className="mt-3 text-xs text-gray-500">
            {t("timeOff.blocking", { count: nights(form.startDate, form.endDate || form.startDate) })}
            {" — "}
            {range(form.startDate, form.endDate)}
          </p>
        )}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={saving}
          className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-black px-6 font-bold text-white transition disabled:opacity-50 sm:w-auto btn-hover"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
          {t("timeOff.book")}
        </button>
      </div>

      {/* Booked leave */}
      {loading ? (
        <div className="flex justify-center py-8 text-gray-300">
          <Loader2 size={24} className="animate-spin" />
        </div>
      ) : upcoming.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-gray-200 p-8 text-center">
          <p className="text-sm font-medium text-gray-500">{t("timeOff.empty.title")}</p>
          <p className="mt-1 text-xs text-gray-500">{t("timeOff.empty.body")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{t("timeOff.comingUp")}</p>
          {upcoming.map((entry) => {
            const kind = KINDS.find((item) => item.id === entry.kind);
            return (
              <div key={entry.id} className="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-gray-900">{range(entry.startDate, entry.endDate)}</p>
                  <p className="mt-0.5 text-sm text-gray-500">
                    {kind ? t(kind.labelKey) : t("timeOff.kind.fallback")}
                    {" · "}
                    {t("timeOff.days", { count: nights(entry.startDate, entry.endDate) })}
                    {entry.staffName ? ` · ${entry.staffName}` : ""}
                    {entry.note ? ` · ${entry.note}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCancelTarget(entry)}
                  aria-label={t("timeOff.cancelAria")}
                  className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-gray-500 transition hover:bg-red-50 hover:text-red-600"
                >
                  <X size={18} />
                </button>
              </div>
            );
          })}

          {past.length > 0 && (
            <details className="pt-2">
              <summary className="cursor-pointer text-xs font-bold uppercase tracking-wide text-gray-500">
                {t("timeOff.past", { count: past.length })}
              </summary>
              <div className="mt-3 space-y-2">
                {past.map((entry) => (
                  <p key={entry.id} className="text-sm text-gray-500">
                    {range(entry.startDate, entry.endDate)}
                    {entry.staffName ? ` · ${entry.staffName}` : ""}
                  </p>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title={t("timeOff.confirm.title")}
        message={
          cancelTarget
            ? t("timeOff.confirm.message", { range: range(cancelTarget.startDate, cancelTarget.endDate) })
            : ""
        }
        confirmLabel={t("timeOff.confirm.confirmLabel")}
        cancelLabel={t("timeOff.confirm.cancelLabel")}
        onConfirm={() => cancelTarget && void remove(cancelTarget)}
        onCancel={() => setCancelTarget(null)}
      />
    </section>
  );
}
