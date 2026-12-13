import type { Metadata } from "next";
import Link from "next/link";
import { serviceCategories } from "@/lib/constants";
import { Hero, StepList, FAQAccordion, CTABand } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { localSeoMessages } from "@/lib/i18n/messages/localSeo";
import { getServerLocale } from "@/utils/locale";
import {
  SEO_CATEGORIES, copyVars, countCombos, localSeoPath,
  type SeoCategory, type SeoCity,
} from "@/lib/seo/localSeo";
import { getSeoBusinesses } from "@/lib/seo/localSeoServer";

type Popular = { category: SeoCategory; city: SeoCity };

/**
 * "Popular searches": the busiest category x city (London boroughs excluded
 * here - they are reachable from the city page) by listing count. Only
 * combinations with published listings (countCombos), so a city with no
 * listing is never suggested (r33, the same rule as the search boxes). With
 * no data yet, or if the lookup fails, the block is not shown.
 */
async function popularSearches(): Promise<Popular[]> {
  try {
    return countCombos(await getSeoBusinesses())
      .filter((combo) => !combo.area)
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map(({ category, city }) => ({ category, city }));
  } catch (error) {
    console.error("services: popular searches skipped", error);
    return [];
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("services.metaTitle"),
    description: t("services.metaDescription"),
  };
}

export default async function ServicesPage() {
  const t = await serverT(marketingMessages);
  const tHome = await serverT(homeMessages);
  const tSeo = await serverT(localSeoMessages);
  const locale = await getServerLocale();
  const popular = await popularSearches();

  return (
    <main className="bg-[#f7f7f7] min-h-screen">
      <Hero
        backgroundImage="/vogue_hair.jpg"
        eyebrow={t("services.eyebrow")}
        headline={t("services.headline")}
        sub={t("services.sub")}
        primaryLabel={t("services.primary")}
        primaryHref="/discover"
        secondaryLabel={t("services.secondary")}
        secondaryHref="/customer?mode=register"
      />

      <section className="max-w-6xl mx-auto px-4 py-14">
        {/*
          The category VALUE is data: it goes into ?category= and is compared
          server-side, so the href always carries the English string. Only the
          visible label is translated - the same split /discover and
          CategoryGrid already use via categoryLabelKey().
        */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {serviceCategories.filter((category) => category !== "Other").map((category) => {
            const labelKey = categoryLabelKey(category);
            return (
              <Link
                key={category}
                href={`/discover?category=${encodeURIComponent(category)}`}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 text-center font-bold hover:border-accent hover:text-accent-ink transition"
              >
                {labelKey ? tHome(labelKey) : category}
              </Link>
            );
          })}
        </div>
        <p className="text-center mt-10">
          <Link href="/discover" className="text-accent-ink font-bold hover:underline">{t("services.browseAll")}</Link>
        </p>
      </section>

      {popular.length > 0 && SEO_CATEGORIES.length > 0 ? (
        <section className="max-w-6xl mx-auto px-4 pb-14" aria-labelledby="popular-searches">
          <h2 id="popular-searches" className="section-title text-center">{tSeo("localSeo.popular.title")}</h2>
          <p className="section-lede text-center max-w-2xl mx-auto">{tSeo("localSeo.popular.sub")}</p>
          <ul className="mt-6 flex flex-wrap justify-center gap-2">
            {popular.map(({ category, city }) => (
              <li key={`${category.slug}/${city.slug}`}>
                <Link
                  href={localSeoPath(category, city)}
                  className="inline-flex min-h-[44px] items-center rounded border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-800 transition btn-hover"
                >
                  {tSeo("localSeo.crumb.city", copyVars({ category, city }, locale))}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <StepList
        title={t("services.steps.title")}
        steps={[
          { step: t("services.step1.title"), body: t("services.step1.body") },
          { step: t("services.step2.title"), body: t("services.step2.body") },
          { step: t("services.step3.title"), body: t("services.step3.body") },
          { step: t("services.step4.title"), body: t("services.step4.body") },
        ]}
      />

      <FAQAccordion
        faqs={[
          { q: t("services.faq1.q"), a: t("services.faq1.a") },
          { q: t("services.faq2.q"), a: t("services.faq2.a") },
          { q: t("services.faq3.q"), a: t("services.faq3.a") },
          { q: t("services.faq4.q"), a: t("services.faq4.a") },
        ]}
      />

      <CTABand
        headline={t("services.cta.headline")}
        sub={t("services.cta.sub")}
        primaryLabel={t("services.cta.label")}
        primaryHref="/business/start"
      />
    </main>
  );
}
