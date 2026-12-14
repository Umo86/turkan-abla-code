"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ArrowRight, Check, Copy, TrendingDown, TrendingUp, X } from "lucide-react";
import { useBusinessContext } from "@/context/BusinessContext";
import DiaryReport from "./DiaryReport";
import { useLocale, useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";
import { bookingMessages, type BookingStatusLabelKey } from "@/lib/i18n/messages/booking";
import { businessOverviewMessages } from "@/lib/i18n/messages/businessOverview";
import { mergeMessages, type TFunction } from "@/lib/i18n/t";
import { intlLocale } from "@/lib/i18n/config";
import { formatDayLabel, formatLongDate, formatMoney, formatTime } from "@/lib/i18n/format";
import { getSupabaseUser, getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { subscribeBusinessBookings, updateBookingStatus, Booking, ACTIVE_STATUSES, bookingMinor } from "@/lib/bookings";
import { outcomeAllowedNow } from "@/lib/bookingRules";
import { londonDateOf, type MoneyPeriod, type OverviewSummary } from "@/lib/overviewMoney";
import QuietHoursInsight from "@/components/QuietHoursInsight";
import ConfirmDialog from "@/components/ConfirmDialog";

// r52: the month bars load on their own, after the day's figures (never
// blocking them). The box keeps its height while the code arrives.
const OverviewSalesChart = dynamic(() => import("@/components/OverviewSalesChart"), {
  ssr: false,
  loading: () => <div aria-hidden="true" className="h-[190px] w-full animate-pulse rounded bg-cream motion-reduce:animate-none" />,
});

const messages = mergeMessages(mergeMessages(mergeMessages(commonMessages, bookingMessages), dashboardMessages), businessOverviewMessages);

const DAY = 24 * 60 * 60 * 1000;
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * The business Overview (r52, owner request 6 Dec 2026), in this order on
 * phone and desktop:
 *   1. Today - date, bookings, expected takings (earned / still booked), the
 *      next booking with its action, then today's list.
 *   2. Takings - today, this week (Mon-Sun), this month: expected, with
 *      "earned so far" and "still booked".
 *   3. This month vs last month - only with a full previous month of data;
 *      otherwise one quiet line.
 *   4. `notices` from the page (the one-line plan box, payouts nudge...).
 *   5. Coming up, top services and team, quiet hours - only when they have
 *      something to show (one combined empty line at most).
 * Money comes from GET /api/business/overview (one SQL aggregate, rules in
 * src/lib/overviewMoney.ts); the day's list from the bookings already polled
 * for the calendar, so it never waits for the figures.
 */
export default function DashboardOverview({ onViewAllBookings, onManage, notices }: { onManage?: (booking: Booking) => void; onViewAllBookings?: () => void; notices?: ReactNode }) {
  const { staff, currency, listingLive } = useBusinessContext();
  const t = useT(messages);
  const { locale } = useLocale();
  const money = useCallback((minor: number) => formatMoney(minor, currency), [currency]);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [userId, setUserId] = useState("");
  const [diaryFailed,setDiaryFailed] = useState(false);
  const [summary, setSummary] = useState<(OverviewSummary & { waiting?: { day:string; total:number }[] }) | null>(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const [selected, setSelected] = useState<Booking | null>(null);
  const [confirming, setConfirming] = useState<Booking | null>(null);
  const [marking, setMarking] = useState(false);
  const [actionError, setActionError] = useState("");
  const [reminderNotice, setReminderNotice] = useState("");
  const [reminderError, setReminderError] = useState("");
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // "Now" moves on every minute, so the next booking and the date roll over.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      const user = await getSupabaseUser();
      if (!user?.id || cancelled) return;
      setUserId(user.id);
      unsubscribe = subscribeBusinessBookings(user.id, rows => { if (!cancelled) { setBookings(rows); setDiaryFailed(false); } }, () => { if (!cancelled) setDiaryFailed(true); });
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const loadSummary = useCallback(async () => {
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error("token");
      const response = await fetch("/api/business/overview", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (!response.ok) throw new Error("load");
      const next: OverviewSummary = await response.json();
      if (!next?.month || !next.week || !next.todayPeriod || !Array.isArray(next.months)) {
        throw new Error("incomplete_overview");
      }
      setSummary(next);
      setSummaryFailed(false);
    } catch {
      setSummaryFailed(true);
    }
  }, []);

  // The figures follow the diary: refreshed whenever a booking's status or
  // count changes (the calendar polls every minute).
  const bookingsKey = useMemo(() => (bookings ? bookings.map((b) => `${b.id}:${b.status}`).sort().join(",") : ""), [bookings]);
  useEffect(() => {
    void loadSummary();
  }, [loadSummary, bookingsKey]);

  const today = londonDateOf(now);
  const all = useMemo(() => bookings ?? [], [bookings]);
  const todays = useMemo(
    () => all.filter((b) => b.dateStr === today && b.status !== "cancelled").sort((a, b) => a.start - b.start),
    [all, today]
  );
  const next = useMemo(() => todays.find((b) => ACTIVE_STATUSES.includes(b.status) && b.end > now) ?? null, [todays, now]);
  const later = todays.filter((b) => b !== next);

  const comingUp = useMemo(
    () => all.filter((b) => ACTIVE_STATUSES.includes(b.status) && b.dateStr > today && b.start <= now + 7 * DAY).sort((a, b) => a.start - b.start).slice(0, 5),
    [all, today, now]
  );
  const { topServices, topStaff } = useMemo(() => {
    const cutoff = now - 30 * DAY;
    const done = all.filter((b) => b.status === "completed" && b.start >= cutoff);
    const byService = new Map<string, { name: string; count: number; minor: number }>();
    const byStaff = new Map<string, { name: string; count: number }>();
    for (const b of done) {
      const s = byService.get(b.serviceName) ?? { name: b.serviceName, count: 0, minor: 0 };
      s.count += 1;
      s.minor += bookingMinor(b);
      byService.set(b.serviceName, s);
      if (b.staffId) {
        const m = byStaff.get(b.staffId) ?? { name: b.staffName, count: 0 };
        m.count += 1;
        byStaff.set(b.staffId, m);
      }
    }
    return {
      topServices: [...byService.values()].sort((a, b) => b.minor - a.minor).slice(0, 3),
      // A solo owner is their own whole team - no "top team member" card.
      topStaff: byStaff.size > 1 ? [...byStaff.values()].sort((a, b) => b.count - a.count)[0] : null,
    };
  }, [all, now]);
  const hasWeekAhead = useMemo(() => all.some((b) => ACTIVE_STATUSES.includes(b.status) && b.start > now && b.start <= now + 7 * DAY), [all, now]);

  const bookingLink = typeof window !== "undefined" && userId ? `${window.location.origin}/business/${userId}` : "";
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(bookingLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      /* the link is still visible in the page header icon */
    }
  };

  const markDone = async () => {
    if (!confirming) return;
    setMarking(true);
    setActionError("");
    try {
      await updateBookingStatus(confirming, "completed");
      setBookings((list) => (list ?? []).map((b) => (b.id === confirming.id ? { ...b, status: "completed" } : b)));
      setSelected((current) => (current && current.id === confirming.id ? { ...current, status: "completed" } : current));
      setConfirming(null);
    } catch (error) {
      setActionError(error instanceof Error && error.message ? error.message : t("overview.reminder.failed"));
      setConfirming(null);
    } finally {
      setMarking(false);
    }
  };

  const sendReminder = async (booking: Booking) => {
    setReminderNotice("");
    setReminderError("");
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        setReminderError(t("overview.reminder.signIn"));
        return;
      }
      const res = await fetch("/api/send-reminder", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ bookingId: booking.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) setReminderNotice(t("overview.reminder.sent"));
      else setReminderError(t("overview.reminder.failed"));
    } catch {
      setReminderError(t("overview.reminder.failed"));
    }
  };

  const canMarkDone = (b: Booking) => ACTIVE_STATUSES.includes(b.status) && outcomeAllowedNow("completed", b.start, now);
  const dateLabel = formatLongDate(locale, new Date(`${today}T12:00:00Z`));
  const monthLabel = useCallback(
    (key: string, long = false) => new Intl.DateTimeFormat(intlLocale(locale), long ? { month: "long", year: "numeric", timeZone: "UTC" } : { month: "short", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`)),
    [locale]
  );
  const compactMoney = useCallback((minor: number) => {
    try {
      return new Intl.NumberFormat(intlLocale(locale), { style: "currency", currency, notation: "compact", maximumFractionDigits: minor >= 100000 ? 1 : 0 }).format(minor / 100);
    } catch {
      return money(minor);
    }
  }, [locale, currency, money]);

  // Nothing booked or earned this week or month: one calm line, not rows of zeros.
  const noMoney = Boolean(summary && summary.month.expectedMinor === 0 && summary.week.expectedMinor === 0 && summary.todayPeriod.expectedMinor === 0);
  const quietDay = noMoney && bookings !== null && todays.length === 0;
  const showMore = comingUp.length > 0 || topServices.length > 0 || hasWeekAhead;

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      {diaryFailed && <p role="alert">{locale === "tr" ? "Takvim güncellenemedi. Sayfayı yenileyin." : "The diary couldn’t refresh. Reload before relying on availability."}</p>}
      {bookings && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={locale === "tr" ? "Bugün" : "Today"}>
        {[
          [locale === "tr" ? "Bugün" : "Today’s visits", todays.filter(b => b.status !== "no_show").length],
          [locale === "tr" ? "Kalan" : "Still to come", todays.filter(b => ACTIVE_STATUSES.includes(b.status) && b.start > now).length],
          [locale === "tr" ? "Tamamlanan" : "Completed", todays.filter(b => b.status === "completed").length],
          [locale === "tr" ? "Bekleyen ödeme" : "Pending payments", todays.filter(b => b.paymentStatus === "pending").length],
        ].map(([label,value]) => <div key={label} className="rounded-xl border border-stone-200 bg-white px-4 py-3">
          <p className="text-xs font-medium text-stone-600">{label}</p><strong className="text-2xl tabular-nums">{value}</strong>
        </div>)}
      </div>}
      {/* 1. Today */}
      <section aria-labelledby="ov-today" className="card-soft p-4 sm:p-6" data-overview="today">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="ov-today" className="font-playfair text-2xl">{t("today.title")}</h2>
          <p className="text-sm text-gray-600">{dateLabel}</p>
        </div>

        <div className={`mt-4 grid gap-4 md:gap-6 ${quietDay ? "" : "md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]"}`}>
          {!quietDay && <div className="min-w-0">
            <p className="font-inter text-sm font-medium text-gray-600">{t("today.expected")}</p>
            {summary ? (
              <>
                <p className="mt-1 font-inter text-[2rem] font-semibold leading-none tabular-nums">{money(summary.todayPeriod.expectedMinor)}</p>
                <p className="mt-2 text-sm text-gray-600 tabular-nums">
                  {t("today.count", { count: summary.todayPeriod.bookings })} · {t("money.split", { earned: money(summary.todayPeriod.earnedMinor), booked: money(summary.todayPeriod.bookedMinor) })}
                </p>
              </>
            ) : summaryFailed ? (
              <p className="mt-1 text-sm text-gray-700">{t("money.loadFailed")}</p>
            ) : (
              <div role="status" aria-label={t("money.loading")} className="mt-1 space-y-2">
                <div className="h-8 w-36 animate-pulse rounded bg-cream motion-reduce:animate-none" />
                <div className="h-4 w-56 max-w-full animate-pulse rounded bg-cream motion-reduce:animate-none" />
              </div>
            )}
          </div>}

          <div className={`min-w-0 ${quietDay ? "" : "md:border-l md:border-gray-200 md:pl-6"}`}>
            {bookings === null ? (
              <div role="status" aria-label={t("today.loadingBookings")} className="h-[76px] animate-pulse rounded bg-cream motion-reduce:animate-none" />
            ) : next ? (
              <div data-next-booking>
                <p className="font-inter text-sm font-medium text-gray-600">{next.start <= now ? t("today.now") : t("today.next")}</p>
                <p className="mt-1 truncate text-lg font-semibold text-ink">
                  <span className="tabular-nums">{formatTime(locale, next.time)}</span> · {firstName(next.customerName)}
                </p>
                <p className="truncate text-sm text-gray-600">{next.staffName ? t("today.nextWith", { service: next.serviceName, staff: next.staffName }) : next.serviceName}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {canMarkDone(next) && (
                    <button type="button" onClick={() => setConfirming(next)} className="btn-primary min-h-[44px] px-4 text-sm">
                      <Check size={16} aria-hidden="true" /> {t("today.markDone")}
                    </button>
                  )}
                  <button type="button" onClick={() => setSelected(next)} className="btn-outline min-h-[44px] px-4 text-sm">{t("today.view")}</button>
                </div>
              </div>
            ) : todays.length > 0 ? (
              <p className="text-sm text-gray-700 md:pt-6">{t("today.done")}</p>
            ) : (
              <div className={quietDay ? "" : "md:pt-1"}>
                <p className="text-sm text-gray-700">{listingLive ? t("today.empty") : t("today.emptyNotLive")}</p>
                {listingLive && bookingLink ? (
                  <button type="button" onClick={() => void copyLink()} className="btn-outline mt-3 min-h-[44px] px-4 text-sm">
                    {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} {copied ? t("today.copied") : t("today.copyLink")}
                  </button>
                ) : (
                  <button type="button" onClick={onViewAllBookings} className="btn-outline mt-3 min-h-[44px] px-4 text-sm">{t("today.openCalendar")}</button>
                )}
                <span role="status" className="sr-only">{copied ? t("today.copied") : ""}</span>
              </div>
            )}
          </div>
        </div>

        {actionError && <p role="alert" className="mt-4 rounded bg-red-50 p-3 text-sm text-red-700">{actionError}</p>}

        {later.length > 0 && (
          <div className="mt-5 border-t border-gray-200 pt-4">
            <h3 className="font-inter text-sm font-medium text-gray-600">{t("today.list")}</h3>
            <ul className="mt-2 divide-y divide-gray-100">
              {later.map((b) => {
                const past = b.status === "completed" || b.status === "no_show";
                return (
                  <li key={b.id} className="flex items-center gap-3 py-1">
                    <button
                      type="button"
                      onClick={() => setSelected(b)}
                      className={`flex min-h-[48px] min-w-0 flex-1 items-center gap-3 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${past ? "text-gray-500" : "text-ink"}`}
                    >
                      <span className="w-12 shrink-0 font-inter text-sm font-semibold tabular-nums">{formatTime(locale, b.time)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{firstName(b.customerName)} · {b.serviceName}</span>
                        {b.staffName && <span className="block truncate text-xs text-gray-500">{b.staffName}</span>}
                      </span>
                      {b.status !== "booked" && b.status !== "confirmed" ? (
                        <span className="shrink-0 rounded border border-gray-200 px-2 py-0.5 text-xs text-gray-600">{t(`status.${b.status}` as BookingStatusLabelKey)}</span>
                      ) : (
                        <span className="shrink-0 font-inter text-sm tabular-nums text-gray-700">{money(bookingMinor(b))}</span>
                      )}
                    </button>
                    {canMarkDone(b) && (
                      <button type="button" onClick={() => setConfirming(b)} aria-label={`${t("today.markDone")}: ${firstName(b.customerName)}, ${formatTime(locale, b.time)}`} className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded border border-gray-300 text-ink hover:border-ink">
                        <Check size={16} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      {/* 2. Takings */}
      {bookings && <DiaryReport rows={all} currency={currency} today={today} waiting={summary?.waiting} />}
      <section aria-labelledby="ov-money" data-overview="money">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="ov-money" className="font-playfair text-2xl">{t("money.title")}</h2>
        </div>
        {summaryFailed && !summary ? (
          <div role="alert" className="card-soft mt-3 flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-gray-800">
            <span>{t("money.loadFailed")}</span>
            <button type="button" onClick={() => { setSummaryFailed(false); void loadSummary(); }} className="btn-outline min-h-[44px] px-4 text-sm">{t("money.retry")}</button>
          </div>
        ) : noMoney ? (
          <p className="card-soft mt-3 p-4 text-sm text-gray-600">{t("money.none")}</p>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
              <MoneyCard label={t("money.today")} period={summary?.todayPeriod} money={money} t={t} wide />
              <MoneyCard label={t("money.week")} period={summary?.week} money={money} t={t} />
              <MoneyCard label={t("money.month")} period={summary?.month} money={money} t={t} />
            </div>
            {summary && summary.shopIncluded && summary.month.shopMinor > 0 && (
              <p className="mt-2 text-sm text-gray-600">{t("money.shop", { amount: money(summary.month.shopMinor) })} ({t("money.month").toLowerCase()})</p>
            )}
            <p className="mt-2 text-xs text-gray-500">{t("money.help")}</p>
          </>
        )}
      </section>

      {/* 3. This month vs last month */}
      {summary && !noMoney && (
        <section aria-labelledby="ov-compare" className="card-soft p-4 sm:p-6" data-overview="compare">
          <h2 id="ov-compare" className="font-playfair text-2xl">{t("compare.title")}</h2>
          {!summary.enoughData || !summary.comparison ? (
            <p className="mt-2 text-sm text-gray-600">{t("compare.notEnough")}</p>
          ) : (
            <Comparison summary={summary} money={money} compactMoney={compactMoney} monthLabel={monthLabel} t={t} />
          )}
        </section>
      )}

      {notices}

      {/* 5. The rest, only when there is something in it */}
      {showMore && (
        <div className="grid gap-6 lg:grid-cols-2" data-overview="more">
          {comingUp.length > 0 && (
            <section aria-labelledby="ov-coming" className="card-soft min-w-0 p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <h2 id="ov-coming" className="font-playfair text-xl">{t("more.comingUp")}</h2>
                <button type="button" onClick={onViewAllBookings} className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold underline underline-offset-4">
                  {t("more.calendar")} <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
              {reminderError && <p role="alert" className="mt-2 rounded bg-red-50 p-3 text-sm text-red-700">{reminderError}</p>}
              {reminderNotice && <p role="status" className="mt-2 rounded bg-green-50 p-3 text-sm text-green-800">{reminderNotice}</p>}
              <ul className="mt-2 divide-y divide-gray-100">
                {comingUp.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 py-1">
                    <button type="button" onClick={() => setSelected(b)} className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink">
                      <span className="w-[4.5rem] shrink-0 text-xs font-semibold tabular-nums text-gray-700">{formatDayLabel(locale, new Date(`${b.dateStr}T12:00:00Z`))}<br />{formatTime(locale, b.time)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm">{firstName(b.customerName)} · {b.serviceName}</span>
                    </button>
                    {b.customerId && (
                      <button type="button" onClick={() => void sendReminder(b)} className="min-h-[44px] shrink-0 px-1 text-xs font-semibold text-gray-700 underline underline-offset-2">{t("more.reminder")}</button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {topServices.length > 0 && (
            <section aria-labelledby="ov-top" className="card-soft min-w-0 p-4 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h2 id="ov-top" className="font-playfair text-xl">{t("more.topServices")}</h2>
                <span className="text-xs text-gray-500">{t("more.top")}</span>
              </div>
              <ol className="mt-3 space-y-2">
                {topServices.map((s) => (
                  <li key={s.name} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{s.name} <span className="text-gray-500">· {s.count}</span></span>
                    <span className="shrink-0 font-inter font-semibold tabular-nums">{money(s.minor)}</span>
                  </li>
                ))}
              </ol>
              {topStaff && staff.length > 0 && (
                <p className="mt-4 border-t border-gray-100 pt-3 text-sm text-gray-700">
                  {t("more.topTeam")}: <span className="font-semibold text-ink">{topStaff.name}</span> · {t("overview.performers.bookingCount", { count: topStaff.count })}
                </p>
              )}
            </section>
          )}
          {hasWeekAhead && (
            <div className="min-w-0 lg:col-span-2">
              <QuietHoursInsight bookings={all} />
            </div>
          )}
        </div>
      )}

      {selected && (
        <BookingDialog
          booking={selected}
          onClose={() => setSelected(null)}
          onMarkDone={canMarkDone(selected) ? () => setConfirming(selected) : undefined}
          onOpenCalendar={() => { setSelected(null); if (onManage) onManage(selected); else onViewAllBookings?.(); }}
          money={money}
          t={t}
          locale={locale}
        />
      )}
      <ConfirmDialog
        open={confirming !== null}
        title={t("calendar.confirmCompleted.title")}
        message={confirming ? t("calendar.confirmCompleted.body", { name: firstName(confirming.customerName), service: confirming.serviceName }) : ""}
        confirmLabel={t("calendar.markCompleted")}
        busy={marking}
        onConfirm={() => void markDone()}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}

type T = TFunction<(typeof messages)["en"]>;

function MoneyCard({ label, period, money, t, wide = false }: { label: string; period?: MoneyPeriod; money: (minor: number) => string; t: T; wide?: boolean }) {
  return (
    <div className={`card-soft min-w-0 px-4 py-4 md:px-5 ${wide ? "col-span-2 md:col-span-1" : ""}`}>
      <h3 className="font-inter text-sm font-medium text-gray-600">{label}</h3>
      {period ? (
        <>
          <p className="mt-1.5 whitespace-nowrap font-inter text-[clamp(1.25rem,5.4vw,1.75rem)] font-semibold leading-none tabular-nums">{money(period.expectedMinor)}</p>
          <p className="mt-2 text-xs leading-snug text-gray-600 tabular-nums">
            <span className="block">{t("money.earned", { amount: money(period.earnedMinor) })}</span>
            <span className="block">{t("money.booked", { amount: money(period.bookedMinor) })}</span>
          </p>
        </>
      ) : (
        <div aria-hidden="true" className="mt-1.5 space-y-2">
          <div className="h-7 w-24 animate-pulse rounded bg-cream motion-reduce:animate-none" />
          <div className="h-3 w-28 animate-pulse rounded bg-cream motion-reduce:animate-none" />
        </div>
      )}
    </div>
  );
}

function Comparison({ summary, money, compactMoney, monthLabel, t }: { summary: OverviewSummary; money: (minor: number) => string; compactMoney: (minor: number) => string; monthLabel: (key: string, long?: boolean) => string; t: T }) {
  const c = summary.comparison!;
  const pct = (value: number | null) => (value === null ? "" : ` (${value > 0 ? "+" : ""}${value}%)`);
  const diffText = c.lastMonthMinor === 0
    ? t("compare.noLast")
    : c.diffMinor > 0
      ? t("compare.up", { amount: money(c.diffMinor) }) + pct(c.percent)
      : c.diffMinor < 0
        ? t("compare.down", { amount: money(-c.diffMinor) }) + pct(c.percent)
        : t("compare.same");
  const Icon = c.diffMinor > 0 ? TrendingUp : c.diffMinor < 0 ? TrendingDown : null;
  return (
    <>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <div className="min-w-0">
          <p className="text-sm text-gray-600">{t("compare.thisMonth")}</p>
          <p className="mt-1 font-inter text-xl font-semibold tabular-nums sm:text-2xl">{money(c.thisMonthMinor)}</p>
        </div>
        <div className="min-w-0">
          <p className="text-sm text-gray-600">{t("compare.lastMonth")}</p>
          <p className="mt-1 font-inter text-xl font-semibold tabular-nums sm:text-2xl">{money(c.lastMonthMinor)}</p>
        </div>
      </div>
      <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-ink">
        {Icon && <Icon size={16} aria-hidden="true" />} <span>{diffText}</span>
      </p>
      <p className="mt-1 text-sm text-gray-600">{t("compare.pace", { count: c.days, this: money(c.paceThisMinor), last: money(c.paceLastMinor) })}</p>
      <div className="mt-5">
        <OverviewSalesChart
          months={summary.months}
          currentKey={summary.months[summary.months.length - 1]?.key ?? ""}
          money={money}
          compactMoney={compactMoney}
          monthLabel={monthLabel}
          title={t("compare.chartTitle")}
          description={t("compare.chartLabel")}
          soFarLabel={t("compare.soFar")}
        />
      </div>
    </>
  );
}

function BookingDialog({ booking, onClose, onMarkDone, onOpenCalendar, money, t, locale }: { booking: Booking; onClose: () => void; onMarkDone?: () => void; onOpenCalendar: () => void; money: (minor: number) => string; t: T; locale: "en" | "tr" }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); previous?.focus?.(); };
  }, [onClose]);
  const row = (label: string, value: string) => (
    <div className="min-w-0">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="mt-0.5 break-words font-medium">{value}</dd>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()} className="w-full max-w-lg rounded-t-lg border border-gray-200 bg-white p-5 sm:rounded-lg sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-playfair text-2xl">{t("modal.title")}</h2>
            <p className="truncate text-sm text-gray-600">{booking.customerName}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t("action.close")} className="-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-gray-600 hover:text-ink">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
          {row(t("overview.modal.time"), `${formatDayLabel(locale, new Date(`${booking.dateStr}T12:00:00Z`))}, ${formatTime(locale, booking.time)} (${t("overview.duration", { minutes: booking.durationMins })})`)}
          {row(t("overview.modal.status"), t(`status.${booking.status}` as BookingStatusLabelKey))}
          {row(t("overview.modal.service"), booking.serviceName)}
          {row(t("overview.modal.staff"), booking.staffName || "-")}
          {row(t("modal.price"), money(bookingMinor(booking)))}
          {(booking.customerPhone || booking.customerEmail) && row(t("overview.modal.contact"), [booking.customerPhone, booking.customerEmail].filter(Boolean).join(" · "))}
        </dl>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {onMarkDone && (
            <button type="button" onClick={onMarkDone} className="btn-primary min-h-[48px] flex-1 text-sm">
              <Check size={16} aria-hidden="true" /> {t("calendar.markCompleted")}
            </button>
          )}
          <button type="button" onClick={onOpenCalendar} className="btn-outline min-h-[48px] flex-1 text-sm">{t("overview.modal.manage")}</button>
        </div>
      </div>
    </div>
  );
}
