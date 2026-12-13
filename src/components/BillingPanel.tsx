"use client";

import JobRequestsFeature from "@/components/jobs/JobRequestsFeature";
import { useCallback, useEffect, useState } from "react";
import { CreditCard, Loader2, MessageSquare, Users } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import {
  SMS_PACKS,
  SMS_PACK_ORDER,
  SMS_PACK_LABEL_KEYS,
  pencePerCredit,
  type SmsPackId,
} from "@/lib/billingCatalogue";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { formatMoneyGbp, formatNumber } from "@/lib/i18n/format";
import { commonMessages } from "@/lib/i18n/messages/common";
import { peopleMessages } from "@/lib/i18n/messages/people";
import { PAID_PLAN_TRIAL_MONTHS, PLANS, planName as planDisplayName, type PlanId, type PlanInterval } from "@/lib/plans";
import PlanTierMark from "@/components/PlanTierMark";
import { requestPlanCheckout } from "@/lib/planCheckoutClient";

const messages = mergeMessages(commonMessages, peopleMessages);

interface BillingSummary {
  seats: { members: number; total: number };
  smsCredits: number;
  plan: PlanId;
  planName: string;
  /** From the registered country (pricingModel.ts): currency and card availability only - the plans are the same everywhere. */
  pricing?: { market: "GB" | "EU" | "TR"; feesInDifferentCurrency: boolean };
  /** A retired Turkey membership is still billing (the business is on Gold meanwhile). */
  legacyMembershipActive?: boolean;
  /** On the free trial of a paid plan. */
  trialing?: boolean;
  planInterval?: PlanInterval | null;
  planAssignedByAdmin?: boolean;
  cancelAtPeriodEnd?: boolean;
  currentPeriodEnd?: string | null;
  limits: { staff: number | null; smsPerMonth: number; sms?: boolean };
  usage: { smsThisMonth: number };
}

/**
 * What this business is using and what it can still buy.
 *
 * Team seats are NOT a line item: they come with the plan, so the seats card
 * reports the allowance (plans.ts staffLimit) rather than a monthly cost.
 *
 * Texts are TWO TIERS and the card has to make that obvious: the plan includes
 * a fixed number each month (spent first, does not roll over), and only after
 * those are gone does a prepaid credit get used. Credits are the only thing
 * genuinely bought here.
 *
 * ONE PRICING MODEL in every country (owner decision, 5 Dec 2026): the
 * Bronze / Silver / Gold chooser, billed in GBP, with a two-month free trial
 * on the first paid plan and NO commission on any booking. A business whose
 * own prices are in euros or lira gets a line explaining that the plan fee is
 * in GBP while its own prices are not.
 */
export default function BillingPanel({preferredPlan}: {preferredPlan?: string | null} = {}) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState<SmsPackId | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [billingInterval, setBillingInterval] = useState<PlanInterval>("monthly");
  const [planBusy, setPlanBusy] = useState<string | null>(null);

  // Back from Stripe Checkout, or arriving from the pricing page with a plan in mind.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("plan") === "success") setNotice(t("billing.plan.success"));
    if (params.get("interval") === "annual") setBillingInterval("annual");
  }, [t]);

  const authHeaders = useCallback(async () => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("auth.signInAgain"));
    return { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) };
  }, [t]);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/account/plan", { headers: await authHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("billing.error.summary"));
      setSummary(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("billing.error.summary"));
    } finally {
      setLoading(false);
    }
  }, [authHeaders, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const buyCredits = async (packId: SmsPackId) => {
    setError("");
    setBuying(packId);
    try {
      const response = await fetch("/api/billing/sms-credits", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ pack: packId }),
      });
      const result = await response.json();
      if (!response.ok || !result.url) throw new Error(result.error || t("billing.error.checkout"));
      window.location.href = result.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("state.error"));
      setBuying(null);
    }
  };

  const choosePlan = async (planId: "small" | "big") => {
    setError("");
    setNotice("");
    setPlanBusy(planId);
    try {
      const outcome = await requestPlanCheckout(planId, billingInterval);
      if (outcome === "redirecting") return;
      setNotice(t("billing.plan.changed"));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("state.error"));
    } finally {
      setPlanBusy(null);
    }
  };

  const openBillingPortal = async () => {
    setError("");
    setPortalLoading(true);
    try {
      const response = await fetch("/api/billing/portal", { method: "POST", headers: await authHeaders() });
      const result = await response.json();
      if (!response.ok || !result.url) throw new Error(result.error || t("billing.error.portal"));
      window.location.href = result.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("state.error"));
      setPortalLoading(false);
    }
  };

  const seats = summary?.seats;
  const credits = summary?.smsCredits ?? 0;
  const teamSize = seats?.total ?? 1;
  const staffAllowance = summary?.limits?.staff ?? null;
  // Named from the plan ID in the reader's language, not the API's English
  // `planName`, so Turkish reads "Gümüş" rather than "Silver".
  const planName = summary ? planDisplayName(summary.plan, locale) : "";
  const smsIncluded = summary?.limits?.smsPerMonth ?? 0;
  const smsUsed = summary?.usage?.smsThisMonth ?? 0;
  const smsLeft = Math.max(0, smsIncluded - smsUsed);
  // The headline number is whichever pot the next text would come out of:
  // included messages while any remain, credits once they are gone.
  const smsHeadline = smsIncluded > 0 ? smsLeft : credits;
  // Credits can only be spent on a plan that includes SMS, so selling a pack
  // to anyone else would be selling something they cannot use.
  const canBuySms = summary?.limits?.sms !== false && smsIncluded > 0;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 md:p-8">
      <div className="flex items-center gap-3 mb-2">
        <CreditCard className="text-accent-ink" size={22} />
        <h3 className="text-xl font-bold font-playfair">{t("billing.title")}</h3>
      </div>
      <p className="text-sm text-gray-500 mb-6">{t("billing.subtitle")}</p>

      {error && <div role="alert" className="mb-4 bg-red-50 border border-red-100 text-red-600 rounded-xl px-4 py-3 text-sm">{error}</div>}
      {notice && <div role="status" className="mb-4 bg-green-50 border border-green-100 text-green-700 rounded-xl px-4 py-3 text-sm">{notice}</div>}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-500 py-6">
          <Loader2 size={16} className="animate-spin" /> {t("billing.loading")}
        </div>
      ) : (
        <>
          {/* The retired Turkey membership is still billing: the business is
              on Gold meanwhile (migration 0064). Said once, plainly. */}
          {summary?.legacyMembershipActive && (
            <div role="status" className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t("billing.legacyMembership")}
            </div>
          )}
          {summary?.trialing && summary.currentPeriodEnd && (
            <div role="status" className="mb-6 rounded-xl border border-green-100 bg-green-50 px-4 py-3 text-sm text-green-800">
              {t("billing.plan.trialing", { plan: planName, date: new Date(summary.currentPeriodEnd).toLocaleDateString(locale) })}
            </div>
          )}

          {summary && (
            <div className="mb-8 rounded-2xl border border-gray-100 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-gray-800">{t("billing.plan.title")}</h4>
                  <p className="text-sm text-gray-600 mt-1">
                    {summary.planInterval && summary.plan !== "free"
                      ? t("billing.plan.currentInterval", {
                          plan: planName,
                          interval: t(summary.planInterval === "annual" ? "billing.plan.intervalAnnual" : "billing.plan.intervalMonthly"),
                        })
                      : t("billing.plan.current", { plan: planName })}
                  </p>
                  {summary.cancelAtPeriodEnd && summary.currentPeriodEnd && (
                    <p className="text-xs text-amber-700 mt-1">
                      {t("billing.plan.cancelsOn", { date: new Date(summary.currentPeriodEnd).toLocaleDateString(locale) })}
                    </p>
                  )}
                </div>
                <div className="inline-flex rounded-xl border border-gray-200 p-1 text-xs font-bold" role="group">
                  {(["monthly", "annual"] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setBillingInterval(option)}
                      aria-pressed={billingInterval === option}
                      className={`min-h-11 px-3 py-1.5 rounded-lg transition ${billingInterval === option ? "bg-rose text-white" : "text-gray-600 hover:bg-gray-50"}`}
                    >
                      {t(option === "annual" ? "billing.plan.annual" : "billing.plan.monthly")}
                    </button>
                  ))}
                </div>
              </div>

              {summary.planAssignedByAdmin ? (
                <p className="mt-4 text-sm text-gray-600">{t("billing.plan.adminAssigned")}</p>
              ) : (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {(["small", "big"] as const).map((id) => {
                    const def = PLANS[id];
                    const isCurrent = summary.plan === id && (summary.planInterval ?? "monthly") === billingInterval;
                    const price = billingInterval === "annual" ? def.annualMinor : def.monthlyMinor;
                    return (
                      <div key={id} className={"rounded-2xl border p-5 flex flex-col " + (preferredPlan === id ? "border-rose ring-1 ring-rose" : "border-gray-200")}>
                        {preferredPlan === id && <p className="text-sm font-semibold">{locale === "tr" ? "Seçtiğiniz plan" : "Your selected plan"}</p>}
                        <p className="flex items-center gap-2 font-bold text-gray-900"><PlanTierMark plan={id} />{planDisplayName(id, locale)}</p>
                        <p className="text-2xl font-bold mt-2">
                          {t(billingInterval === "annual" ? "billing.plan.perYear" : "billing.plan.perMonth", { price: formatMoneyGbp(price) })}
                        </p>
                        <JobRequestsFeature plan={id} className="mt-3" />
                        <button
                          onClick={() => choosePlan(id)}
                          disabled={planBusy !== null || isCurrent}
                          className="mt-4 w-full py-2.5 rounded-xl bg-rose text-white font-bold text-sm transition disabled:opacity-50 flex items-center justify-center gap-2 btn-hover"
                        >
                          {planBusy === id ? <Loader2 size={15} className="animate-spin" /> : null}
                          {isCurrent
                            ? t("billing.plan.currentBadge")
                            : summary.plan === "free"
                            ? t("billing.plan.choose", { plan: planDisplayName(id, locale) })
                            : t("billing.plan.switch", { plan: planDisplayName(id, locale) })}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {summary.plan === "free" && <p className="text-sm font-semibold text-gray-800 mt-3">{t("billing.plan.trialNote", { months: PAID_PLAN_TRIAL_MONTHS })}</p>}
              <p className="text-xs text-gray-500 mt-3">{t("billing.plan.gbpNote")}</p>
              {/* Own prices in EUR/TRY: the plan fee is GBP, the business's own prices are not. */}
              {summary.pricing?.feesInDifferentCurrency && (
                <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{t("billing.plan.eurNote")}</p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-8">
            <div className="rounded-2xl border border-gray-100 bg-gray-50 p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-gray-800">
                <Users size={16} className="text-accent-ink" /> {t("billing.seats.title")}
              </div>
              <p className="mt-3 text-3xl font-bold">{teamSize}</p>
              <p className="text-sm font-semibold text-gray-800 mt-3">
                {staffAllowance === null
                  ? t("billing.seats.unlimited", { plan: planName })
                  : t("billing.seats.allowance", { used: teamSize, limit: staffAllowance, plan: planName })}
              </p>
              <p className="text-xs text-gray-500 mt-1">{t("billing.seats.noCharge")}</p>
            </div>

            <div className="rounded-2xl border border-gray-100 bg-gray-50 p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-gray-800">
                <MessageSquare size={16} className="text-accent-ink" /> {t("billing.sms.title")}
              </div>
              <p className="mt-3 text-3xl font-bold">{formatNumber(locale, smsHeadline)}</p>
              <p className="text-sm font-semibold text-gray-800 mt-3">
                {smsIncluded === 0
                  ? t("billing.sms.notIncluded", { plan: planName })
                  : t("billing.sms.included", {
                      remaining: formatNumber(locale, smsLeft),
                      included: formatNumber(locale, smsIncluded),
                      plan: planName,
                    })}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                {credits === 0
                  ? t(smsIncluded > 0 ? "billing.sms.none" : "billing.sms.noneNoPlan")
                  : t("billing.sms.some", { credits: formatNumber(locale, credits) })}
              </p>
            </div>
          </div>

          {canBuySms && (
          <>
          <h4 className="text-sm font-bold text-gray-800 mb-3">{t("billing.sms.topUp")}</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
            {SMS_PACK_ORDER.map((id) => {
              const pack = SMS_PACKS[id];
              return (
                <div key={id} className="rounded-2xl border border-gray-200 p-5 flex flex-col">
                  <p className="font-bold text-gray-900">{t(SMS_PACK_LABEL_KEYS[id])}</p>
                  <p className="text-2xl font-bold mt-2">{formatMoneyGbp(pack.priceMinor)}</p>
                  <p className="text-xs text-gray-500 mt-1 flex-1">
                    {t("billing.sms.perText", { pence: pencePerCredit(pack).toFixed(1) })}
                  </p>
                  <button
                    onClick={() => buyCredits(id)}
                    disabled={buying !== null}
                    className="mt-4 w-full py-2.5 rounded-xl bg-rose text-white font-bold text-sm transition disabled:opacity-50 flex items-center justify-center gap-2 btn-hover"
                  >
                    {buying === id ? <Loader2 size={15} className="animate-spin" /> : null}
                    {t("billing.sms.buy")}
                  </button>
                </div>
              );
            })}
          </div>
          </>
          )}

          <button
            onClick={openBillingPortal}
            disabled={portalLoading}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-bold text-gray-700 transition disabled:opacity-50 btn-hover"
          >
            {portalLoading ? <Loader2 size={15} className="animate-spin" /> : <CreditCard size={15} />}
            {t("billing.managePortal")}
          </button>
        </>
      )}

      {/* No commission, on any plan, anywhere (src/lib/onlineCharge.ts). */}
      {summary && (
        <div className="mt-8 rounded-xl border border-gray-100 bg-gray-50 p-4 text-xs text-gray-500">
          <strong className="text-gray-700">{t("billing.commission.title")}</strong> {t("billing.commission.body")}
        </div>
      )}
    </div>
  );
}
