"use client";

import type { MonthPoint } from "@/lib/overviewMoney";

/**
 * r52: the Overview's "last 6 months" bars - takings per calendar month, ink
 * bars, the current month gold (and "so far"). Plain markup, no chart
 * library, loaded lazily by DashboardOverview (next/dynamic) so it never
 * holds up the day's figures.
 *
 * Accessibility: the bars are decoration for sighted users (aria-hidden); the
 * same figures are a real table for screen readers, with a caption.
 */
export default function OverviewSalesChart({
  months,
  currentKey,
  money,
  compactMoney,
  monthLabel,
  title,
  description,
  soFarLabel,
}: {
  months: MonthPoint[];
  currentKey: string;
  money: (minor: number) => string;
  compactMoney: (minor: number) => string;
  monthLabel: (key: string, long?: boolean) => string;
  title: string;
  description: string;
  soFarLabel: string;
}) {
  const max = Math.max(1, ...months.map((month) => month.earnedMinor));
  return (
    <figure className="m-0">
      <figcaption className="text-sm font-medium text-gray-600">{title}</figcaption>
      <div aria-hidden="true" className="mt-3 grid h-[148px] grid-cols-6 items-end gap-2 sm:gap-4" data-month-bars>
        {months.map((month) => {
          const current = month.key === currentKey;
          const height = month.earnedMinor > 0 ? Math.max(3, Math.round((month.earnedMinor / max) * 100)) : 0;
          return (
            <div key={month.key} className="flex h-full min-w-0 flex-col items-center justify-end">
              <span className="mb-1 max-w-full truncate font-inter text-[11px] font-semibold tabular-nums text-gray-700 sm:text-xs">
                {month.earnedMinor > 0 ? compactMoney(month.earnedMinor) : ""}
              </span>
              <div
                className={`w-full max-w-[44px] rounded-t-[2px] ${current ? "bg-accent" : "bg-ink"}`}
                style={{ height: `${height}%`, minHeight: height === 0 ? 1 : undefined, opacity: height === 0 ? 0.15 : 1 }}
              />
            </div>
          );
        })}
      </div>
      <div aria-hidden="true" className="mt-1.5 grid grid-cols-6 gap-2 border-t border-gray-200 pt-1.5 sm:gap-4">
        {months.map((month) => (
          <span key={month.key} className={`truncate text-center text-[11px] sm:text-xs ${month.key === currentKey ? "font-semibold text-ink" : "text-gray-600"}`}>
            {monthLabel(month.key)}
          </span>
        ))}
      </div>
      {/* sr-only on the wrapper: a table never shrinks to 1px itself and pushed phones sideways. */}
      <div className="sr-only">
      <table>
        <caption>{description}</caption>
        <tbody>
          {months.map((month) => (
            <tr key={month.key}>
              <th scope="row">{monthLabel(month.key, true)}{month.key === currentKey ? ` (${soFarLabel})` : ""}</th>
              <td>{money(month.earnedMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  );
}
