"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Clock, Flame, Gift, Lock, MapPin, Repeat, RotateCcw, Sparkles, Tag, TrendingUp, Zap } from "lucide-react";
import { offerImageFor } from "@/lib/offerImages";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { useT } from "@/context/LocaleContext";
import type { HomeT } from "@/lib/i18n/messages/home";
import { homeMessages } from "@/lib/i18n/messages/home";
import { businessPath } from "@/lib/businessPath";
import QuietTimeDeals, { useQuietTimeDeals } from "@/components/QuietTimeDeals";
import { normalizeCurrency, type SupportedCurrency } from "@/lib/markets";

type PublicOffer = {
  id: string;
  businessId: string;
  businessSlug?: string;
  businessName: string;
  businessLocation: string;
  title: string;
  description: string;
  originalPrice: number;
  discountedPrice: number;
  currency: SupportedCurrency;
  expiresAt: string;
  remaining: number | null;
  offerType: "services" | "giftcard" | "package";
  services: { name: string; duration: number }[];
  isFlashSale: boolean;
  sessionCount: number | null;
  savingPercent: number;
  imageUrl: string;
  businessImage: string;
  isBoosted: boolean;
};

type SortKey = "ending" | "saving" | "price";

// `key` is state, never displayed. `labelKey` is the dictionary entry.
const SORTS = [
  { key: "ending", labelKey: "offers.sort.ending" },
  { key: "saving", labelKey: "offers.sort.saving" },
  { key: "price", labelKey: "offers.sort.price" },
] as const satisfies readonly { key: SortKey; labelKey: string }[];

const TYPES = [
  { key: "all", labelKey: "offers.type.all", emptyKey: "offers.none.all" },
  { key: "services", labelKey: "offers.type.services", emptyKey: "offers.none.services" },
  { key: "package", labelKey: "offers.type.package", emptyKey: "offers.none.package" },
  { key: "giftcard", labelKey: "offers.type.giftcard", emptyKey: "offers.none.giftcard" },
] as const;

function countdown(t: HomeT, expiresAt: string, now: number) {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return { text: t("offers.countdown.ended"), urgent: true };
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  if (days > 0) return { text: t("offers.countdown.days", { days, hours }), urgent: false };
  if (hours > 0) return { text: t("offers.countdown.hours", { hours, minutes }), urgent: hours < 12 };
  return { text: t("offers.countdown.minutes", { minutes, seconds }), urgent: true };
}

function money(value: number, currency: string) {
  return new Intl.NumberFormat(normalizeCurrency(currency) === "TRY" ? "tr-TR" : "en-GB", {
    style: "currency",
    currency,
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
}

function TypeBadge({ offer }: { offer: PublicOffer }) {
  const t = useT(homeMessages);
  if (offer.offerType === "giftcard") return <span className="flex items-center gap-1 text-xs font-bold text-accent-ink"><Gift size={13} /> {t("offers.badge.giftcard")}</span>;
  if (offer.offerType === "package") return <span className="flex items-center gap-1 text-xs font-bold text-accent-ink"><Repeat size={13} /> {t("offers.badge.sessions", { count: offer.sessionCount ?? 0 })}</span>;
  if (offer.services.length > 1) return <span className="flex items-center gap-1 text-xs font-bold text-accent-ink"><Sparkles size={13} /> {t("offers.badge.bundle")}</span>;
  return null;
}

/** Large hero treatment for offers a business has paid to feature. */
function FeaturedCard({ offer, now }: { offer: PublicOffer; now: number }) {
  const t = useT(homeMessages);
  const time = countdown(t, offer.expiresAt, now);
  return (
    <article className="group relative overflow-hidden rounded-3xl bg-black text-white shadow-xl">
      <Image src={offerImageFor(offer)} alt="" fill sizes="(max-width: 1024px) 100vw, 50vw" className="object-cover opacity-55 transition duration-700 group-hover:scale-105" unoptimized />
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/70 to-black/20" />

      <div className="absolute left-5 top-5 flex flex-wrap items-center gap-2">
        <span className="rounded bg-accent px-3 py-1.5 text-sm font-extrabold text-black shadow-lg">{t("offers.save", { percent: offer.savingPercent })}</span>
        {offer.isFlashSale ? <span className="flex items-center gap-1 rounded bg-red-600 px-3 py-1.5 text-xs font-bold"><Zap size={12} /> {t("offers.flashSale")}</span> : null}
      </div>
      {/* Paid placement is disclosed wherever payment influences ranking. */}
      <span className="absolute right-5 top-5 rounded bg-white/15 px-3 py-1.5 text-xs font-bold uppercase tracking-wider backdrop-blur-sm">{t("listing.promoted")}</span>

      <div className="relative z-10 flex min-h-[26rem] flex-col justify-end p-6 md:p-8">
        <Link href={businessPath({ id: offer.businessId, slug: offer.businessSlug })} className="text-xs font-bold uppercase tracking-widest text-accent-ink hover:underline">{offer.businessName}</Link>
        {offer.businessLocation ? <p className="mt-1.5 flex items-center gap-1.5 text-sm text-white/70"><MapPin size={14} /> {offer.businessLocation}</p> : null}

        <h3 className="mt-3 font-playfair text-3xl font-bold leading-tight md:text-4xl">
          <Link href={`/offers/${offer.id}`} className="hover:underline">{offer.title}</Link>
        </h3>
        <p className="mt-3 line-clamp-2 max-w-xl text-sm text-white/75">{offer.description}</p>

        <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="block text-sm text-white/50 line-through">{money(offer.originalPrice, offer.currency)}</span>
            <strong className="text-4xl font-extrabold md:text-5xl">{money(offer.discountedPrice, offer.currency)}</strong>
          </div>
          <span className={`flex items-center gap-1.5 rounded px-4 py-2 text-sm font-bold ${time.urgent ? "bg-red-600 text-white" : "bg-white/15 text-white backdrop-blur-sm"}`}>
            <Clock size={15} /> {time.text}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link href={`/offers/${offer.id}`} className="flex items-center gap-2 rounded bg-accent px-7 py-3.5 font-bold text-black transition btn-hover-gold">
            {t("offers.grab")} <ArrowRight size={17} />
          </Link>
          {offer.remaining !== null ? <span className="text-sm font-semibold text-white/70">{t("offers.remaining", { count: offer.remaining })}</span> : null}
        </div>
      </div>
    </article>
  );
}

function OfferCard({ offer, now }: { offer: PublicOffer; now: number }) {
  const t = useT(homeMessages);
  const time = countdown(t, offer.expiresAt, now);
  return (
    <article className="group flex flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-xl">
      <Link href={`/offers/${offer.id}`} className="relative block aspect-[16/10] overflow-hidden bg-gray-100">
        <Image src={offerImageFor(offer)} alt={offer.title} fill sizes="(max-width: 768px) 100vw, 380px" className="object-cover transition duration-500 group-hover:scale-105" unoptimized />
        <span className="absolute left-4 top-4 rounded bg-accent px-3 py-1.5 text-sm font-extrabold text-black shadow-lg">{t("offers.saveShort", { percent: offer.savingPercent })}</span>
        {offer.isFlashSale ? <span className="absolute right-4 top-4 flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-xs font-bold text-white"><Zap size={12} /> {t("offers.flashShort")}</span> : null}
        <span className={`absolute bottom-4 right-4 flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-bold ${time.urgent ? "bg-red-600 text-white" : "bg-white/90 text-gray-800 backdrop-blur-sm"}`}>
          <Clock size={13} /> {time.text}
        </span>
      </Link>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between gap-2">
          <Link href={businessPath({ id: offer.businessId, slug: offer.businessSlug })} className="truncate text-xs font-bold uppercase tracking-widest text-accent-ink hover:underline">{offer.businessName}</Link>
          <TypeBadge offer={offer} />
        </div>
        {offer.businessLocation ? <p className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-500"><MapPin size={13} /> {offer.businessLocation}</p> : null}

        <h3 className="mt-2.5 text-xl font-bold leading-snug text-gray-900 group-hover:text-accent-ink">
          <Link href={`/offers/${offer.id}`}>{offer.title}</Link>
        </h3>
        <p className="mt-2 line-clamp-2 flex-1 text-sm leading-relaxed text-gray-600">{offer.description}</p>

        <div className="mt-4 flex items-end justify-between gap-3 border-t border-gray-100 pt-4">
          <div>
            <span className="block text-xs text-gray-500 line-through">{money(offer.originalPrice, offer.currency)}</span>
            <strong className="text-2xl font-extrabold text-gray-900">{money(offer.discountedPrice, offer.currency)}</strong>
          </div>
          {offer.remaining !== null ? <span className="rounded bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">{t("offers.remainingShort", { count: offer.remaining })}</span> : null}
        </div>

        <Link href={`/offers/${offer.id}`} className="mt-4 block rounded-xl bg-black py-3 text-center text-sm font-bold text-white transition group-hover:bg-accent group-hover:text-black btn-hover">
          {t("offers.viewDeal")}
        </Link>
      </div>
    </article>
  );
}

export default function SpecialOffersSection() {
  const t = useT(homeMessages);
  const [offers, setOffers] = useState<PublicOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [type, setType] = useState("all");
  const [sort, setSort] = useState<SortKey>("ending");
  const quiet = useQuietTimeDeals();
  // Signed-out visitors see 3 deals sharp and the rest blurred behind a
  // register CTA. Purely a conversion nudge (the API is public regardless), so
  // while auth is still resolving we render sharp - members must never see a
  // flash of blur.
  const { user, loading: authLoading } = useSupabaseUser();
  const isMember = Boolean(user) || authLoading;
  const FREE_VISIBLE = 3;

  // Ticking every second keeps the countdowns feeling live, which is most of the
  // urgency these cards trade on.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    fetch("/api/offers")
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((payload) => { if (!cancelled) setOffers(Array.isArray(payload.offers) ? payload.offers : []); })
      .catch(() => { if (!cancelled) { setOffers([]); setError(true); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [attempt]);

  const live = useMemo(() => offers.filter((offer) => new Date(offer.expiresAt).getTime() > now), [now, offers]);
  const featured = useMemo(() => live.filter((offer) => offer.isBoosted).slice(0, 2), [live]);

  const rest = useMemo(() => {
    const featuredIds = new Set(featured.map((offer) => offer.id));
    const filtered = live.filter((offer) => !featuredIds.has(offer.id) && (type === "all" || offer.offerType === type));
    return filtered.toSorted((a, b) => {
      if (sort === "saving") return b.savingPercent - a.savingPercent;
      if (sort === "price") return a.discountedPrice - b.discountedPrice;
      return new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime();
    });
  }, [featured, live, sort, type]);

  if (loading || (quiet.loading && !offers.length && !error)) return <div className="py-20 text-center" aria-live="polite"><div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-t-2 border-accent" /><p className="font-medium text-gray-600">{t("offers.loading")}</p></div>;
  if (error) return <div className="px-4 py-20 text-center"><RotateCcw className="mx-auto mb-4 text-accent-ink" size={36} /><h2 className="text-2xl font-bold">{t("offers.error.title")}</h2><p className="mt-2 text-gray-600">{t("offers.error.body")}</p><button type="button" onClick={() => setAttempt((value) => value + 1)} className="mt-6 rounded bg-black px-6 py-3 font-semibold text-white btn-hover">{t("offers.error.retry")}</button></div>;
  if (!live.length && quiet.deals.length) return <QuietTimeDeals deals={quiet.deals} />;
  if (!live.length) return <div className="px-4 py-20 text-center"><Tag className="mx-auto mb-4 h-16 w-16 text-gray-300" /><h2 className="text-2xl font-bold text-gray-800">{t("offers.empty.title")}</h2><p className="mt-2 text-gray-600">{t("offers.empty.body")}</p><Link href="/discover" className="mt-6 inline-block rounded bg-black px-6 py-3 font-semibold text-white btn-hover">{t("offers.empty.cta")}</Link></div>;

  const bestSaving = Math.max(...live.map((offer) => offer.savingPercent));

  return (
    <section className="bg-[#f7f7f7] py-12 md:py-16" aria-labelledby="exclusive-offers">
      <div className="mx-auto max-w-7xl px-5">
        <div className="mb-10 text-center">
          <span className="inline-flex items-center gap-2 rounded bg-accent/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-accent-ink">
            <Flame size={14} /> {t("offers.count", { count: live.length, percent: bestSaving })}
          </span>
          <h2 id="exclusive-offers" className="section-title mt-4">
            {t("offers.heading.lead")} <span className="italic text-accent-ink">{t("offers.heading.highlight")}</span>
          </h2>
          <p className="section-lede mx-auto max-w-2xl">{t("offers.intro")}</p>
        </div>

        {featured.length > 0 && (
          <div className="mb-14">
            <h3 className="mb-5 flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-gray-500">
              <TrendingUp size={16} className="text-accent-ink" /> {t("offers.featured")}
            </h3>
            <div className={`grid gap-6 ${featured.length > 1 ? "lg:grid-cols-2" : ""}`}>
              {featured.map((offer) => <FeaturedCard key={offer.id} offer={offer} now={now} />)}
            </div>
          </div>
        )}

        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {TYPES.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setType(item.key)}
                className={`min-h-[44px] rounded px-4 py-2 text-sm font-semibold transition ${type === item.key ? "bg-black text-white" : "border border-gray-200 bg-white text-gray-700 hover:border-black"}`}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm font-semibold text-gray-600">
            {t("offers.sort")}
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              className="min-h-11 rounded-xl border border-gray-200 bg-white px-3 text-sm font-semibold text-black outline-none focus:border-accent"
            >
              {SORTS.map((item) => <option key={item.key} value={item.key}>{t(item.labelKey)}</option>)}
            </select>
          </label>
        </div>

        {rest.length === 0 && featured.length > 0 && type === "all" ? null : rest.length === 0 ? (
          <div className="rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
            <Tag className="mx-auto mb-4 h-12 w-12 text-gray-300" />
            {/* A whole sentence per type, rather than lowercasing a label: a
                Turkish lowercase of a dotted capital I is not a plain i. */}
            <h3 className="text-xl font-bold text-gray-800">{t(TYPES.find((item) => item.key === type)?.emptyKey ?? "offers.none.all")}</h3>
            <button type="button" onClick={() => setType("all")} className="mt-5 rounded bg-black px-6 py-3 text-sm font-semibold text-white btn-hover">{t("offers.showAll")}</button>
          </div>
        ) : (() => {
          // The featured cards above count toward the free allowance.
          const sharpCount = isMember ? rest.length : Math.max(0, FREE_VISIBLE - featured.length);
          const sharp = rest.slice(0, sharpCount);
          const teased = rest.slice(sharpCount);
          return (
            <>
              {sharp.length > 0 && (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {sharp.map((offer) => <OfferCard key={offer.id} offer={offer} now={now} />)}
                </div>
              )}
              {teased.length > 0 && (
                <div className="relative mt-6">
                  {/* Real cards, deliberately unreadable and inert - the nudge is
                      the number of deals waiting, not their contents. */}
                  <div aria-hidden inert className="pointer-events-none grid select-none grid-cols-1 gap-6 blur-sm sm:grid-cols-2 lg:grid-cols-3">
                    {teased.map((offer) => <OfferCard key={offer.id} offer={offer} now={now} />)}
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-transparent via-[#f7f7f7]/60 to-[#f7f7f7]">
                    <div className="mx-4 max-w-md rounded-3xl border border-gray-200 bg-white p-8 text-center shadow-xl">
                      <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent-ink"><Lock size={22} /></span>
                      <h3 className="font-playfair text-2xl font-bold">{t("offers.locked.title", { count: live.length })}</h3>
                      <p className="mt-2 text-sm text-gray-600">{t("offers.locked.body")}</p>
                      <Link href="/customer?mode=register&redirect=%2Foffers" className="mt-5 inline-block rounded bg-black px-8 py-3 text-sm font-bold text-white transition btn-hover">
                        {t("offers.locked.cta")}
                      </Link>
                      <p className="mt-3 text-xs text-gray-500">
                        {t("offers.locked.member")}{" "}
                        <Link href="/customer?redirect=%2Foffers" className="font-bold underline">{t("offers.locked.signIn")}</Link>
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </div>
      <QuietTimeDeals deals={quiet.deals} />
    </section>
  );
}
