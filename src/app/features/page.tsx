import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, CalendarClock, CalendarDays, ChevronRight, Gift, Heart, MapPinned, Search, SlidersHorizontal, Tag } from "lucide-react";
import CompetitorComparison from "@/components/marketing/CompetitorComparison";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("features.metaTitle"),
    description: t("features.metaDescription"),
  };
}

export default async function FeaturesPage() {
  const t = await serverT(marketingMessages);

  const discoveryPoints = [
    { icon: Search, text: t("features.discover.p1") },
    { icon: MapPinned, text: t("features.discover.p2") },
    { icon: SlidersHorizontal, text: t("features.discover.p3") },
  ];

  const comparisonRows = [
    { label: t("features.compare.services.label"), text: t("features.compare.services.text") },
    { label: t("features.compare.price.label"), text: t("features.compare.price.text") },
    { label: t("features.compare.location.label"), text: t("features.compare.location.text") },
    { label: t("features.compare.trust.label"), text: t("features.compare.trust.text") },
    { label: t("features.compare.availability.label"), text: t("features.compare.availability.text") },
  ];

  const customerFeatures = [
    { icon: CalendarDays, title: t("features.more.bookings.title"), text: t("features.more.bookings.text"), href: "/customer/dashboard" },
    { icon: Tag, title: t("features.more.offers.title"), text: t("features.more.offers.text"), href: "/offers" },
    { icon: Gift, title: t("features.more.giftCards.title"), text: t("features.more.giftCards.text"), href: "/gift-cards" },
    { icon: Heart, title: t("features.more.loyalty.title"), text: t("features.more.loyalty.text"), href: "/customer/dashboard" },
  ];

  return (
    <main className="bg-white text-black">
      <section className="grid min-h-[610px] overflow-hidden border-b border-gray-100 lg:grid-cols-2">
        <div className="flex items-center px-6 py-14 sm:py-24 sm:px-10 lg:px-[8vw]">
          <div className="max-w-xl">
            <h1 className="t-h1">{t("features.hero.title")}</h1>
            <p className="mt-6 max-w-lg text-lg leading-8 text-gray-600">{t("features.hero.sub")}</p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link href="/discover" className="inline-flex min-h-12 items-center justify-center gap-2 rounded bg-rose px-7 py-3 font-bold text-white btn-hover"><Search size={18} /> {t("features.hero.find")}</Link>
              <Link href="/offers" className="inline-flex min-h-12 items-center justify-center gap-1 px-5 font-semibold text-gray-700 hover:text-rose">{t("features.hero.offers")} <ChevronRight size={17} /></Link>
            </div>
          </div>
        </div>
        <div className="relative min-h-[420px] lg:min-h-full">
          <Image src="/hero.jpg" alt={t("features.hero.alt")} fill preload fetchPriority="high" sizes="(max-width: 1024px) 100vw, 50vw" className="object-cover" />
          <div className="absolute inset-y-0 left-0 hidden w-24 bg-gradient-to-r from-white to-transparent lg:block" aria-hidden="true" />
        </div>
      </section>

      <section className="bg-cream px-6 py-14 sm:py-20 sm:px-10 lg:px-[8vw] lg:py-28">
        <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[0.75fr_1.25fr]">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-rose">{t("features.discover.eyebrow")}</p>
            <h2 className="mt-4 section-title">{t("features.discover.title")}</h2>
            <p className="mt-5 text-lg leading-8 text-gray-600">{t("features.discover.sub")}</p>
            <div className="mt-8 space-y-5">
              {discoveryPoints.map(({ icon: Icon, text }) => <div key={text} className="flex items-start gap-3"><Icon size={20} className="mt-0.5 shrink-0 text-rose" /><p className="text-gray-700">{text}</p></div>)}
            </div>
          </div>
          <div className="overflow-hidden rounded-3xl border border-gray-200 bg-white p-2 shadow-xl shadow-black/5">
            <Image src="/features-discover-map.png" alt={t("features.discover.alt")} width={1280} height={720} sizes="(max-width: 1024px) 100vw, 58vw" className="h-auto w-full rounded-2xl" />
          </div>
        </div>
      </section>

      <section className="px-6 py-14 sm:py-20 sm:px-10 lg:px-[8vw] lg:py-28">
        <div className="mx-auto grid max-w-7xl items-center gap-14 lg:grid-cols-2">
          <div className="overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-lg shadow-black/5">
            <div className="border-b border-gray-100 px-6 py-5"><p className="font-bold">{t("features.compare.panelTitle")}</p><p className="mt-1 text-sm text-gray-500">{t("features.compare.panelSub")}</p></div>
            <div className="divide-y divide-gray-100">
              {comparisonRows.map((row) => <div key={row.label} className="grid gap-1 px-6 py-4 sm:grid-cols-[8rem_1fr]"><p className="font-bold text-gray-950">{row.label}</p><p className="text-sm leading-6 text-gray-600">{row.text}</p></div>)}
            </div>
          </div>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-rose">{t("features.compare.eyebrow")}</p>
            <h2 className="mt-4 section-title">{t("features.compare.title")}</h2>
            <p className="mt-5 max-w-xl text-lg leading-8 text-gray-600">{t("features.compare.sub")}</p>
            <div className="mt-7 flex items-start gap-3 rounded-2xl bg-[#f7f7f7] p-5"><BadgeCheck className="mt-0.5 shrink-0 text-rose" size={22} /><div><p className="font-bold">{t("features.compare.verifiedTitle")}</p><p className="mt-1 text-sm leading-6 text-gray-600">{t("features.compare.verifiedBody")}</p></div></div>
            <div className="mt-4 flex items-start gap-3 rounded-2xl bg-[#f7f7f7] p-5"><CalendarClock className="mt-0.5 shrink-0 text-rose" size={22} /><div><p className="font-bold">{t("features.compare.choicesTitle")}</p><p className="mt-1 text-sm leading-6 text-gray-600">{t("features.compare.choicesBody")}</p></div></div>
          </div>
        </div>
      </section>

      <section data-on-dark className="bg-black px-6 py-14 text-white sm:px-10 sm:py-20 lg:px-[8vw] lg:py-24">
        <div className="mx-auto max-w-6xl">
          <h2 className="section-title">{t("features.more.title")}</h2>
          <div className="mt-10 divide-y divide-white/15 border-y border-white/15">
            {customerFeatures.map(({ icon: Icon, title, text, href }) => <Link key={title} href={href} className="group flex items-center gap-5 py-6"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-accent/70 text-accent"><Icon size={21} /></span><span className="min-w-0 flex-1"><span className="block text-xl font-semibold">{title}</span><span className="mt-1 block text-sm leading-6 text-white/75">{text}</span></span><ChevronRight className="shrink-0 transition group-hover:translate-x-1 group-hover:text-accent" /></Link>)}
          </div>
        </div>
      </section>

      <section className="bg-neutral-50">
        <p className="mx-auto max-w-3xl px-6 pt-8 text-center text-sm font-semibold text-gray-600">
          {t("features.comparisonNote")}
        </p>
        <CompetitorComparison />
      </section>

      <section data-on-dark className="border-t border-white/10 bg-black px-6 py-14 text-center text-white sm:py-20">
        <h2 className="section-title">{t("features.final.title")}</h2>
        <p className="mx-auto mt-4 max-w-2xl text-white/80">{t("features.final.sub")}</p>
        <Link href="/discover" className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded bg-accent px-8 py-3 font-bold text-black btn-hover-gold"><Search size={18} /> {t("features.hero.find")}</Link>
      </section>
    </main>
  );
}
