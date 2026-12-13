"use client";

import { Sparkles } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { JOB_BIDS_PER_MONTH, type PlanId } from "@/lib/plans";

/**
 * The gold "New: Customer job requests" line shown wherever the dashboard sells
 * a plan (upgrade banner, billing panel). Reads JOB_BIDS_PER_MONTH, so it says
 * nothing for a plan without access.
 */
export default function JobRequestsFeature({ plan, className = "" }: { plan: PlanId; className?: string }) {
  const t = useT(jobsMessages);
  const limit = JOB_BIDS_PER_MONTH[plan];
  if (limit === 0) return null;
  return (
    <p className={`flex items-start gap-2 rounded-xl border border-accent bg-accent/20 p-2.5 text-sm font-semibold text-gray-900 ${className}`}>
      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-black px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-accent">
        <Sparkles size={12} aria-hidden="true" /> {t("jobs.feature.badge")}
      </span>
      <span>{limit === null ? t("jobs.feature.big") : t("jobs.feature.small", { count: limit })}</span>
    </p>
  );
}
