import type { Metadata } from "next";
import { Hero, FeatureGrid, CTABand } from "@/components/marketing/MarketingShell";
import CompetitorComparison from "@/components/marketing/CompetitorComparison";
import { featurePagesFor, type FeaturePageContent } from "@/lib/marketing/featurePages";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { jobPagesMessages } from "@/lib/i18n/messages/jobPages";
import CountriesPricingNote from "@/components/marketing/CountriesPricingNote";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("businessFeatures.metaTitle"),
    description: t("businessFeatures.metaDescription"),
  };
}

/**
 * `category` is stored data and compared with ===, so the order below is the
 * English literal. The heading shown to the reader comes from the label map.
 */
const CATEGORIES: FeaturePageContent["category"][] = [
  "Bookings & Calendar",
  "Team",
  "Clients & Marketing",
  "Payments & Reports",
];

const CATEGORY_KEYS = {
  "Bookings & Calendar": "businessFeatures.cat.bookings",
  Team: "businessFeatures.cat.team",
  "Clients & Marketing": "businessFeatures.cat.clients",
  "Payments & Reports": "businessFeatures.cat.payments",
} as const;

export default async function FeaturesOverview() {
  const locale = await getServerLocale();
  const t = await serverT(marketingMessages);
  const tj = await serverT(jobPagesMessages);
  const pages = Object.values(featurePagesFor(locale));

  return (
    <main className="bg-white">
      <Hero
        eyebrow={t("businessFeatures.eyebrow")}
        headline={t("businessFeatures.headline")}
        sub={t("businessFeatures.sub")}
        secondaryLabel={t("shell.seePricing")}
        secondaryHref="/pricing"
        backgroundImage="/elegant_owner.jpg"
      />
      {CATEGORIES.map((category) => {
        const items = pages
          .filter((page) => page.category === category)
          .map((page) => ({
            icon: page.featureGrid[0]?.icon || "sparkles",
            title: page.navLabel,
            body: page.heroSub,
            href: `/business/features/${page.slug}`,
          }));
        // Customer job requests has its own page (not a featurePages.ts
        // record), so it is added to its category by hand.
        if (category === "Clients & Marketing") {
          items.push({ icon: "megaphone", title: tj("biz.navLabel"), body: tj("biz.cardBody"), href: "/business/features/customer-jobs" });
        }
        if (items.length === 0) return null;
        return (
          <FeatureGrid
            key={category}
            title={t(CATEGORY_KEYS[category])}
            columns={items.length === 4 ? 2 : items.length >= 3 ? 3 : 2}
            items={items}
            dense
          />
        );
      })}
      <div className="container-page pb-4"><CountriesPricingNote /></div>
      <CompetitorComparison />
      <CTABand headline={t("businessFeatures.cta.headline")} sub={t("businessFeatures.cta.sub")} />
    </main>
  );
}
