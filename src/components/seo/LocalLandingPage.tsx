import Image from "next/image";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import { MapPin, Percent, Star } from "lucide-react";

import { FAQAccordion } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { localSeoMessages } from "@/lib/i18n/messages/localSeo";
import {
  capFirst,
  copyVars,
  countCombos,
  dealSummary,
  discoverHref,
  localSeoPath,
  marketKey,
  matchBusinesses,
  type SeoBusiness,
  type SeoPlace,
} from "@/lib/seo/localSeo";
import { getSeoBusinesses } from "@/lib/seo/localSeoServer";
import { absoluteUrl, buildLocalSeoCopy } from "@/lib/seo/localSeoCopy";

const linkClass =
  "inline-flex min-h-[44px] items-center rounded border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-800 transition btn-hover";

function jsonLd(data: unknown) {
  // "<" is escaped so a business name can never close the script element.
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}

export async function LocalLandingPage({ place }: { place: SeoPlace }) {
  const locale = await getServerLocale();
  const t = await serverT(localSeoMessages);
  const all = await getSeoBusinesses();
  const businesses = matchBusinesses(all, place);
  const copy = await buildLocalSeoCopy(place, businesses.length, locale);
  const vars = copyVars(place, locale);
  const market = marketKey(place.city);
  const deals = dealSummary(businesses);
  const combos = countCombos(all);
  const { category, city, area } = place;

  // Sibling links - only to pages that actually have listings.
  const otherCategories = combos.filter((c) => c.city === city && c.area === area && c.category !== category);
  // On a city page: every borough with listings. On a borough page: its siblings.
  const areaSiblings = combos.filter((c) => c.category === category && c.city === city && c.area && c.area !== area);
  const otherCities = combos.filter((c) => c.category === category && !c.area && c.city !== city);
  const cityPageLink = area ? { vars: copyVars({ category, city }, locale), path: localSeoPath(category, city) } : null;

  const listPath = "/business/start";
  const breadcrumb = [
    { name: t("localSeo.crumb.services"), path: "/services" },
    ...(area ? [{ name: t("localSeo.crumb.city", copyVars({ category, city }, locale)), path: localSeoPath(category, city) }] : []),
    { name: t("localSeo.crumb.city", vars), path: localSeoPath(category, city, area) },
  ];

  const faqs = [
    {
      q: t("localSeo.faq.q1", vars),
      a: businesses.length > 0
        ? t("localSeo.faq.a1.some", { ...vars, count: businesses.length })
        : t("localSeo.faq.a1.empty", vars),
    },
    { q: t("localSeo.faq.q2", vars), a: t("localSeo.faq.a2") },
    {
      q: t("localSeo.faq.q3", vars),
      a: deals.count > 0
        ? t("localSeo.faq.a3.some", { count: deals.count, percent: deals.percent })
        : t("localSeo.faq.a3.none"),
    },
    { q: t("localSeo.faq.q4"), a: t("localSeo.faq.a4") },
  ];

  const pageUrl = absoluteUrl(localSeoPath(category, city, area));
  const graph = [
    {
      "@type": "BreadcrumbList",
      itemListElement: breadcrumb.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        item: absoluteUrl(item.path),
      })),
    },
    {
      "@type": "FAQPage",
      mainEntity: faqs.map((faq) => ({
        "@type": "Question",
        name: faq.q,
        acceptedAnswer: { "@type": "Answer", text: faq.a },
      })),
    },
    ...(businesses.length > 0
      ? [{
          "@type": "ItemList",
          name: copy.h1,
          url: pageUrl,
          numberOfItems: businesses.length,
          itemListElement: businesses.map((business, index) => ({
            "@type": "ListItem",
            position: index + 1,
            item: localBusinessLd(business, place),
          })),
        }]
      : []),
  ];

  return (
    <main className="min-h-screen bg-background">
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({ "@context": "https://schema.org", "@graph": graph })} />

      <section className="bg-black text-white" data-on-dark>
        <div className="container-page py-12 md:py-20">
          <nav aria-label={t("localSeo.crumb.aria")} className="mb-6 text-sm text-white/70">
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {breadcrumb.map((item, index) => (
                <li key={item.path} className="flex items-center gap-2">
                  {index > 0 ? <span aria-hidden="true">/</span> : null}
                  {index === breadcrumb.length - 1
                    ? <span aria-current="page" className="text-white">{item.name}</span>
                    : <Link href={item.path} className="inline-flex min-h-[44px] items-center underline-offset-4 hover:underline">{item.name}</Link>}
                </li>
              ))}
            </ol>
          </nav>
          {/* Gold on black: the dark-gold ink is for white backgrounds only. */}
          <p className="eyebrow mb-4">{t(`localSeo.eyebrow.${market}`)}</p>
          <h1 className="t-h1">{copy.h1}</h1>
          <p className="t-lead mt-5 text-white/80">{copy.intro}</p>
          {/* With no listings yet the actions live in the one empty state below. */}
          {businesses.length > 0 ? (
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={discoverHref({ category, city, area })} className="btn-gold">{t("localSeo.cta.browse")}</Link>
              <Link href={listPath} className="btn-outline-dark">{t("localSeo.cta.list")}</Link>
            </div>
          ) : null}
        </div>
      </section>

      {businesses.length > 0 ? (
        <section className="container-page py-12 md:py-16">
          <h2 className="section-title">{t("localSeo.listed.title")}</h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {businesses.map((business) => (
              <li key={business.id} className="card-soft overflow-hidden rounded-2xl bg-white">
                <Link href={`/business/${encodeURIComponent(business.handle)}`} className="flex h-full gap-4 p-4">
                  <span className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-cream">
                    {business.image ? <Image src={business.image} alt="" fill sizes="80px" className="object-cover" unoptimized /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold text-black">{business.name}</span>
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-gray-600">
                      <MapPin size={13} className="shrink-0 text-accent-ink" aria-hidden="true" />
                      <span className="truncate">{[business.area, business.city].filter(Boolean).join(", ")}</span>
                    </span>
                    {business.ratingCount > 0 ? (
                      <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-gray-700">
                        <Star size={13} className="fill-accent text-accent" aria-hidden="true" />
                        {business.rating.toFixed(1)}
                        <span className="font-normal text-gray-500">({t("localSeo.card.reviews", { count: business.ratingCount })})</span>
                      </span>
                    ) : null}
                    {business.quietPercent > 0 ? (
                      <span className="mt-2 inline-flex items-center gap-1 rounded bg-cream px-2.5 py-1 text-xs font-semibold text-rose">
                        <Percent size={12} aria-hidden="true" />
                        {t("localSeo.card.quiet", { percent: business.quietPercent })}
                      </span>
                    ) : null}
                    <span className="mt-2 block text-xs font-bold text-rose">{t("localSeo.card.view")}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="container-page py-12 md:py-16">
          <EmptyState
            title={t("localSeo.empty.title")}
            body={t("localSeo.empty.body", vars)}
            primary={<Link href={discoverHref({ category, city, area })} className="btn-rose w-full sm:w-auto">{t("localSeo.cta.browse")}</Link>}
            secondary={<Link href={listPath} className="btn-link">{t("localSeo.cta.list")}</Link>}
          />
        </section>
      )}

      {deals.count > 0 ? (
        <section className="container-page pb-12">
          <div className="card-soft p-6 md:p-8">
            <h2 className="t-h3">{t("localSeo.deals.title", vars)}</h2>
            <p className="mt-2 text-gray-700">{t("localSeo.deals.body", { count: deals.count, percent: deals.percent })}</p>
            <Link href="/offers" className="btn-rose mt-4">{t("localSeo.deals.cta")}</Link>
          </div>
        </section>
      ) : null}

      {(otherCategories.length > 0 || areaSiblings.length > 0 || otherCities.length > 0 || cityPageLink) ? (
        <section className="container-page space-y-10 border-t border-black/[.08] py-12">
          {cityPageLink ? (
            <div>
              <Link href={cityPageLink.path} className={linkClass}>
                {t("localSeo.crumb.city", cityPageLink.vars)}
              </Link>
            </div>
          ) : null}
          {areaSiblings.length > 0 ? (
            <div>
              <h2 className="t-h3">{t("localSeo.more.areas", vars)}</h2>
              <ul className="mt-4 flex flex-wrap gap-2">
                {areaSiblings.map((c) => (
                  <li key={c.area!.slug}><Link href={localSeoPath(category, city, c.area)} className={linkClass}>{c.area!.name}</Link></li>
                ))}
              </ul>
            </div>
          ) : null}
          {otherCategories.length > 0 ? (
            <div>
              <h2 className="t-h3">{t("localSeo.more.categories", vars)}</h2>
              <ul className="mt-4 flex flex-wrap gap-2">
                {otherCategories.map((c) => (
                  <li key={c.category.slug}>
                    <Link href={localSeoPath(c.category, city, area)} className={linkClass}>
                      {capFirst(locale === "tr" ? c.category.trPlural : c.category.enPlural, locale)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {otherCities.length > 0 ? (
            <div>
              <h2 className="t-h3">{t("localSeo.more.cities", vars)}</h2>
              <ul className="mt-4 flex flex-wrap gap-2">
                {otherCities.map((c) => (
                  <li key={c.city.slug}>
                    <Link href={localSeoPath(category, c.city)} className={linkClass}>{locale === "tr" ? c.city.trName : c.city.name}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      <FAQAccordion faqs={faqs} />
    </main>
  );
}

function localBusinessLd(business: SeoBusiness, place: SeoPlace) {
  return {
    "@type": "LocalBusiness",
    name: business.name,
    url: absoluteUrl(`/business/${encodeURIComponent(business.handle)}`),
    ...(business.image ? { image: business.image } : {}),
    address: {
      "@type": "PostalAddress",
      addressLocality: business.area || business.city || place.city.name,
      addressCountry: place.city.country,
    },
    ...(business.ratingCount > 0
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: Number(business.rating.toFixed(1)), reviewCount: business.ratingCount } }
      : {}),
  };
}
