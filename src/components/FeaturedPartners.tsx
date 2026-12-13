"use client";

import { formatServicePrice } from "@/lib/i18n/format";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, CalendarClock, MapPin, Star, Zap } from "lucide-react";
import { bestOffPeakPercent, type OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { businessPath } from "@/lib/businessPath";
import { useT } from "@/context/LocaleContext";
import { availabilityLabelKeys, categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { fetchPublicBusinesses } from "@/lib/publicBusinessesClient";
import { optimizableImageSrc } from "@/lib/businessImages";

type PublicBusiness = {
  id: string;
  slug?: string;
  businessName: string;
  primaryCategory: string;
  otherCategory?: string;
  city: string;
  borough: string;
  postcode: string;
  headerImage: string;
  logo: string;
  rating: number;
  ratingCount: number;
  verified: boolean;
  startingPriceMinor: number | null;
  currency: string;
  nextAvailabilityLabel: string;
  deliveryModes: string[];
  /** Live paid homepage slot. Ranked first, and labelled as paid placement. */
  homepagePlacement?: boolean;
  offPeakDiscounts?: OffPeakDiscountRule[];
};

// `noPrice` is the already-translated fallback: the currency branch below is
// about the market the business trades in, not the language of the page.
function priceLabel(amountMinor: number | null, currency: string, noPrice: string, freeLabel: string) {
  if (amountMinor === null) return noPrice;
  // A free cheapest service reads "Free", never "£0" (r28).
  return formatServicePrice(amountMinor, currency, freeLabel);
}

export default function FeaturedPartners() {
  const t = useT(homeMessages);
  const [businesses, setBusinesses] = useState<PublicBusiness[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchPublicBusinesses<PublicBusiness>()
      .then((businesses) => ({ businesses }))
      .then((payload) => {
        // Homepage placement is a paid slot, so it has to survive this re-sort -
        // ranking purely by rating here would silently discard what a business
        // just paid for. Everything else still ranks on rating.
        const list = (payload.businesses || [])
          .toSorted((a: PublicBusiness, b: PublicBusiness) =>
            (Number(b.homepagePlacement === true) - Number(a.homepagePlacement === true)) ||
            (b.ratingCount - a.ratingCount) ||
            (b.rating - a.rating))
          .slice(0, 6);
        if (!cancelled) setBusinesses(list);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  if (!businesses.length) return null;

  const categoryLabel = (value: string) => {
    const key = categoryLabelKey(value);
    return key ? t(key) : value;
  };
  // The API renders availabilityLabel() server-side in English. Until it
  // returns a code, the four known strings are translated here.
  const availabilityText = (label: string) => {
    const key = availabilityLabelKeys[label];
    return key ? t(key) : label;
  };

  return (
    <section className="bg-white py-14 md:py-20" aria-labelledby="available-to-book">
      <div className="mx-auto max-w-6xl px-5 md:px-6">
        <div className="mb-8 flex flex-col justify-between gap-4 md:mb-10 md:flex-row md:items-end">
          <div><p className="eyebrow mb-2 text-rose">{t("featured.eyebrow")}</p><h2 id="available-to-book" className="section-title">{t("featured.title")}</h2><p className="section-lede">{t("featured.subtitle")}</p></div>
          <Link href="/discover" className="inline-flex min-h-[44px] items-center self-start font-semibold underline decoration-accent decoration-2 underline-offset-4 md:self-auto">{t("featured.viewAll")}</Link>
        </div>
        {/* Flex, not grid: a short last row (or only one or two providers) sits centred instead of hugging the left edge. */}
        <div className="flex flex-wrap justify-center gap-7">
          {businesses.map((business, index) => (
            <Link href={businessPath(business)} key={business.id} className="group flex w-full flex-col overflow-hidden rounded-3xl border border-gray-100 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md md:w-[calc((100%-3.5rem)/3)]">
              <div className="relative aspect-[4/3] overflow-hidden bg-gray-100">
                {business.headerImage || business.logo ? <Image src={business.headerImage || business.logo} alt={business.businessName} fill sizes="(max-width: 768px) 100vw, 33vw" className="object-cover transition duration-700 group-hover:scale-105" unoptimized={!optimizableImageSrc(business.headerImage || business.logo)} loading={index === 0 ? "eager" : "lazy"} fetchPriority={index === 0 ? "high" : "auto"} /> : <Image src="/hero.jpg" alt="" fill sizes="(max-width: 768px) 100vw, 33vw" className="object-cover" />}
                {business.verified ? <span className="absolute left-4 top-4 flex items-center gap-1 rounded bg-white/95 px-3 py-1.5 text-xs font-bold shadow"><BadgeCheck size={14} className="text-accent-ink" /> {t("featured.verified")}</span> : null}
                {/* Paid placement has to be disclosed wherever it changes the order. */}
                {business.homepagePlacement ? <span className="absolute right-4 top-4 rounded bg-black/75 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-white backdrop-blur-sm">{t("listing.promoted")}</span> : null}
              </div>
              <div className="flex flex-1 flex-col p-6">
                <p className="text-xs font-bold uppercase tracking-wider text-accent-ink">{business.otherCategory || categoryLabel(business.primaryCategory)}</p>
                <div className="mt-1 flex items-start justify-between gap-3"><h3 className="text-2xl font-playfair font-bold group-hover:text-accent-ink">{business.businessName}</h3>{business.ratingCount ? <span className="flex items-center gap-1 text-sm font-bold"><Star size={15} className="fill-amber-400 text-amber-400" />{business.rating.toFixed(1)} <span className="font-normal text-gray-500">({business.ratingCount})</span></span> : null}</div>
                <p className="mt-3 flex items-center gap-2 text-sm text-gray-600"><MapPin size={15} className="text-accent-ink" /> {[business.city || business.borough, business.postcode].filter(Boolean).join(", ") || t("listing.serviceArea")}</p>
                <div className="mt-5 grid grid-cols-2 gap-3 rounded-2xl bg-[#f7f7f7] p-4 text-sm"><div className={availabilityText(business.nextAvailabilityLabel || "") ? undefined : "col-span-2"}><span className="block text-xs text-gray-500">{t("featured.from")}</span><strong>{priceLabel(business.startingPriceMinor, business.currency, t("listing.seeServices"), t("home.business.freePrice"))}</strong></div>{availabilityText(business.nextAvailabilityLabel || "") ? <div><span className="block text-xs text-gray-500">{t("featured.availability")}</span><strong className="flex items-center gap-1"><CalendarClock size={14} />{availabilityText(business.nextAvailabilityLabel || "")}</strong></div> : null}</div>
                {bestOffPeakPercent(business.offPeakDiscounts) > 0 ? <span className="mt-4 inline-flex items-center gap-1 rounded bg-black px-2.5 py-1 text-xs font-bold text-accent"><Zap size={12} aria-hidden="true" /> {t("listing.quietTime", { percent: bestOffPeakPercent(business.offPeakDiscounts) })}</span> : null}
                <div className="mt-auto pt-5"><span className="block rounded bg-black px-5 py-3 text-center font-semibold text-white group-hover:bg-accent group-hover:text-black">{t("listing.viewServices")}</span></div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
