"use client";

import { useState } from "react";
import { ArrowRight, Loader2, Lock, ShoppingBag } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";
import { formatMoneyGbp } from "@/lib/i18n/format";
import { PLANS, planName, type PlanId } from "@/lib/plans";
import { firstPlanWithStore, plansWithStore, type StoreAccess } from "@/lib/pricingModel";
import { requestPlanCheckout } from "@/lib/planCheckoutClient";
import { useBusinessContext } from "@/context/BusinessContext";
import PlanTierMark from "@/components/PlanTierMark";

/**
 * The Online Shop tab for a business whose plan does not include the shop.
 *
 * "upgrade" (UK/Europe on Bronze): the shop is locked. No product can be
 * created, edited or published from here - the editor is simply not rendered -
 * and the products API refuses it too. The card names the plans that DO include
 * the shop (read from the `store` flag in plans.ts) and offers the cheapest.
 * Products saved before a downgrade are counted, not shown: they are kept,
 * hidden from customers, and come back on upgrade.
 *
 * "unavailable" (Turkey): customers pay at the salon, so there is no shop and
 * no plan to upgrade to. The dashboard hides the tab; this covers a direct
 * ?tab=products link with a plain statement and no upsell.
 */
export default function ShopLockedCard({
  access,
  plan,
  onSeePlans,
}: {
  access: Exclude<StoreAccess, "open">;
  plan: PlanId;
  onSeePlans: () => void;
}) {
  const t = useT(dashboardMessages);
  const { locale } = useLocale();
  const { products } = useBusinessContext();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (access === "unavailable") {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
        <h2 className="font-playfair text-xl font-bold sm:text-2xl">{t("shopUnavailable.title")}</h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">{t("shopUnavailable.body")}</p>
      </div>
    );
  }

  const withStore = plansWithStore();
  const target = firstPlanWithStore();
  const names = withStore.map((id) => planName(id, locale));
  const planList = names.length === 2 ? t("shopLocked.and", { first: names[0], second: names[1] }) : names.join(", ");
  const saved = Array.isArray(products) ? products.length : 0;

  const upgrade = async () => {
    if (!target || target === "free") return;
    setError("");
    setBusy(true);
    try {
      const outcome = await requestPlanCheckout(target, "monthly");
      if (outcome !== "redirecting") window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "");
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-accent/30 bg-white p-6 shadow-sm sm:p-8">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/15">
          <ShoppingBag size={20} className="text-accent-ink" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="flex items-start gap-2 font-playfair text-xl font-bold sm:text-2xl">
            <Lock size={18} className="mt-1.5 shrink-0 text-gray-500" aria-hidden="true" />
            <span>{t("shopLocked.title", { plans: planList })}</span>
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-600">
            {t("shopLocked.body", { plan: planName(plan, locale) })}
          </p>
          {saved > 0 && (
            <p className="mt-3 max-w-2xl rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t("shopLocked.kept", { count: saved })}
            </p>
          )}
        </div>
      </div>

      {target && target !== "free" && (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={upgrade}
            disabled={busy}
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-rose px-5 font-bold text-white transition disabled:opacity-60 btn-hover"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <PlanTierMark plan={target} />}
            {t("upgrade.upgradeTo", { plan: planName(target, locale) })} <ArrowRight size={16} />
          </button>
          <button
            type="button"
            onClick={onSeePlans}
            className="flex min-h-11 items-center justify-center px-2 text-sm font-semibold text-gray-600 underline-offset-2 hover:underline"
          >
            {t("upgrade.seePlans")}
          </button>
          <p className="text-sm text-gray-500 sm:ml-auto">
            {t("shopLocked.price", { plan: planName(target, locale), price: formatMoneyGbp(PLANS[target].monthlyMinor) })}
          </p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </div>
  );
}
