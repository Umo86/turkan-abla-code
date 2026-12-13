import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { businessCountry, seatUsage, smsAllowanceUsed, smsCreditBalance } from "@/lib/entitlements";
import { effectiveLimits, pricingModelForCountry } from "@/lib/pricingModel";
import { isEntitledStatus } from "@/lib/planBilling";
import { releaseLegacySeatBilling, resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { bookingsThisMonth, londonMonthStartMillis } from "@/lib/bookingServer";
import { PLANS } from "@/lib/plans";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Plan summary and legacy-billing cleanup.
//
// GET answers "what tier am I on, what does it allow, and how much of it have I
// used" - the one call the dashboard, the upgrade banner and the billing panel
// all make. Seats and offers are part of the plan, so nothing here prices them.
//
// POST no longer syncs a seat quantity, because there is no per-seat charge:
// it tears down any £8/month seat item a business is still being invoiced for.

export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);

    const admin = getSupabaseAdmin();
    const monthStart = londonMonthStartMillis();

    const [seats, smsCredits, smsUsed, plan, bookingsUsed, offersRes, country, subscriptionRow] = await Promise.all([
      seatUsage(user.uid),
      smsCreditBalance(user.uid),
      // Included texts spent this month. Counted from the SMS ledger with the
      // same Europe/London month boundary the booking count uses above.
      smsAllowanceUsed(user.uid),
      resolveBusinessPlan(user.uid),
      // Same count the booking paths enforce: cancelled and unpaid deposit
      // holds do not count towards the allowance.
      bookingsThisMonth(admin, user.uid),
      admin
        .from("special_offers")
        .select("id", { count: "exact", head: true })
        .eq("business_id", user.uid)
        .gte("created_at", new Date(monthStart).toISOString()),
      businessCountry(user.uid).catch(() => "GB"),
      admin
        .from("vendor_subscriptions")
        .select("plan_interval, plan_expires_at, stripe_subscription_id, status, cancel_at_period_end, current_period_end, base_plan")
        .eq("business_id", user.uid)
        .maybeSingle(),
    ]);
    const subscription = (subscriptionRow.data ?? null) as Record<string, unknown> | null;

    const definition = PLANS[plan];
    // The same plans and prices in every country (owner decision, 5 Dec 2026).
    // The country only decides the currency of the business's own prices and
    // whether its customers can pay by card online at all.
    const pricing = pricingModelForCountry(country);
    const limits = effectiveLimits(plan);
    const subscriptionLive = Boolean(subscription?.stripe_subscription_id) && isEntitledStatus(subscription?.status);
    return NextResponse.json({
      seats,
      smsCredits,
      // The dashboard reads these to decide what to show: which tabs exist,
      // and what the upgrade banner says. Usage is computed here because the
      // counts come from tables a business cannot read directly under RLS.
      plan,
      planName: definition.name,
      // Self-serve plan purchase (/api/billing/plan): every country.
      plansAvailable: true,
      pricing: {
        market: pricing.market,
        country: pricing.country,
        billingCurrency: pricing.billingCurrency,
        bookingCurrency: pricing.bookingCurrency,
        onlinePayments: pricing.onlinePayments,
        feesInDifferentCurrency: pricing.feesInDifferentCurrency,
      },
      // A retired Turkey membership still billing (the business is on Gold
      // while it runs - migration 0064). The billing panel explains it.
      legacyMembershipActive: subscriptionLive && subscription?.base_plan === "tr_monthly",
      // On the free trial of a paid plan (Stripe status "trialing").
      trialing: subscriptionLive && subscription?.status === "trialing",
      planInterval: (subscription?.plan_interval as string | null) ?? null,
      // A plan the team assigned by hand (no Stripe subscription behind it):
      // self-serve changes are refused, support changes it.
      planAssignedByAdmin: plan !== "free" && !subscription?.stripe_subscription_id,
      cancelAtPeriodEnd: subscription?.cancel_at_period_end === true,
      currentPeriodEnd: (subscription?.current_period_end as string | null) ?? null,
      limits: {
        bookingsPerMonth: limits.bookingsPerMonth,
        staff: limits.staff,
        offersPerMonth: definition.offersPerMonth,
        // How long ONE offer runs for. The offers tab reads this so a Big
        // business is told 30 days rather than everyone being told a week.
        offerMaxDays: definition.offerMaxDays,
        store: definition.store,
        sms: definition.sms,
        // Texts INCLUDED each month. Prepaid credits (smsCredits above) are the
        // second tier, spent only once this allowance is gone.
        smsPerMonth: definition.smsPerMonth,
        featuredOffers: definition.featuredOffers,
      },
      usage: {
        bookingsThisMonth: bookingsUsed,
        // Included texts already spent this month - sends minus refunds, so a
        // message the provider refused is genuinely given back.
        smsThisMonth: smsUsed,
        // seats.total already counts the owner, who holds a seat without a
        // business_seats row - and staffLimit caps the whole team, not the hires.
        staff: seats.total,
        offersThisMonth: offersRes.count ?? 0,
      },
    });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("account.billingLoadFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`seats:${user.uid}`, 20, 60 * 60 * 1000);

    const result = await releaseLegacySeatBilling(user.uid);
    return NextResponse.json({ success: true, seatBilling: result.status });
  } catch (error: unknown) {
    console.error("legacy seat billing release error:", error);
    const message = publicErrorMessage(error, t("account.seatsUpdateFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
