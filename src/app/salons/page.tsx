import type { Metadata } from "next";
import { Hero, FeatureGrid, StepList, FAQAccordion, CTABand } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("salons.metaTitle"),
    description: t("salons.metaDescription"),
  };
}

export default async function SalonsPage() {
  const t = await serverT(marketingMessages);

  return (
    <main className="bg-[#f7f7f7] min-h-screen">
      <Hero
        backgroundImage="/hero_hair_styling_1783536068530.jpg"
        eyebrow={t("salons.eyebrow")}
        headline={t("salons.headline")}
        sub={t("salons.sub")}
        primaryLabel={t("salons.primary")}
        primaryHref="/discover"
        secondaryLabel={t("salons.secondary")}
        secondaryHref="/customer?mode=register"
      />

      <FeatureGrid
        title={t("salons.grid.title")}
        items={[
          { icon: "shield", title: t("salons.grid.verified.title"), body: t("salons.grid.verified.body") },
          { icon: "chart", title: t("salons.grid.compare.title"), body: t("salons.grid.compare.body") },
          { icon: "calendar", title: t("salons.grid.book.title"), body: t("salons.grid.book.body") },
          { icon: "wallet", title: t("salons.grid.pay.title"), body: t("salons.grid.pay.body") },
        ]}
        columns={4}
      />

      <StepList
        title={t("salons.steps.title")}
        steps={[
          { step: t("salons.step1.title"), body: t("salons.step1.body") },
          { step: t("salons.step2.title"), body: t("salons.step2.body") },
          { step: t("salons.step3.title"), body: t("salons.step3.body") },
        ]}
      />

      <FAQAccordion
        faqs={[
          { q: t("salons.faq1.q"), a: t("salons.faq1.a") },
          { q: t("salons.faq2.q"), a: t("salons.faq2.a") },
          { q: t("salons.faq3.q"), a: t("salons.faq3.a") },
          { q: t("salons.faq4.q"), a: t("salons.faq4.a") },
        ]}
      />

      <CTABand
        headline={t("salons.cta.headline")}
        sub={t("salons.cta.sub")}
        primaryLabel={t("salons.cta.label")}
        primaryHref="/business/start"
      />
    </main>
  );
}
