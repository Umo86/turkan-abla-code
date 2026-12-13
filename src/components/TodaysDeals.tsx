"use client";

import { timezoneForCountry } from "@/lib/markets";
import { formatServicePrice } from "@/lib/i18n/format";
import { useEffect, useState } from "react";
import Link from "next/link";
import { MapPin, Zap } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { homeMessages } from "@/lib/i18n/messages/home";
import { formatTime } from "@/lib/i18n/format";
import { businessPath } from "@/lib/businessPath";
import { applyPercentOff, offPeakRulesLeftToday, type OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { fetchPublicBusinesses } from "@/lib/publicBusinessesClient";

type DealBusiness = {
  country?: string;
  id: string;
  slug?: string;
  businessName: string;
  city: string;
  startingPriceMinor: number | null;
  currency: string;
  offPeakDiscounts: OffPeakDiscountRule[];
};

type TodayDeal = { business: DealBusiness; percent: number; endTime: string };

// Through the one service-price formatter (r28): never "£0".
function price(minor: number, currency: string) {
  return formatServicePrice(minor, currency, "");
}

/**
 * Businesses whose quiet-time rule applies today (venue time) and has not
 * finished yet. This is rule-based, not a live slot check: a rule being active
 * does not guarantee an open slot, so the card sends people to the profile to
 * pick a time.
 */
export default function TodaysDeals() {
  const t = useT(homeMessages);
  const { locale } = useLocale();
  const [deals, setDeals] = useState<TodayDeal[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchPublicBusinesses<DealBusiness>()
      .then((businesses) => ({ businesses }))
      .then((payload) => {
        const now = Date.now();
        const list = (Array.isArray(payload.businesses) ? payload.businesses : []) as DealBusiness[];
        const today = list.flatMap((business) => {
          const rules = offPeakRulesLeftToday(business.offPeakDiscounts, now, timezoneForCountry(business.country));
          if (!rules.length) return [];
          const best = rules.reduce((a, b) => (Number(b.discountPercent) > Number(a.discountPercent) ? b : a));
          return [{ business, percent: Math.round(Number(best.discountPercent)), endTime: best.endTime }];
        });
        if (!cancelled) setDeals(today.toSorted((a, b) => b.percent - a.percent).slice(0, 8));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  if (!deals.length) return null;

  return (
    <section className="bg-cream py-12 md:py-16" aria-labelledby="todays-deals">
      <div className="mx-auto max-w-6xl px-5 md:px-6">
        <div className="mb-6 md:mb-8">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.2em] text-rose"><Zap size={14} aria-hidden="true" /> {t("today.eyebrow")}</p>
          <h2 id="todays-deals" className="section-title">{t("today.title")}</h2>
          <p className="section-lede">{t("today.subtitle")}</p>
        </div>
        <ul className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-3 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 lg:grid-cols-4">
          {deals.map(({ business, percent, endTime }) => (
            <li key={business.id} className="w-[72%] shrink-0 snap-start sm:w-[45%] md:w-auto">
              <Link href={businessPath(business)} className="flex h-full flex-col rounded-3xl border border-gray-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="min-w-0 text-lg font-bold leading-snug text-gray-900">{business.businessName}</h3>
                  <span className="shrink-0 rounded bg-black px-2.5 py-1 text-xs font-bold text-accent">-{percent}%</span>
                </div>
                {business.city ? <p className="mt-1 flex items-center gap-1 text-xs text-gray-500"><MapPin size={12} aria-hidden="true" /> {business.city}</p> : null}
                <p className="mt-3 text-sm font-semibold text-rose">{t("today.until", { time: formatTime(locale, endTime) })}</p>
                {business.startingPriceMinor === 0 ? (
                <p className="mt-3"><strong className="text-xl font-extrabold text-gray-900">t("home.business.freePrice")</strong></p>
              ) : business.startingPriceMinor !== null ? (
                  <p className="mt-2 flex flex-wrap items-baseline gap-2">
                    <span className="text-sm text-gray-500 line-through">{price(business.startingPriceMinor, business.currency)}</span>
                    <strong className="text-xl font-extrabold text-accent-ink">{price(Math.round(applyPercentOff(business.startingPriceMinor / 100, percent) * 100), business.currency)}</strong>
                  </p>
                ) : null}
                <span className="mt-auto pt-4 text-sm font-bold text-gray-900 underline decoration-accent decoration-2 underline-offset-4">{t("today.cta")}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
