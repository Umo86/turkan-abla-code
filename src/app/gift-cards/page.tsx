import type { Metadata } from "next";
import { Hero, StepList, FAQAccordion, CTABand } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("giftCards.metaTitle"),
    description: t("giftCards.metaDescription"),
  };
}

export default async function GiftCardsPage() {
  const t = await serverT(marketingMessages);

  return (
    <main className="bg-white min-h-screen">
      <Hero
        backgroundImage="/facials_skin_1783538105131.jpg"
        eyebrow={t("giftCards.eyebrow")}
        headline={t("giftCards.headline")}
        sub={t("giftCards.sub")}
        primaryLabel={t("giftCards.primary")}
        primaryHref="/discover"
        secondaryLabel={t("giftCards.secondary")}
        secondaryHref="/offers"
      />

      <StepList
        title={t("giftCards.steps.title")}
        steps={[
          { step: t("giftCards.step1.title"), body: t("giftCards.step1.body") },
          { step: t("giftCards.step2.title"), body: t("giftCards.step2.body") },
          { step: t("giftCards.step3.title"), body: t("giftCards.step3.body") },
          { step: t("giftCards.step4.title"), body: t("giftCards.step4.body") },
        ]}
      />

      <p className="container-page -mt-10 pb-4 text-sm text-gray-600 md:-mt-16">
        {t("giftCards.validity")}
      </p>

      <FAQAccordion
        faqs={[
          { q: t("giftCards.faq1.q"), a: t("giftCards.faq1.a") },
          { q: t("giftCards.faq2.q"), a: t("giftCards.faq2.a") },
          { q: t("giftCards.faq3.q"), a: t("giftCards.faq3.a") },
        ]}
      />

      <CTABand
        headline={t("giftCards.cta.headline")}
        sub={t("giftCards.cta.sub")}
        primaryLabel={t("giftCards.cta.label")}
        primaryHref="/business/start"
      />
    </main>
  );
}
