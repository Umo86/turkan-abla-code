"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { planName, type PlanId } from "@/lib/plans";
import { useLocale, useT } from "@/context/LocaleContext";
import { businessOverviewMessages } from "@/lib/i18n/messages/businessOverview";

/**
 * Shown to businesses on the Bronze (free) plan, on the Overview.
 *
 * r52: ONE line and one button, below the day's figures - it used to be a
 * tall card above them. It still leads with their own numbers (bookings used
 * this month, the team count) and turns amber when the free bookings are all
 * used, because then customers are being turned away.
 *
 * Team count: one number that counts the owner - "Just you (5 people
 * allowed)", "You + 2 team members (5 people allowed)" - so a solo owner is
 * never told they have "no team" or "+ 0".
 *
 * Renders nothing at all on a paid plan.
 */

interface PlanSummary {
  plan: PlanId;
  usage: { bookingsThisMonth: number; staff: number; offersThisMonth: number };
  limits: { bookingsPerMonth: number | null; staff: number | null };
}

export default function UpgradeBanner({ onReady, onSeePlans }: { onReady?: () => void; onSeePlans?: () => void } = {}) {
  const t = useT(businessOverviewMessages);
  const { locale } = useLocale();
  const [summary, setSummary] = useState<PlanSummary | null>(null);
  // r34: true once the plan check has finished, whatever it found (see onReady).
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (checked) onReady?.();
  }, [checked, onReady]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const response = await fetch("/api/account/plan", {
          headers: { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
        });
        if (!response.ok) return;
        const result = await response.json();
        if (!cancelled) setSummary(result as PlanSummary);
      } catch {
        // A banner is not worth surfacing an error for.
      } finally {
        if (!cancelled) setChecked(true);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!summary || summary.plan !== "free") return null;

  const limit = summary.limits.bookingsPerMonth;
  const used = summary.usage.bookingsThisMonth;
  const allUsed = limit !== null && used >= limit;
  const plan = planName("free", locale);
  const staffLimit = summary.limits.staff;
  // usage.staff already counts the owner (they hold a seat with no row).
  const others = Math.max(0, Number(summary.usage.staff || 1) - 1);
  const parts = [
    limit === null ? t("plan.lineNoLimit", { plan }) : t("plan.line", { plan, used, limit }),
    ...(staffLimit ? [others === 0 ? t("plan.teamSolo", { limit: staffLimit }) : t("plan.team", { count: others, limit: staffLimit })] : []),
  ];

  const buttonClass = "btn-outline min-h-[44px] shrink-0 px-4 text-sm";
  return (
    <div
      data-plan-line
      className={`mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded border px-4 py-2.5 ${allUsed ? "border-amber-300 bg-amber-50" : "border-gray-200 bg-white"}`}
    >
      <p className="flex min-w-0 flex-1 basis-60 items-start gap-2 text-sm text-gray-800">
        <Sparkles size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-ink" />
        <span className="min-w-0">{allUsed ? t("plan.allUsed", { limit: limit as number }) : parts.join(" · ")}</span>
      </p>
      {onSeePlans ? (
        <button type="button" onClick={onSeePlans} className={buttonClass}>{t("plan.cta")}</button>
      ) : (
        <Link href="/dashboard?tab=settings" className={buttonClass}>{t("plan.cta")}</Link>
      )}
    </div>
  );
}
