/**
 * The one query behind GET /api/business/overview. Import-free apart from a
 * type, so tests can run it against a real Postgres (tests/r52-dashboard).
 *
 * Scoped to ONE business ($1, the signed-in owner's id - the same rule as
 * every other business route). Aggregates in SQL; returns a single json row:
 *   periods: { today, week, month, monthToDate, lastMonthPace } -> sums
 *   months:  [{ month: "yyyy-mm", ...sums }] over [historyStart, monthEnd)
 *   firstBookingMs, createdAtMs: for the "enough data" rule
 * Sums: earned (completed + money kept on cancelled/no-show bookings), booked
 * (booked/confirmed), bookings, completed, shop (paid shop orders - the route
 * adds it to earned only when the plan has the shop). See overviewMoney.ts.
 *
 * Money kept on a cancelled or no-show booking = its booking_payments that
 * actually succeeded, minus what was refunded. An unpaid or failed no-show
 * fee therefore adds nothing.
 */

import type { OverviewBounds } from "./overviewMoney.ts";

export const OVERVIEW_SQL = `
with b as (
  select bk.start_ms,
         bk.status,
         coalesce(bk.price_minor, bk.price::bigint * 100) as price_minor,
         case when bk.status in ('cancelled', 'no_show') then coalesce((
           select sum(greatest(p.gross_minor - p.refunded_minor, 0))
             from public.booking_payments p
            where p.booking_id = bk.id
              and p.business_id = $1::uuid
              and p.status in ('succeeded', 'partially_refunded')
         ), 0) else 0 end as kept_minor
    from public.bookings bk
   where bk.business_id = $1::uuid
     and bk.start_ms >= $2::bigint
     and bk.start_ms < $3::bigint
),
o as (
  select (extract(epoch from ord.created_at) * 1000)::bigint as at_ms,
         case when (ord.quote ->> 'totalMinor') ~ '^[0-9]+$' then (ord.quote ->> 'totalMinor')::bigint else 0 end as total_minor
    from public.orders ord
   where ord.business_id = $1::uuid
     and ord.payment_status = 'paid'
     and ord.order_status <> 'cancelled'
     and ord.created_at >= to_timestamp($2::bigint / 1000.0)
     and ord.created_at < to_timestamp($3::bigint / 1000.0)
),
money as (
  select start_ms as at_ms,
         case when status = 'completed' then price_minor else kept_minor end as earned,
         case when status in ('booked', 'confirmed') then price_minor else 0 end as booked,
         case when status in ('booked', 'confirmed', 'completed') then 1 else 0 end as counted,
         case when status = 'completed' then 1 else 0 end as done,
         0::bigint as shop
    from b
  union all
  select at_ms, 0, 0, 0, 0, total_minor from o
),
windows(name, lo, hi) as (
  select * from jsonb_to_recordset($4::jsonb) as w(name text, lo bigint, hi bigint)
),
period_sums as (
  select w.name,
         coalesce(sum(m.earned), 0) as earned,
         coalesce(sum(m.booked), 0) as booked,
         coalesce(sum(m.counted), 0) as bookings,
         coalesce(sum(m.done), 0) as completed,
         coalesce(sum(m.shop), 0) as shop
    from windows w
    left join money m on m.at_ms >= w.lo and m.at_ms < w.hi
   group by w.name
),
month_sums as (
  select to_char(to_timestamp(m.at_ms / 1000.0) at time zone 'Europe/London', 'YYYY-MM') as month,
         sum(m.earned) as earned,
         sum(m.booked) as booked,
         sum(m.counted) as bookings,
         sum(m.done) as completed,
         sum(m.shop) as shop
    from money m
   where m.at_ms >= $5::bigint and m.at_ms < $6::bigint
   group by 1
)
select json_build_object(
  'periods', (select coalesce(json_object_agg(name, json_build_object('earned', earned, 'booked', booked, 'bookings', bookings, 'completed', completed, 'shop', shop)), '{}'::json) from period_sums),
  'months', (select coalesce(json_agg(json_build_object('month', month, 'earned', earned, 'booked', booked, 'bookings', bookings, 'completed', completed, 'shop', shop) order by month), '[]'::json) from month_sums),
  'firstBookingMs', (select min(start_ms) from public.bookings where business_id = $1::uuid),
  'createdAtMs', (select (extract(epoch from created_at) * 1000)::bigint from public.businesses where id = $1::uuid)
) as data
`;

/** The parameters for OVERVIEW_SQL, in order. */
export function overviewSqlParams(businessId: string, bounds: OverviewBounds, windows: [string, number, number][]): unknown[] {
  return [
    businessId,
    bounds.rangeStart,
    bounds.rangeEnd,
    JSON.stringify(windows.map(([name, lo, hi]) => ({ name, lo, hi }))),
    bounds.historyStart,
    bounds.monthEnd,
  ];
}

/** The driver may hand json back parsed or as text. */
export function parseOverviewRow(rows: readonly Record<string, unknown>[]): Record<string, unknown> {
  const value = rows[0]?.data;
  if (typeof value === "string") {
    try { return JSON.parse(value) as Record<string, unknown>; } catch { return {}; }
  }
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}
