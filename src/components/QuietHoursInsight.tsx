"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CalendarClock, Check, Sparkles, Zap } from "lucide-react";
import { useBusinessContext } from "@/context/BusinessContext";
import { useLocale, useT } from "@/context/LocaleContext";
import { quietDealsMessages, type QuietDealsKey } from "@/lib/i18n/messages/quietDeals";
import { formatTime } from "@/lib/i18n/format";
import { formatHhMm } from "@/lib/availability";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { coveringRule, findQuietHours, mergeQuietRules, type QuietWindow } from "@/lib/quietHours";
import type { Booking } from "@/lib/bookings";
import { MAX_OFF_PEAK_RULES } from "@/lib/offPeakDiscounts";

/**
 * Dashboard Overview card: the business's emptiest opening hours over the next
 * 7 days (opening hours minus existing bookings), with a one-click "Offer X%
 * off these hours" that saves quiet-time rules through the SAME write path the
 * Business Profile editor uses (PATCH /api/account/business-profile with
 * `offPeakDiscounts`), then updates the dashboard context so the editor shows
 * the new rules without a reload.
 */

const PERCENT_OPTIONS = [10, 15, 20, 25, 30];

const LONDON_NOW = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** London wall-clock date and minutes - opening hours and bookings are stored in London time. */
function londonNow(at: number): { todayStr: string; nowMinutes: number } {
  const parts = LONDON_NOW.formatToParts(new Date(at));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    todayStr: `${get("year")}-${get("month")}-${get("day")}`,
    nowMinutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")),
  };
}

export default function QuietHoursInsight({ bookings }: { bookings: Booking[] }) {
  const { publicProfile, setPublicProfile, staff, businessDataLoaded } = useBusinessContext();
  const t = useT(quietDealsMessages);
  const { locale } = useLocale();
  const [percent, setPercent] = useState(15);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const capacity = useMemo(() => Math.max(1, staff.filter((member) => member.status === "Active").length), [staff]);
  const rules = useMemo(() => publicProfile.offPeakDiscounts ?? [], [publicProfile.offPeakDiscounts]);

  // "Now" ticks every 5 minutes so the card does not freeze on the moment the
  // dashboard was opened (past hours drop off, midnight rolls the week on).
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5 * 60_000);
    return () => window.clearInterval(id);
  }, []);

  const result = useMemo(() => {
    const { todayStr, nowMinutes } = londonNow(nowMs);
    return findQuietHours({
      businessHours: publicProfile.hours,
      bookings: bookings.map((b) => ({ dateStr: b.dateStr, time: b.time, durationMins: b.durationMins, status: b.status })),
      todayStr,
      nowMinutes,
      capacity,
    });
  }, [publicProfile.hours, bookings, capacity, nowMs]);

  const rows = useMemo(
    () => result.windows.map((window) => ({ window, covered: coveringRule(window, rules) })),
    [result.windows, rules]
  );
  const uncovered: QuietWindow[] = rows.filter((row) => !row.covered).map((row) => row.window);

  const dayLabel = (dayName: string) => t(`dayLong.${dayName}` as QuietDealsKey);
  const range = (window: QuietWindow) =>
    t("insight.windowRange", {
      start: formatTime(locale, formatHhMm(window.startMinutes)),
      end: formatTime(locale, formatHhMm(window.endMinutes)),
    });

  const offerDiscount = async () => {
    setNotice("");
    setError("");
    if (uncovered.length === 0) return;
    const merged = mergeQuietRules(rules, uncovered, percent, t("insight.ruleLabel"));
    if (!merged) {
      setError(t("insight.tooMany", { max: MAX_OFF_PEAK_RULES }));
      return;
    }
    setSaving(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        setError(t("insight.signIn"));
        return;
      }
      const response = await fetch("/api/account/business-profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(await getAppCheckHeader().catch(() => ({}))),
        },
        // PATCH semantics: only offPeakDiscounts is written, every other
        // profile field is left untouched.
        body: JSON.stringify({ offPeakDiscounts: merged }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setError(typeof body?.error === "string" && body.error ? body.error : t("insight.error"));
        return;
      }
      setPublicProfile((prev) => ({ ...prev, offPeakDiscounts: merged }));
      setNotice(t("insight.saved", { percent }));
    } catch {
      setError(t("insight.error"));
    } finally {
      setSaving(false);
    }
  };

  const shell = (children: ReactNode) => (
    <section
      aria-labelledby="quiet-hours-title"
      className="bg-white p-5 sm:p-6 rounded-2xl shadow-sm border border-gray-100"
    >
      <div className="flex items-start gap-3 mb-4">
        <div className="w-10 h-10 shrink-0 rounded-full bg-cream flex items-center justify-center text-rose">
          <CalendarClock size={20} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h3 id="quiet-hours-title" className="text-xl font-bold font-playfair">{t("insight.title")}</h3>
          <p className="text-sm text-gray-500">{t("insight.subtitle")}</p>
        </div>
      </div>
      {children}
    </section>
  );

  if (!businessDataLoaded) {
    return shell(<p className="text-sm text-gray-500">{t("insight.loading")}</p>);
  }

  if (result.state === "no-hours" || result.windows.length === 0) {
    const noHours = result.state === "no-hours";
    return shell(
      <div className="rounded-xl bg-cream border border-[#e5e5e5] p-5 text-center">
        <Sparkles size={22} className="mx-auto mb-2 text-accent-ink" aria-hidden="true" />
        <p className="font-semibold text-gray-900">{t(noHours ? "insight.empty.noHoursTitle" : "insight.empty.busyTitle")}</p>
        <p className="text-sm text-gray-600 mt-1 max-w-md mx-auto">{t(noHours ? "insight.empty.noHours" : "insight.empty.busy")}</p>
      </div>
    );
  }

  return shell(
    <>
      {result.bookingCount === 0 && <p className="text-sm text-gray-600 mb-4">{t("insight.needBookings")}</p>}

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
        {rows.map(({ window, covered }) => (
          <li
            key={`${window.dateStr}-${window.startMinutes}`}
            className="flex items-center justify-between gap-3 rounded-xl border border-[#e5e5e5] bg-cream px-4 py-3"
          >
            <div className="min-w-0">
              <p className="font-semibold text-gray-900 truncate">{dayLabel(window.dayName)}</p>
              <p className="text-sm text-gray-600">{range(window)}</p>
            </div>
            {covered ? (
              <span className="shrink-0 inline-flex items-center gap-1 rounded bg-rose/10 text-rose text-xs font-semibold px-2.5 py-1">
                <Check size={12} aria-hidden="true" /> {t("insight.covered", { percent: Math.round(Number(covered.discountPercent)) })}
              </span>
            ) : (
              <span className="shrink-0 text-xs font-medium text-gray-500">
                {window.utilisation === 0 ? t("insight.free") : t("insight.quiet", { percent: Math.round(window.utilisation * 100) })}
              </span>
            )}
          </li>
        ))}
      </ul>

      {/* With an empty diary every opening hour is "quiet", so one click
          would discount the whole week, permanently. Only offer it once
          there are bookings to tell quiet hours from busy ones. */}
      {result.bookingCount === 0 ? null : uncovered.length > 0 ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <span>{t("insight.percentLabel")}</span>
            <select
              value={percent}
              onChange={(event) => setPercent(Number(event.target.value))}
              disabled={saving}
              className="min-h-11 bg-gray-50 border border-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-rose"
            >
              {PERCENT_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}%
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={offerDiscount}
            disabled={saving}
            className="min-h-11 w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-rose text-white font-semibold text-sm px-5 py-2.5 rounded-xl transition disabled:opacity-60 btn-hover"
          >
            <Zap size={16} aria-hidden="true" />
            {saving ? t("insight.saving") : t("insight.offer", { percent })}
          </button>
        </div>
      ) : (
        <p className="text-sm text-gray-600">{t("insight.allCovered")}</p>
      )}

      <p className="text-xs text-gray-500 mt-3">{t("insight.recurringNote")}</p>
      <div aria-live="polite">
        {notice && <p className="mt-3 text-sm text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2">{notice}</p>}
        {error && <p className="mt-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</p>}
      </div>
    </>
  );
}
