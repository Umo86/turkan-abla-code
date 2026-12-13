import Link from "next/link";
import { notFound } from "next/navigation";

import { featurePagesFor, getFeaturePage } from "@/lib/marketing/featurePages";
import { Hero, FeatureGrid, ScreenshotPlaceholder, FAQAccordion, CTABand } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import CountriesPricingNote from "@/components/marketing/CountriesPricingNote";

export default async function FeaturePage({ slug }: { slug: string }) {
  const locale = await getServerLocale();
  const content = getFeaturePage(slug, locale);
  if (!content) notFound();
  const t = await serverT(marketingMessages);
  const siblings = featurePagesFor(locale);

  return (
    <main className="bg-white">
      <Hero
        eyebrow={t("businessFeatures.eyebrow")}
        headline={content.heroHeadline}
        sub={content.heroSub}
        secondaryLabel={t("shell.seePricing")}
        secondaryHref="/pricing"
      />
      <div className="py-12">
        <ScreenshotPlaceholder label={content.screenshotLabel} />
      </div>
      <FeatureGrid title={t("shell.whatsIncluded")} items={content.featureGrid} />
      <FAQAccordion faqs={content.faqs} />
      {/* The same plans and prices everywhere. */}
      <div className="mx-auto max-w-3xl px-5 pb-12"><CountriesPricingNote /></div>
      {content.relatedFeatures.length > 0 && (
        <section className="max-w-4xl mx-auto px-4 pb-16 text-center">
          <h2 className="mb-4 font-inter text-xs font-medium uppercase tracking-[0.24em] text-gray-600">{t("shell.relatedFeatures")}</h2>
          <div className="flex flex-wrap justify-center gap-3">
            {content.relatedFeatures.map((relatedSlug) => {
              const related = siblings[relatedSlug];
              if (!related) return null;
              return (
                <Link key={relatedSlug} href={`/business/features/${relatedSlug}`} className="px-4 py-2 rounded border border-gray-200 bg-white text-sm font-semibold transition btn-hover">
                  {related.navLabel}
                </Link>
              );
            })}
          </div>
        </section>
      )}
      <CTABand headline={content.ctaHeadline} sub={t("shell.featureCtaSub")} />
    </main>
  );
}
