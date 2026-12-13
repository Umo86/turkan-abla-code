"use client";

import { formatServicePrice } from "@/lib/i18n/format";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Zap } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { commonMessages } from "@/lib/i18n/messages/common";
import { mergeMessages } from "@/lib/i18n/t";
import { formatTime } from "@/lib/i18n/format";
import { businessPath } from "@/lib/businessPath";
import { applyPercentOff, bestOffPeakPercent, validOffPeakRules, type OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { fetchPublicBusinesses } from "@/lib/publicBusinessesClient";

const messages = mergeMessages(commonMessages, bookingMessages);

const WEEKDAY_KEYS = {
  Monday: "weekday.long.monday",
  Tuesday: "weekday.long.tuesday",
  Wednesday: "weekday.long.wednesday",
  Thursday: "weekday.long.thursday",
  Friday: "weekday.long.friday",
  Saturday: "weekday.long.saturday",
  Sunday: "weekday.long.sunday",
} as const;

export interface QuietTimeBusiness {
  id: string;
  slug?: string;
  businessName: string;
  city: string;
  startingPriceMinor: number | null;
  startingServiceName: string;
  currency: string;
  offPeakDiscounts: OffPeakDiscountRule[];
}

/** Published businesses that currently have at least one quiet-time rule. */
export function useQuietTimeDeals() {
  const [deals, setDeals] = useState<QuietTimeBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    fetchPublicBusinesses<QuietTimeBusiness>()
      .then((businesses) => ({ businesses }))
      .then((payload) => {
        const list = (Array.isArray(payload.businesses) ? payload.businesses : []) as QuietTimeBusiness[];
        const withDeals = list
          .filter((business) => bestOffPeakPercent(business.offPeakDiscounts) > 0)
          .toSorted((a, b) => bestOffPeakPercent(b.offPeakDiscounts) - bestOffPeakPercent(a.offPeakDiscounts));
        if (!cancelled) setDeals(withDeals);
      })
      .catch(() => { if (!cancelled) setDeals([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  return { deals, loading };
}

// Through the one service-price formatter (r28): never "£0".
function price(minor: number, currency: string) {
  return formatServicePrice(minor, currency, "");
}

export default function QuietTimeDeals({ deals }: { deals: QuietTimeBusiness[] }) {
  const t = useT(messages);
  const { locale } = useLocale();
  if (!deals.length) return null;
  return (
    <section className="mx-auto max-w-7xl px-5 py-12 md:py-16" aria-labelledby="quiet-time-deals">
      <div className="mb-8 text-center">
        <span className="inline-flex items-center gap-2 rounded bg-black px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-accent">
          <Zap size={14} aria-hidden="true" /> {t("profile.quietTimes.badge")}
        </span>
        <h2 id="quiet-time-deals" className="section-title mt-4">{t("quietDeals.title")}</h2>
        <p className="section-lede mx-auto max-w-2xl">{t("quietDeals.intro")}</p>
      </div>
      {/* Flex so one or two deals sit centred rather than hugging the left edge. */}
      <div className="flex flex-wrap justify-center gap-6">
        {deals.map((business) => {
          const rules = validOffPeakRules(business.offPeakDiscounts);
          const percent = bestOffPeakPercent(rules);
          return (
            <article key={business.id} className="flex w-full flex-col rounded-3xl border border-gray-200 bg-white p-5 shadow-sm sm:w-[calc((100%-1.5rem)/2)] lg:w-[calc((100%-3rem)/3)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-bold text-gray-900">{business.businessName}</h3>
                  {business.city ? <p className="text-xs text-gray-500">{business.city}</p> : null}
                </div>
                <span className="shrink-0 rounded bg-black px-2.5 py-1 text-xs font-bold text-accent">-{percent}%</span>
              </div>
              {business.startingPriceMinor === 0 ? (
                <p className="mt-3"><strong className="text-xl font-extrabold text-gray-900">t("price.free")</strong></p>
              ) : business.startingPriceMinor !== null ? (
                <div className="mt-4">
                  {business.startingServiceName ? <p className="text-sm text-gray-600">{business.startingServiceName}</p> : null}
                  <p className="flex flex-wrap items-baseline gap-2">
                    <span className="text-sm text-gray-500 line-through">{price(business.startingPriceMinor, business.currency)}</span>
                    <strong className="text-2xl font-extrabold text-accent-ink">{price(Math.round(applyPercentOff(business.startingPriceMinor / 100, percent) * 100), business.currency)}</strong>
                  </p>
                </div>
              ) : null}
              <ul className="mt-4 flex-1 space-y-1.5 text-sm text-gray-600">
                {rules.slice(0, 3).map((rule, index) => (
                  <li key={rule.id || index}>
                    <span className="font-semibold text-gray-800">-{Math.round(rule.discountPercent)}%</span>{" "}
                    {rule.days.length === 7 ? t("profile.quietTimes.allWeek") : rule.days.map((day) => (day in WEEKDAY_KEYS ? t(WEEKDAY_KEYS[day as keyof typeof WEEKDAY_KEYS]) : day)).join(", ")}
                    , {formatTime(locale, rule.startTime)} - {formatTime(locale, rule.endTime)}
                  </li>
                ))}
              </ul>
              <Link href={businessPath(business)} className="mt-4 block rounded-xl bg-black py-3 text-center text-sm font-bold text-white transition btn-hover">
                {t("quietDeals.cta")}
              </Link>
            </article>
          );
        })}
      </div>
    </section>
  );
}
