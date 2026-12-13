import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin } from "@/lib/adminApi";
import { toPlanId, type PlanId } from "@/lib/plans";
import { LEGACY_TR_MEMBERSHIP_MONTHLY_MINOR } from "@/lib/billingCatalogue";
import {
  bucketRows,
  entitledPlan,
  londonDayKey,
  londonMonthKey,
  msOf,
  planMonthlyProxyMinor,
  rangeWindow,
  smsSeriesFromRows,
  toRangeKey,
} from "@/lib/adminStats";

/**
 * GET /api/admin/stats?range=7d|30d|90d|12m   (default 30d)
 *
 * The statistics dashboard behind the /gs Overview tab - its only consumer.
 * Aggregation happens HERE, in TS, over one windowed fetch per table: each
 * query selects a handful of columns for the range and the route buckets them
 * into Europe/London wall-clock series (adminStats.ts), so the client ships
 * only the buckets. At current volumes that is far cheaper than a migration
 * full of SQL rollups, and the London bucketing stays in one tested place.
 *
 * Two timestamp shapes, deliberately handled apart: bookings.created_at is a
 * bigint epoch-ms, so its window filter compares NUMBERS; booking_payments,
 * profiles and sms_credit_ledger are timestamptz, so theirs compare ISO
 * strings. msOf() funnels both shapes when bucketing.
 */

// Windowed fetches are capped so a runaway table cannot balloon the response.
// 20k rows covers the largest 12-month window many times over at current
// volumes; if a range ever truncates here the series under-counts and this
// cap is the first thing to revisit (a count query would confirm).
const ROW_CAP = 20000;

/** Payment statuses where money was actually taken (refunds tracked apart). */
const PAID_STATUSES = new Set(["succeeded", "refunded", "partially_refunded"]);

interface BookingRow {
  created_at: unknown;
  status: string | null;
  channel: string | null;
  business_id: string | null;
}

interface PaymentRow {
  created_at: unknown;
  gross_minor: number | null;
  commission_minor: number | null;
  refunded_minor: number | null;
  plan_at_charge: string | null;
  currency: string | null;
  status: string | null;
  business_id: string | null;
}

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const admin = getSupabaseAdmin();
    const url = new URL(request.url);
    const window = rangeWindow(toRangeKey(url.searchParams.get("range")));
    const startIso = new Date(window.startMs).toISOString();
    const endIso = new Date(window.endMs).toISOString();
    const keyOfMs = window.buckets === "month" ? londonMonthKey : londonDayKey;

    const count = (table: string) => admin.from(table).select("*", { count: "exact", head: true });

    const [
      customers,
      businesses,
      staff,
      publishedBusinesses,
      bookingsTotal,
      activeGiftCards,
      offers,
      bookingsInRange,
      paymentsInRange,
      profilesInRange,
      subscriptions,
      smsLedgerInRange,
    ] = await Promise.all([
      count("profiles").eq("role", "customer"),
      count("profiles").eq("role", "business"),
      count("profiles").eq("role", "staff"),
      count("businesses").eq("listing_status", "published"),
      count("bookings"),
      count("gift_cards").eq("status", "active"),
      count("special_offers"),
      // bigint epoch-ms: the window filter compares numbers.
      admin
        .from("bookings")
        .select("created_at, status, channel, business_id")
        .gte("created_at", window.startMs)
        .lt("created_at", window.endMs)
        .limit(ROW_CAP),
      // timestamptz: the window filter compares ISO strings.
      admin
        .from("booking_payments")
        .select("created_at, gross_minor, commission_minor, refunded_minor, plan_at_charge, currency, status, business_id")
        .gte("created_at", startIso)
        .lt("created_at", endIso)
        .limit(ROW_CAP),
      admin
        .from("profiles")
        .select("created_at, role")
        .gte("created_at", startIso)
        .lt("created_at", endIso)
        .limit(ROW_CAP),
      // No window: the plan mix and MRR proxy describe the estate as of now.
      admin
        .from("vendor_subscriptions")
        .select("business_id, plan_id, plan_interval, plan_expires_at, status, base_plan, stripe_subscription_id")
        .limit(ROW_CAP),
      admin
        .from("sms_credit_ledger")
        .select("created_at, reason, delta")
        .gte("created_at", startIso)
        .lt("created_at", endIso)
        .limit(ROW_CAP),
    ]);

    // Count queries fail too - without this check a broken table reads as a
    // silent zero on the dashboard instead of an error banner.
    for (const result of [customers, businesses, staff, publishedBusinesses, bookingsTotal, activeGiftCards, offers]) {
      if (result.error) throw new Error(result.error.message);
    }
    for (const result of [bookingsInRange, paymentsInRange, profilesInRange, subscriptions, smsLedgerInRange]) {
      if (result.error) throw new Error(result.error.message);
    }

    const bookingRows = (bookingsInRange.data ?? []) as BookingRow[];
    const paymentRows = (paymentsInRange.data ?? []) as PaymentRow[];
    const paidRows = paymentRows.filter((row) => PAID_STATUSES.has(String(row.status)));
    const profileRows = (profilesInRange.data ?? []) as { created_at: unknown; role: string | null }[];
    const subscriptionRows = (subscriptions.data ?? []) as {
      business_id: string;
      plan_id: unknown;
      plan_interval: unknown;
      plan_expires_at: unknown;
      status: unknown;
      base_plan: unknown;
      stripe_subscription_id: unknown;
    }[];

    const totals = {
      customers: customers.count ?? 0,
      businesses: businesses.count ?? 0,
      staff: staff.count ?? 0,
      publishedBusinesses: publishedBusinesses.count ?? 0,
      bookings: bookingsTotal.count ?? 0,
      activeGiftCards: activeGiftCards.count ?? 0,
      offers: offers.count ?? 0,
    };

    // ---- series -----------------------------------------------------------

    const bookingsSeries = bucketRows(
      bookingRows,
      window.bucketKeys,
      (row) => keyOfMs(msOf(row.created_at)),
      () => ({ count: 0, completed: 0, cancelled: 0, noShow: 0 }),
      (acc, row) => {
        acc.count += 1;
        if (row.status === "completed") acc.completed += 1;
        else if (row.status === "cancelled") acc.cancelled += 1;
        else if (row.status === "no_show") acc.noShow += 1;
      }
    );

    // Booking money is in the BUSINESS's currency (GBP, or EUR for EU
    // businesses), so the two can never be added into one figure: everything
    // monetary below is bucketed per currency. The un-suffixed fields stay GBP
    // for older clients; `revenueByCurrency` carries both.
    const currencyOf = (row: PaymentRow) => (String(row.currency || "GBP").toUpperCase() === "EUR" ? "EUR" : "GBP");
    const paidGbp = paidRows.filter((row) => currencyOf(row) === "GBP");
    const paidEur = paidRows.filter((row) => currencyOf(row) === "EUR");
    const revenueSeriesFor = (rows: PaymentRow[]) =>
      bucketRows(
        rows,
        window.bucketKeys,
        (row) => keyOfMs(msOf(row.created_at)),
        () => ({ grossMinor: 0, commissionMinor: 0, refundedMinor: 0 }),
        (acc, row) => {
          acc.grossMinor += Number(row.gross_minor) || 0;
          acc.commissionMinor += Number(row.commission_minor) || 0;
          acc.refundedMinor += Number(row.refunded_minor) || 0;
        }
      );
    const revenueSeries = bucketRows(
      paidGbp,
      window.bucketKeys,
      (row) => keyOfMs(msOf(row.created_at)),
      () => ({ grossMinor: 0, commissionMinor: 0, refundedMinor: 0 }),
      (acc, row) => {
        acc.grossMinor += Number(row.gross_minor) || 0;
        acc.commissionMinor += Number(row.commission_minor) || 0;
        acc.refundedMinor += Number(row.refunded_minor) || 0;
      }
    );

    const signupsSeries = bucketRows(
      profileRows,
      window.bucketKeys,
      (row) => keyOfMs(msOf(row.created_at)),
      () => ({ customers: 0, businesses: 0 }),
      (acc, row) => {
        if (row.role === "customer") acc.customers += 1;
        else if (row.role === "business") acc.businesses += 1;
      }
    );

    const smsSeries = smsSeriesFromRows(
      (smsLedgerInRange.data ?? []) as { created_at: unknown; reason: unknown; delta: unknown }[],
      window.bucketKeys,
      keyOfMs
    );

    // ---- plan mix + MRR proxy --------------------------------------------

    // Classified with the SAME rule the feature gates use (entitledPlan
    // mirrors resolveBusinessPlan), so these counts can never disagree with
    // what a business can actually do. Everything not entitled counts as
    // free; free = all businesses minus the paid tiers.
    let smallCount = 0;
    let bigCount = 0;
    let mrrProxyMinor = 0;
    // Retired Turkey membership still billing (base_plan tr_monthly): the
    // business is on Gold meanwhile (migration 0064) but pays the old flat
    // fee, so it is counted apart at that fee until it is moved.
    let trMembers = 0;
    for (const row of subscriptionRows) {
      if (
        row.base_plan === "tr_monthly" &&
        Boolean(row.stripe_subscription_id) &&
        (row.status === "active" || row.status === "trialing")
      ) {
        trMembers += 1;
        mrrProxyMinor += LEGACY_TR_MEMBERSHIP_MONTHLY_MINOR;
        continue;
      }
      const plan = entitledPlan(row);
      if (plan === "free") continue;
      if (plan === "small") smallCount += 1;
      else bigCount += 1;
      mrrProxyMinor += planMonthlyProxyMinor(plan, row.plan_interval);
    }
    const planDistribution = {
      free: Math.max(0, totals.businesses - smallCount - bigCount - trMembers),
      small: smallCount,
      big: bigCount,
    };

    // ---- breakdowns -------------------------------------------------------

    type PlanRevenue = Record<PlanId, { grossMinor: number; commissionMinor: number; refundedMinor: number; payments: number }>;
    const revenueByPlanFor = (rows: PaymentRow[]): PlanRevenue => {
      const out: PlanRevenue = {
        free: { grossMinor: 0, commissionMinor: 0, refundedMinor: 0, payments: 0 },
        small: { grossMinor: 0, commissionMinor: 0, refundedMinor: 0, payments: 0 },
        big: { grossMinor: 0, commissionMinor: 0, refundedMinor: 0, payments: 0 },
      };
      for (const row of rows) {
        const bucket = out[toPlanId(row.plan_at_charge)];
        bucket.grossMinor += Number(row.gross_minor) || 0;
        bucket.commissionMinor += Number(row.commission_minor) || 0;
        bucket.refundedMinor += Number(row.refunded_minor) || 0;
        bucket.payments += 1;
      }
      return out;
    };
    const revenueByPlan = revenueByPlanFor(paidGbp);
    const revenueByCurrency = {
      GBP: { series: revenueSeries, byPlan: revenueByPlan },
      EUR: { series: revenueSeriesFor(paidEur), byPlan: revenueByPlanFor(paidEur) },
    };

    const bookingsByChannel = { marketplace: 0, widget: 0, direct: 0 };
    for (const row of bookingRows) {
      const channel = String(row.channel) as keyof typeof bookingsByChannel;
      if (channel in bookingsByChannel) bookingsByChannel[channel] += 1;
    }

    // ---- top businesses in range -----------------------------------------

    const byBusiness = new Map<string, { bookings: number; grossMinor: number; currency: string }>();
    const entryFor = (id: string) => {
      let entry = byBusiness.get(id);
      if (!entry) {
        entry = { bookings: 0, grossMinor: 0, currency: "GBP" };
        byBusiness.set(id, entry);
      }
      return entry;
    };
    for (const row of bookingRows) {
      if (row.business_id) entryFor(row.business_id).bookings += 1;
    }
    for (const row of paidRows) {
      if (row.business_id) {
        const entry = entryFor(row.business_id);
        entry.grossMinor += Number(row.gross_minor) || 0;
        // A business takes bookings in one currency; label its takings with it.
        entry.currency = currencyOf(row);
      }
    }
    const ranked = [...byBusiness.entries()]
      .sort((a, b) => b[1].bookings - a[1].bookings || b[1].grossMinor - a[1].grossMinor)
      .slice(0, 10);

    let names = new Map<string, string>();
    if (ranked.length > 0) {
      const { data: namedRows, error: namesError } = await admin
        .from("businesses")
        // The column is business_name; "name" does not exist, so this threw
        // (and 500'd the whole stats page) as soon as any booking existed.
        .select("id, business_name")
        .in("id", ranked.map(([id]) => id));
      if (namesError) throw new Error(namesError.message);
      names = new Map((namedRows ?? []).map((row) => [String(row.id), String(row.business_name ?? "")]));
    }
    const topBusinesses = ranked.map(([businessId, entry]) => ({
      businessId,
      name: names.get(businessId) || businessId.slice(0, 8),
      bookings: entry.bookings,
      grossMinor: entry.grossMinor,
      currency: entry.currency,
    }));

    return NextResponse.json({
      totals,
      planDistribution,
      // A PROXY, not Stripe revenue: this sums the code-defined plan prices over
      // entitled rows (annual at 1/12) plus GBP 40 per retired Turkey
      // membership still billing.
      // Always GBP: every fee charged to a business is.
      mrrProxyMinor,
      trMembers,
      range: {
        key: window.key,
        buckets: window.buckets,
        startMs: window.startMs,
        endMs: window.endMs,
      },
      series: {
        bookings: bookingsSeries,
        revenue: revenueSeries,
        signups: signupsSeries,
        smsSent: smsSeries,
      },
      breakdowns: {
        revenueByPlan,
        revenueByCurrency,
        bookingsByChannel,
      },
      topBusinesses,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load stats.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
