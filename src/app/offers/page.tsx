import type { Metadata } from "next";
import SpecialOffersSection from "@/components/SpecialOffersSection";
import { Hero, FAQAccordion, CTABand } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { PLAN_VARS } from "@/lib/pricingCopy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("offers.metaTitle"),
    description: t("offers.metaDescription"),
  };
}

export default async function OffersPage() {
  const t = await serverT(marketingMessages);

  return (
    <main className="min-h-screen flex flex-col text-gray-800 bg-white">
      <Hero
        backgroundImage="/nails.jpg"
        eyebrow={t("offers.eyebrow")}
        headline={t("offers.headline")}
        sub={t("offers.sub")}
        primaryLabel={t("offers.primary")}
        primaryHref="/discover"
        secondaryLabel={t("offers.secondary")}
        secondaryHref="/customer?mode=register"
      />

      <div className="flex-1">
        <SpecialOffersSection />
      </div>

      <section className="container-page border-t border-black/[.08] py-14 md:py-20">
        <h2 className="section-title">{t("offers.how.title")}</h2>
        <p className="section-lede">{t("offers.how.body")}</p>
      </section>

      <FAQAccordion
        faqs={[
          { q: t("offers.faq1.q"), a: t("offers.faq1.a") },
          { q: t("offers.faq2.q"), a: t("offers.faq2.a") },
          { q: t("offers.faq3.q"), a: t("offers.faq3.a") },
        ]}
      />

      {/*
        Was "£7 for a 7-day listing". There is no per-listing fee any more -
        offers are part of the plan, so the CTA quotes the plan allowances from
        src/lib/plans.ts instead.
      */}
      <CTABand
        headline={t("offers.cta.headline")}
        sub={t("offers.cta.sub", PLAN_VARS)}
        primaryLabel={t("offers.cta.label")}
        primaryHref="/business/start"
      />
    </main>
  );
}
