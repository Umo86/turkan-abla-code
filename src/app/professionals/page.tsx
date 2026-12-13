import type { Metadata } from "next";
import { Hero, FeatureGrid, StepList, FAQAccordion, CTABand } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("professionals.metaTitle"),
    description: t("professionals.metaDescription"),
  };
}

export default async function ProfessionalsPage() {
  const t = await serverT(marketingMessages);

  return (
    <main className="bg-[#f7f7f7] min-h-screen">
      <Hero
        backgroundImage="/massage.jpg"
        eyebrow={t("professionals.eyebrow")}
        headline={t("professionals.headline")}
        sub={t("professionals.sub")}
        primaryLabel={t("professionals.primary")}
        primaryHref="/discover"
        secondaryLabel={t("professionals.secondary")}
        secondaryHref="/customer?mode=register"
      />

      <FeatureGrid
        title={t("professionals.grid.title")}
        items={[
          { icon: "mapPin", title: t("professionals.grid.mobile.title"), body: t("professionals.grid.mobile.body") },
          { icon: "sparkles", title: t("professionals.grid.specialists.title"), body: t("professionals.grid.specialists.body") },
          { icon: "shield", title: t("professionals.grid.reviews.title"), body: t("professionals.grid.reviews.body") },
          { icon: "calendar", title: t("professionals.grid.flexible.title"), body: t("professionals.grid.flexible.body") },
        ]}
        columns={4}
      />

      <StepList
        title={t("professionals.steps.title")}
        steps={[
          { step: t("professionals.step1.title"), body: t("professionals.step1.body") },
          { step: t("professionals.step2.title"), body: t("professionals.step2.body") },
          { step: t("professionals.step3.title"), body: t("professionals.step3.body") },
        ]}
      />

      <FAQAccordion
        faqs={[
          { q: t("professionals.faq1.q"), a: t("professionals.faq1.a") },
          { q: t("professionals.faq2.q"), a: t("professionals.faq2.a") },
          { q: t("professionals.faq3.q"), a: t("professionals.faq3.a") },
          { q: t("professionals.faq4.q"), a: t("professionals.faq4.a") },
        ]}
      />

      <CTABand
        headline={t("professionals.cta.headline")}
        sub={t("professionals.cta.sub")}
        primaryLabel={t("professionals.cta.label")}
        primaryHref="/business/start"
      />
    </main>
  );
}
