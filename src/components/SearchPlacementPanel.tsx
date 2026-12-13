"use client";

import { useCallback, useEffect, useState } from "react";
import { TrendingUp, Check } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useLocale, useT } from "@/context/LocaleContext";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { formatMoneyGbp, formatShortDate } from "@/lib/i18n/format";

type Boost = { active?: boolean; interval?: "week" | "month"; currentPeriodEnd?: number } | null;

/**
 * Paid promotion: the recurring search-placement subscription. The one-off
 * featured slots (homepage / top of category) live in FeaturedSlotsCard on the
 * growth tab.
 *
 * Prices come from the platform config so an admin can change them without a
 * deploy; the charge itself is always priced server-side, so a tampered response
 * here cannot change what Stripe bills.
 */
export default function SearchPlacementPanel() {
  const t = useT(catalogueMessages);
  const { locale } = useLocale();
  const [weekly, setWeekly] = useState<number | null>(null);
  const [monthly, setMonthly] = useState<number | null>(null);
  const [boost, setBoost] = useState<Boost>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Supabase token: these routes verify a Supabase JWT, so the old
  // auth.currentUser.getIdToken() was rejected on every call.
  const authedHeaders = useCallback(async () => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("error.signInAgain"));
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(await getAppCheckHeader().catch(() => ({}))),
    };
  }, [t]);

  // Server-side read. The browser signs in with Supabase now, so a client-side
  // Firestore getDoc has no identity and the rules refuse it.
  const loadState = useCallback(async () => {
    try {
      const response = await fetch("/api/boost/placement", { headers: await authedHeaders() });
      if (!response.ok) return;
      const payload = await response.json();
      setBoost((payload.searchBoost as Boost) ?? null);
    } catch {
      /* the panel simply shows nothing bought yet */
    }
  }, [authedHeaders]);

  useEffect(() => {
    fetch("/api/pricing/boosts")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!payload?.pricing) return;
        setWeekly(payload.pricing.searchBoostWeeklyMinor);
        setMonthly(payload.pricing.searchBoostMonthlyMinor);
      })
      .catch(() => { /* prices simply stay hidden */ });
    void loadState();
  }, [loadState]);

  const subscribe = async (interval: "week" | "month") => {
    setBusy(interval);
    setError("");
    try {
      const response = await fetch("/api/boost/search", {
        method: "POST",
        headers: await authedHeaders(),
        body: JSON.stringify({ interval }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("placement.error.checkout"));
      window.location.href = result.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("placement.error.checkout"));
      setBusy("");
    }
  };

  const cancel = async () => {
    setBusy("cancel");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/boost/search/cancel", { method: "POST", headers: await authedHeaders() });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("placement.error.cancel"));
      setNotice(t("placement.cancelled"));
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("placement.error.cancel"));
    } finally {
      setBusy("");
    }
  };

  const isActive = boost?.active === true && Number(boost.currentPeriodEnd || 0) > Date.now();
  // Platform pricing is always GBP - it is our revenue, not a payout.
  const price = (minor: number | null) => (minor === null ? "" : formatMoneyGbp(minor));

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/10 text-accent-ink"><TrendingUp size={20} /></div>
        <div>
          <h3 className="text-lg font-bold">{t("placement.search.title")}</h3>
          <p className="text-sm text-gray-500">{t("placement.search.intro")}</p>
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {notice && <div className="mb-4 rounded-xl border border-green-100 bg-green-50 p-3 text-sm text-green-800">{notice}</div>}

      {isActive ? (
        <div>
          <p className="flex items-center gap-2 font-semibold text-green-700"><Check size={18} /> {t(boost?.interval === "week" ? "placement.search.activeWeekly" : "placement.search.activeMonthly")}</p>
          <p className="mt-1 text-sm text-gray-500">{t("placement.search.renews", { date: formatShortDate(locale, new Date(Number(boost?.currentPeriodEnd))) })}</p>
          <button onClick={cancel} disabled={busy === "cancel"} className="mt-4 rounded-xl border border-gray-200 px-5 py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-50 btn-hover">
            {t(busy === "cancel" ? "placement.search.cancelling" : "placement.search.cancel")}
          </button>
        </div>
      ) : (
        <div>
          <p className="mb-4 text-sm text-gray-600">{t("placement.search.pitch")}</p>
          <div className="flex flex-wrap gap-3">
            <button onClick={() => subscribe("week")} disabled={busy !== ""} className="rounded-xl bg-black px-5 py-3 text-sm font-bold text-white disabled:opacity-50 btn-hover">
              {busy === "week" ? t("placement.opening") : weekly !== null ? t("placement.weeklyPriced", { price: price(weekly) }) : t("placement.weekly")}
            </button>
            <button onClick={() => subscribe("month")} disabled={busy !== ""} className="rounded-xl bg-rose px-5 py-3 text-sm font-bold text-white disabled:opacity-50 btn-hover">
              {busy === "month" ? t("placement.opening") : monthly !== null ? t("placement.monthlyPriced", { price: price(monthly) }) : t("placement.monthly")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
