"use client";

import Link from "next/link";
import { ArrowRight, ClipboardList } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { jobsOfferedTo } from "@/lib/jobs";

/** Customer dashboard overview: one quiet card pointing at "Post a job". */
export function PostJobCard({ country }: { country?: string | null }) {
  const t = useT(jobsMessages);
  // Hidden for customers whose saved country has jobs switched off (Turkey, for now).
  if (!jobsOfferedTo({ country })) return null;
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-accent/60 bg-cream p-5 sm:flex-row sm:items-center sm:justify-between md:p-6">
      <div className="flex items-start gap-3">
        <ClipboardList className="mt-1 shrink-0 text-accent-ink" size={22} aria-hidden="true" />
        <div>
          <h3 className="font-playfair text-lg font-bold">{t("jobs.cta.dashboardTitle")}</h3>
          <p className="mt-1 text-sm text-gray-700">{t("jobs.cta.dashboardBody")}</p>
        </div>
      </div>
      <Link href="/customer/jobs/new" className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-black px-5 text-sm font-bold text-accent btn-hover">
        {t("jobs.cta.post")} <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </div>
  );
}

/** /discover empty state: "Can't find it? Post a job." */
export function DiscoverPostJobCta({ category, city }: { category?: string; city?: string }) {
  const t = useT(jobsMessages);
  // Searching a city where jobs are switched off (a Turkish city, for now): no CTA.
  if (!jobsOfferedTo({ city })) return null;
  const href = category ? `/customer/jobs/new?service=${encodeURIComponent(category)}` : "/customer/jobs/new";
  return (
    <div className="mx-auto mt-6 max-w-md rounded-2xl border border-accent/60 bg-cream p-5 text-center">
      <p className="font-bold text-gray-900">{t("jobs.cta.discoverTitle")}</p>
      <p className="mt-1 text-sm text-gray-700">{t("jobs.cta.discoverBody")}</p>
      <Link href={href} className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-black px-5 text-sm font-bold text-accent btn-hover">
        {t("jobs.cta.post")}
      </Link>
    </div>
  );
}
