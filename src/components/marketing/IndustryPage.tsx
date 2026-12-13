import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getIndustryPage } from "@/lib/marketing/industryPages";
import { FREE_BOOKING_LIMIT } from "@/lib/pricingCopy";
import { Hero, FeatureGrid, StepList, FAQAccordion, CTABand, ScreenshotPlaceholder } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

/**
 * The 14 /business/*-software routes all render this with their own slug; the
 * locale is resolved here rather than in each route file so the fourteen route
 * modules stay three lines long.
 */
export default async function IndustryPage({ slug }: { slug: string }) {
  const locale = await getServerLocale();
  const content = getIndustryPage(slug, locale);
  if (!content) notFound();
  const t = await serverT(marketingMessages);
  const industry = content.industryName;

  return (
    <main className="bg-white">
      <Hero
        eyebrow={t("industry.eyebrow", { industry })}
        headline={content.heroHeadline}
        sub={content.heroSub}
        secondaryLabel={t("shell.seePricing")}
        secondaryHref="/pricing"
      />
      <FeatureGrid
        title={t("industry.builtFor", { industry })}
        items={content.painPoints.map((point) => ({ icon: "sparkles", ...point }))}
      />
      <div className="py-4">
        <ScreenshotPlaceholder label={t("industry.screenshot", { industry })} />
      </div>
      <StepList title={t("industry.howItWorks")} steps={content.workflow} />
      <FeatureGrid title={t("industry.everything")} items={content.features} />
      <FAQAccordion faqs={content.faqs} />
      <CTABand headline={content.ctaHeadline} sub={t("industry.ctaSub", { count: FREE_BOOKING_LIMIT })} />
    </main>
  );
}

/** Shared by all 14 route files' generateMetadata. */
export async function industryMetadata(slug: string): Promise<Metadata> {
  const content = getIndustryPage(slug, await getServerLocale());
  if (!content) return {};
  const path = `/business/${slug}`;
  return {
    title: content.title,
    description: content.metaDescription,
    alternates: { canonical: path },
    openGraph: { title: content.title, description: content.metaDescription, url: path, type: "website" },
  };
}
