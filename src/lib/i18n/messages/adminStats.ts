/**
 * The admin statistics dashboard - the charts, breakdowns and range picker on
 * the /gs Overview tab. A separate namespace from admin.ts so the dashboard
 * can grow without crowding the console's general vocabulary; OverviewTab
 * merges the two with mergeMessages.
 *
 * Read the style rules in ../t.ts before adding a Turkish value. Plan names
 * are the {freePlan}/{smallPlan}/{bigPlan} tokens (PLAN_NAMES in plans.ts),
 * filled in per locale by the translation runtime.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- range picker
  "stats.range.label": "Range",
  "stats.range.7d": "Last 7 days",
  "stats.range.30d": "Last 30 days",
  "stats.range.90d": "Last 90 days",
  "stats.range.12m": "Last 12 months",

  // ---- chart titles
  "stats.chart.bookings": "Bookings",
  "stats.chart.revenue": "Revenue",
  "stats.chart.signups": "Sign-ups",
  "stats.chart.sms": "SMS reminders",

  // ---- series legends
  "stats.legend.total": "Total",
  "stats.legend.completed": "Completed",
  "stats.legend.cancelled": "Cancelled",
  "stats.legend.gross": "Gross",
  "stats.legend.commission": "Commission",
  "stats.legend.customers": "Customers",
  "stats.legend.businesses": "Businesses",
  "stats.legend.allowance": "Plan allowance",
  "stats.legend.credit": "Credits",

  // ---- plan distribution + MRR estimate
  "stats.planMix.title": "Plan distribution",
  "stats.planMix.share": "{percent}%",
  "stats.plan.free": "{freePlan}",
  "stats.plan.small": "{smallPlan}",
  "stats.plan.big": "{bigPlan}",
  "stats.mrr.title": "Monthly recurring revenue",
  "stats.mrr.estimate": "Estimate",
  "stats.mrr.note": "Calculated from assigned plans (annual at one twelfth) plus old Turkey memberships still billing. Always in GBP. This is not a Stripe figure.",
  "stats.mrr.trMembers": "{count} legacy Turkey memberships still billing are included (GBP {price} per month each); those businesses are on {bigPlan} meanwhile.",

  // ---- breakdown tables
  "stats.revenueByPlan.title": "Revenue by plan",
  "stats.revenueByPlan.plan": "Plan",
  "stats.revenueByPlan.gross": "Gross",
  "stats.revenueByPlan.commission": "Commission",
  "stats.revenueByPlan.refunded": "Refunded",
  "stats.revenueByPlan.payments": "Payments",
  "stats.channel.title": "Bookings by channel",
  "stats.channel.marketplace": "Marketplace",
  "stats.channel.widget": "Widget",
  "stats.channel.direct": "Direct",
  "stats.top.title": "Top businesses",
  "stats.top.business": "Business",
  "stats.top.bookings": "Bookings",
  "stats.top.gross": "Gross revenue",

  "stats.empty": "No data in this range.",
} as const;

const tr: TrOf<typeof en> = {
  "stats.range.label": "Aralık",
  "stats.range.7d": "Son 7 gün",
  "stats.range.30d": "Son 30 gün",
  "stats.range.90d": "Son 90 gün",
  "stats.range.12m": "Son 12 ay",

  "stats.chart.bookings": "Randevular",
  "stats.chart.revenue": "Gelir",
  "stats.chart.signups": "Kayıtlar",
  "stats.chart.sms": "SMS hatırlatmaları",

  "stats.legend.total": "Toplam",
  "stats.legend.completed": "Tamamlanan",
  "stats.legend.cancelled": "İptal edilen",
  "stats.legend.gross": "Brüt",
  "stats.legend.commission": "Komisyon",
  "stats.legend.customers": "Müşteriler",
  "stats.legend.businesses": "İşletmeler",
  "stats.legend.allowance": "Plan hakkı",
  "stats.legend.credit": "Krediler",

  "stats.planMix.title": "Plan dağılımı",
  // The percent sign goes BEFORE the number in Turkish (house convention).
  "stats.planMix.share": "%{percent}",
  "stats.plan.free": "{freePlan}",
  "stats.plan.small": "{smallPlan}",
  "stats.plan.big": "{bigPlan}",
  "stats.mrr.title": "Aylık yinelenen gelir",
  "stats.mrr.estimate": "Tahmini",
  "stats.mrr.note": "Atanmış planlardan (yıllık planlar aylık 1/12 olarak) ve hâlâ faturalandırılan eski Türkiye üyeliklerinden hesaplanır. Her zaman GBP cinsindendir. Bu bir Stripe verisi değildir.",
  "stats.mrr.trMembers": "Hâlâ faturalandırılan {count} eski Türkiye üyeliği dahildir (her biri aylık {price} GBP); bu işletmeler bu sürede {bigPlan} plandadır.",

  "stats.revenueByPlan.title": "Plana göre gelir",
  "stats.revenueByPlan.plan": "Plan",
  "stats.revenueByPlan.gross": "Brüt",
  "stats.revenueByPlan.commission": "Komisyon",
  "stats.revenueByPlan.refunded": "İade edilen",
  "stats.revenueByPlan.payments": "Ödemeler",
  "stats.channel.title": "Kanala göre randevular",
  "stats.channel.marketplace": "Pazar yeri",
  "stats.channel.widget": "Widget",
  "stats.channel.direct": "Doğrudan",
  "stats.top.title": "Öne çıkan işletmeler",
  "stats.top.business": "İşletme",
  "stats.top.bookings": "Randevular",
  "stats.top.gross": "Brüt gelir",

  "stats.empty": "Bu aralıkta veri yok.",
};

export const adminStatsMessages = { en, tr } satisfies Messages<typeof en>;
