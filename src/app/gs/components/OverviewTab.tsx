"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useLocale, useT } from "@/context/LocaleContext";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { adminStatsMessages } from "@/lib/i18n/messages/adminStats";
import { mergeMessages } from "@/lib/i18n/t";
import { intlLocale } from "@/lib/i18n/config";
import { formatDayLabel, formatMoney, formatMoneyGbp, formatNumber } from "@/lib/i18n/format";
import { LEGACY_TR_MEMBERSHIP_MONTHLY_MINOR } from "@/lib/billingCatalogue";
import { adminHeaders, AdminStats, AdminStatsRange, AdminStatsTotals } from "../adminClient";

const messages = mergeMessages(adminMessages, adminStatsMessages);
type MessageKey = keyof typeof messages.en;

const CARD_LABELS: { key: keyof AdminStatsTotals; labelKey: MessageKey }[] = [
  { key: "customers", labelKey: "overview.card.customers" },
  { key: "businesses", labelKey: "overview.card.businesses" },
  { key: "staff", labelKey: "overview.card.staff" },
  { key: "publishedBusinesses", labelKey: "overview.card.publishedBusinesses" },
  { key: "bookings", labelKey: "overview.card.bookings" },
  { key: "activeGiftCards", labelKey: "overview.card.activeGiftCards" },
  { key: "offers", labelKey: "overview.card.offers" },
];

const RANGE_OPTIONS: { value: AdminStatsRange; labelKey: MessageKey }[] = [
  { value: "7d", labelKey: "stats.range.7d" },
  { value: "30d", labelKey: "stats.range.30d" },
  { value: "90d", labelKey: "stats.range.90d" },
  { value: "12m", labelKey: "stats.range.12m" },
];

const PLAN_KEYS = ["free", "small", "big"] as const;
const PLAN_LABEL_KEYS: Record<(typeof PLAN_KEYS)[number], MessageKey> = {
  free: "stats.plan.free",
  small: "stats.plan.small",
  big: "stats.plan.big",
};
const PLAN_BAR_COLORS: Record<(typeof PLAN_KEYS)[number], string> = {
  free: "bg-gray-400",
  small: "bg-accent/100",
  big: "bg-amber-500",
};

const AXIS_TICK = { fontSize: 12, fill: "#9ca3af" } as const;
const TOOLTIP_STYLE = {
  borderRadius: "12px",
  border: "none",
  boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
} as const;

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: color }}></div>
      <span className="text-xs text-gray-500 font-medium uppercase tracking-wider">{label}</span>
    </div>
  );
}

export default function OverviewTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [range, setRange] = useState<AdminStatsRange>("30d");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  // Booking money is per currency (GBP business vs EUR business) and is never
  // added across currencies, so the revenue views show one at a time.
  const [currency, setCurrency] = useState<"GBP" | "EUR">("GBP");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/admin/stats?range=${range}`, {
          headers: await adminHeaders(idToken),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || t("overview.loadFailed"));
        if (!cancelled) setStats(result);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : t("overview.loadFailed"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken, range]);

  // Bucket keys are London wall-clock dates ("2026-08-01") or months
  // ("2026-08"); parsed at UTC noon purely for LABELLING, so no client
  // timezone can pull the label onto a neighbouring day.
  const labelOf = useMemo(() => {
    const monthFormat = new Intl.DateTimeFormat(intlLocale(locale), { month: "short", year: "2-digit" });
    return (key: string, buckets: "day" | "month") => {
      const [year, month, day] = key.split("-").map(Number);
      if (buckets === "month") return monthFormat.format(new Date(Date.UTC(year, month - 1, 1, 12)));
      return formatDayLabel(locale, new Date(Date.UTC(year, month - 1, day, 12)));
    };
  }, [locale]);

  const buckets = stats?.range.buckets ?? "day";
  const bookingsData = useMemo(
    () => (stats ? stats.series.bookings.map((row) => ({ ...row, name: labelOf(row.key, buckets) })) : []),
    [stats, labelOf, buckets]
  );
  const revenueData = useMemo(
    () =>
      stats
        ? (stats.breakdowns.revenueByCurrency?.[currency]?.series ?? (currency === "GBP" ? stats.series.revenue : [])).map((row) => ({
            name: labelOf(row.key, buckets),
            gross: row.grossMinor / 100,
            commission: row.commissionMinor / 100,
          }))
        : [],
    [stats, labelOf, buckets, currency]
  );
  const revenueByPlan = stats?.breakdowns.revenueByCurrency?.[currency]?.byPlan ?? (currency === "GBP" ? stats?.breakdowns.revenueByPlan : undefined);
  const currencySymbol = currency === "EUR" ? "€" : "£";
  const signupsData = useMemo(
    () => (stats ? stats.series.signups.map((row) => ({ ...row, name: labelOf(row.key, buckets) })) : []),
    [stats, labelOf, buckets]
  );
  const smsData = useMemo(
    () => (stats ? stats.series.smsSent.map((row) => ({ ...row, name: labelOf(row.key, buckets) })) : []),
    [stats, labelOf, buckets]
  );
  const channelData = useMemo(
    () =>
      stats
        ? [
            { name: t("stats.channel.marketplace"), value: stats.breakdowns.bookingsByChannel.marketplace },
            { name: t("stats.channel.widget"), value: stats.breakdowns.bookingsByChannel.widget },
            { name: t("stats.channel.direct"), value: stats.breakdowns.bookingsByChannel.direct },
          ]
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stats, locale]
  );

  // recharts `interval` thins ticks: 0 shows all, n skips n between shown.
  const tickInterval = bookingsData.length > 12 ? Math.ceil(bookingsData.length / 12) : 0;
  const planTotal = stats
    ? stats.planDistribution.free + stats.planDistribution.small + stats.planDistribution.big
    : 0;

  const moneyTooltip = (value: unknown) => [formatMoney(Math.round(Number(value) * 100), currency), undefined] as [string, undefined];
  const currencyToggle = (
    <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-xs font-semibold">
      {(["GBP", "EUR"] as const).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setCurrency(code)}
          className={`px-3 py-1 ${currency === code ? "bg-black text-white" : "bg-white text-gray-600"}`}
        >
          {code}
        </button>
      ))}
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("overview.title")}</h1>
        <label className="flex items-center gap-2 text-sm text-gray-500">
          {t("stats.range.label")}
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as AdminStatsRange)}
            className="bg-white border border-gray-200 text-sm text-gray-900 rounded-lg px-3 py-1.5 focus:outline-none focus:border-accent"
          >
            {RANGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.labelKey)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}
      {loading && !stats ? (
        <p className="text-sm text-gray-500">{t("overview.loading")}</p>
      ) : stats ? (
        <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
          {/* The seven head-counts, unchanged. */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            {CARD_LABELS.map(({ key, labelKey }) => (
              <div key={key} className="bg-white rounded-2xl p-6 shadow-sm">
                <p className="text-sm text-gray-500">{t(labelKey)}</p>
                <p className="text-3xl font-bold text-gray-900 mt-2">{formatNumber(locale, stats.totals[key])}</p>
              </div>
            ))}
          </div>

          {/* Plan mix + MRR estimate */}
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 mb-6">
            {PLAN_KEYS.map((plan) => {
              const value = stats.planDistribution[plan];
              const percent = planTotal > 0 ? Math.round((value / planTotal) * 100) : 0;
              return (
                <div key={plan} className="bg-white rounded-2xl p-6 shadow-sm">
                  <p className="text-sm text-gray-500">{t(PLAN_LABEL_KEYS[plan])}</p>
                  <div className="flex items-baseline justify-between mt-2">
                    <p className="text-3xl font-bold text-gray-900">{formatNumber(locale, value)}</p>
                    <span className="text-sm text-gray-500">{t("stats.planMix.share", { percent })}</span>
                  </div>
                  <div className="mt-3 h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${PLAN_BAR_COLORS[plan]}`} style={{ width: `${percent}%` }}></div>
                  </div>
                </div>
              );
            })}
            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">{t("stats.mrr.title")}</p>
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                  {t("stats.mrr.estimate")}
                </span>
              </div>
              <p className="text-3xl font-bold text-gray-900 mt-2">{formatMoneyGbp(stats.mrrProxyMinor)}</p>
              <p className="text-xs text-gray-500 mt-2">{t("stats.mrr.note")}</p>
              {(stats.trMembers ?? 0) > 0 && (
                <p className="text-xs text-gray-500 mt-1">{t("stats.mrr.trMembers", { count: stats.trMembers ?? 0, price: formatNumber(locale, LEGACY_TR_MEMBERSHIP_MONTHLY_MINOR / 100) })}</p>
              )}
            </div>
          </div>

          {/* Bookings + revenue charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <h3 className="text-lg font-bold text-gray-900 mb-4">{t("stats.chart.bookings")}</h3>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={bookingsData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gsCompleted" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gsCancelled" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={AXIS_TICK} dy={10} interval={tickInterval} />
                    <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} allowDecimals={false} />
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Area type="monotone" dataKey="count" name={t("stats.legend.total")} stroke="#9ca3af" strokeWidth={2} fillOpacity={0} />
                    <Area type="monotone" dataKey="completed" name={t("stats.legend.completed")} stroke="#10b981" strokeWidth={3} fillOpacity={1} fill="url(#gsCompleted)" />
                    <Area type="monotone" dataKey="cancelled" name={t("stats.legend.cancelled")} stroke="#ef4444" strokeWidth={3} fillOpacity={1} fill="url(#gsCancelled)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="flex gap-6 mt-4 justify-center">
                <LegendDot color="#9ca3af" label={t("stats.legend.total")} />
                <LegendDot color="#10b981" label={t("stats.legend.completed")} />
                <LegendDot color="#ef4444" label={t("stats.legend.cancelled")} />
              </div>
            </div>

            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h3 className="text-lg font-bold text-gray-900">{t("stats.chart.revenue")}</h3>
                {currencyToggle}
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={revenueData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gsGross" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0a0a0a" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#0a0a0a" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gsCommission" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={AXIS_TICK} dy={10} interval={tickInterval} />
                    <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={(val) => `${currencySymbol}${val}`} />
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} formatter={moneyTooltip} />
                    <Area type="monotone" dataKey="gross" name={t("stats.legend.gross")} stroke="#0a0a0a" strokeWidth={3} fillOpacity={1} fill="url(#gsGross)" />
                    <Area type="monotone" dataKey="commission" name={t("stats.legend.commission")} stroke="#f59e0b" strokeWidth={3} fillOpacity={1} fill="url(#gsCommission)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="flex gap-6 mt-4 justify-center">
                <LegendDot color="#0a0a0a" label={t("stats.legend.gross")} />
                <LegendDot color="#f59e0b" label={t("stats.legend.commission")} />
              </div>
            </div>
          </div>

          {/* Sign-ups + SMS charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <h3 className="text-lg font-bold text-gray-900 mb-4">{t("stats.chart.signups")}</h3>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={signupsData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gsCustomers" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gsBusinesses" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ec4899" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#ec4899" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={AXIS_TICK} dy={10} interval={tickInterval} />
                    <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} allowDecimals={false} />
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Area type="monotone" dataKey="customers" name={t("stats.legend.customers")} stroke="#3b82f6" strokeWidth={3} fillOpacity={1} fill="url(#gsCustomers)" />
                    <Area type="monotone" dataKey="businesses" name={t("stats.legend.businesses")} stroke="#ec4899" strokeWidth={3} fillOpacity={1} fill="url(#gsBusinesses)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="flex gap-6 mt-4 justify-center">
                <LegendDot color="#3b82f6" label={t("stats.legend.customers")} />
                <LegendDot color="#ec4899" label={t("stats.legend.businesses")} />
              </div>
            </div>

            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <h3 className="text-lg font-bold text-gray-900 mb-4">{t("stats.chart.sms")}</h3>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={smsData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gsAllowance" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#14b8a6" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gsCredit" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f97316" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#f97316" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={AXIS_TICK} dy={10} interval={tickInterval} />
                    <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} allowDecimals={false} />
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Area type="monotone" dataKey="allowance" name={t("stats.legend.allowance")} stroke="#14b8a6" strokeWidth={3} fillOpacity={1} fill="url(#gsAllowance)" />
                    <Area type="monotone" dataKey="credit" name={t("stats.legend.credit")} stroke="#f97316" strokeWidth={3} fillOpacity={1} fill="url(#gsCredit)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="flex gap-6 mt-4 justify-center">
                <LegendDot color="#14b8a6" label={t("stats.legend.allowance")} />
                <LegendDot color="#f97316" label={t("stats.legend.credit")} />
              </div>
            </div>
          </div>

          {/* Breakdowns: revenue by plan, channels, top businesses */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h3 className="text-lg font-bold text-gray-900">{t("stats.revenueByPlan.title")}</h3>
                {currencyToggle}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b border-gray-100">
                      <th className="py-2 pr-4 font-medium">{t("stats.revenueByPlan.plan")}</th>
                      <th className="py-2 pr-4 font-medium text-right">{t("stats.revenueByPlan.payments")}</th>
                      <th className="py-2 pr-4 font-medium text-right">{t("stats.revenueByPlan.gross")}</th>
                      <th className="py-2 pr-4 font-medium text-right">{t("stats.revenueByPlan.commission")}</th>
                      <th className="py-2 font-medium text-right">{t("stats.revenueByPlan.refunded")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PLAN_KEYS.map((plan) => {
                      const row = revenueByPlan?.[plan] ?? { grossMinor: 0, commissionMinor: 0, refundedMinor: 0, payments: 0 };
                      return (
                        <tr key={plan} className="border-b border-gray-50 last:border-0">
                          <td className="py-2 pr-4 text-gray-900 font-medium">{t(PLAN_LABEL_KEYS[plan])}</td>
                          <td className="py-2 pr-4 text-right text-gray-700">{formatNumber(locale, row.payments)}</td>
                          <td className="py-2 pr-4 text-right text-gray-900 font-medium">{formatMoney(row.grossMinor, currency)}</td>
                          <td className="py-2 pr-4 text-right text-gray-700">{formatMoney(row.commissionMinor, currency)}</td>
                          <td className="py-2 text-right text-gray-700">{formatMoney(row.refundedMinor, currency)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <h3 className="text-lg font-bold text-gray-900 mt-6 mb-4">{t("stats.channel.title")}</h3>
              <div className="h-[180px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={channelData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={AXIS_TICK} dy={10} />
                    <YAxis axisLine={false} tickLine={false} tick={AXIS_TICK} allowDecimals={false} />
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "#f9fafb" }} />
                    <Bar dataKey="value" name={t("stats.chart.bookings")} fill="#0a0a0a" radius={[6, 6, 0, 0]} maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-6 shadow-sm">
              <h3 className="text-lg font-bold text-gray-900 mb-4">{t("stats.top.title")}</h3>
              {stats.topBusinesses.length === 0 ? (
                <p className="text-sm text-gray-500">{t("stats.empty")}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gray-500 border-b border-gray-100">
                        <th className="py-2 pr-4 font-medium">#</th>
                        <th className="py-2 pr-4 font-medium">{t("stats.top.business")}</th>
                        <th className="py-2 pr-4 font-medium text-right">{t("stats.top.bookings")}</th>
                        <th className="py-2 font-medium text-right">{t("stats.top.gross")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.topBusinesses.map((business, index) => (
                        <tr key={business.businessId} className="border-b border-gray-50 last:border-0">
                          <td className="py-2 pr-4 text-gray-500">{index + 1}</td>
                          <td className="py-2 pr-4 text-gray-900 font-medium">{business.name}</td>
                          <td className="py-2 pr-4 text-right text-gray-700">{formatNumber(locale, business.bookings)}</td>
                          <td className="py-2 text-right text-gray-900 font-medium">{formatMoney(business.grossMinor, business.currency || "GBP")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
