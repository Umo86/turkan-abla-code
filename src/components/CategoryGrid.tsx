"use client";

import Image from "next/image";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { serviceCategories } from "@/lib/constants";
import { useT } from "@/context/LocaleContext";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";

// `category` is the stored English value that goes into the query string and is
// compared against business records. Only `nameKey` / `descKey` are translated.
const featuredCategories = [
  { category: "Hair Styling", image: "/hero.jpg", nameKey: "categories.tile.hair.name", descKey: "categories.tile.hair.desc" },
  { category: "Spa & Massage", image: "/massage.jpg", nameKey: "categories.tile.spa.name", descKey: "categories.tile.spa.desc" },
  { category: "Nails", image: "/nails.jpg", nameKey: "categories.tile.nails.name", descKey: "categories.tile.nails.desc" },
  { category: "Facials & Skin", image: "/facials.jpg", nameKey: "categories.tile.skin.name", descKey: "categories.tile.skin.desc" },
] as const;

export default function CategoryGrid() {
  const t = useT(homeMessages);

  const serviceList = (className: string) => (
    <ul className={className}>
      {serviceCategories.map(cat => {
        const labelKey = categoryLabelKey(cat);
        return (
          <li key={cat} className="border-b border-black/[.08] last:border-b-0 md:last:border-b">
            <Link href={`/discover?category=${encodeURIComponent(cat)}`} className="group flex min-h-[48px] items-center justify-between gap-2 text-[15px] text-gray-800 hover:text-ink">
              <span className="group-hover:underline group-hover:underline-offset-4">{labelKey ? t(labelKey) : cat}</span>
              <span aria-hidden="true" className="text-gray-400 transition group-hover:translate-x-0.5 group-hover:text-ink">→</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <section className="bg-white py-16 md:py-20">
      <div className="container-page">
        <div className="mb-8 flex items-end justify-between gap-6 md:mb-12">
          <div>
            <h2 className="section-title">{t("categories.title")}</h2>
            <p className="section-lede">{t("categories.subtitle")}</p>
          </div>
          <Link href="/discover" className="hidden min-h-[44px] items-center whitespace-nowrap font-semibold underline decoration-accent decoration-2 underline-offset-4 md:inline-flex">{t("categories.viewAll")}</Link>
        </div>

        <div className="mb-10 grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-6 md:mb-20 lg:grid-cols-4">
          {featuredCategories.map((cat, i) => (
            <Link href={`/discover?category=${encodeURIComponent(cat.category)}`} key={i} className="group">
              <div className="relative mb-4 aspect-[4/5] overflow-hidden bg-gray-100">
                <Image
                  src={cat.image}
                  alt={t(cat.nameKey)}
                  fill
                  sizes="(min-width: 1024px) 270px, 50vw"
                  className="object-cover transition-opacity duration-300 group-hover:opacity-90"
                />
              </div>
              <h3 className="t-h3 group-hover:underline group-hover:underline-offset-4">{t(cat.nameKey)}</h3>
              <p className="mt-1 text-sm text-gray-600">{t(cat.descKey)}</p>
            </Link>
          ))}
        </div>

        {/* All services: a tidy list. On phones it opens from one row so the
            page is not 12 rows longer; from 768px it is always shown. */}
        <details className="group border-y border-black/[.08] md:hidden">
          <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
            <span className="t-h3">{t("categories.allServices")}</span>
            <ChevronDown size={20} className="transition group-open:rotate-180" aria-hidden="true" />
          </summary>
          {serviceList("grid grid-cols-2 gap-x-6 border-t border-black/[.08]")}
        </details>
        <div className="hidden gap-6 md:grid lg:grid-cols-12">
          <h3 className="t-h3 lg:col-span-3">{t("categories.allServices")}</h3>
          {serviceList("grid grid-cols-3 gap-x-6 border-t border-black/[.08] lg:col-span-9 lg:grid-cols-4")}
        </div>
        <Link href="/discover" className="mt-6 inline-flex min-h-[44px] items-center font-semibold underline decoration-accent decoration-2 underline-offset-4 md:hidden">{t("categories.viewAll")}</Link>
      </div>
    </section>
  );
}
