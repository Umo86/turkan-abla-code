import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { Hero, FeatureGrid, FAQAccordion, CTABand } from "@/components/marketing/MarketingShell";
import PlanCard from "@/components/PlanCard";
import {
  FREE_BOOKING_LIMIT,
  PLAN_VARS,
  SMALL_ANNUAL,
  SMALL_MONTHLY,
  SMALL_MONTHS_FREE,
  businessPricingCards,
} from "@/lib/pricingCopy";
import { PLANS } from "@/lib/plans";
import { crmPriceVars } from "@/lib/billingCatalogue";
import { formatNumber } from "@/lib/i18n/format";
import { featurePagesFor } from "@/lib/marketing/featurePages";
import { industryPagesFor } from "@/lib/marketing/industryPages";
import { supportWhatsappUrl } from "@/lib/whatsapp";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { jobPagesMessages } from "@/lib/i18n/messages/jobPages";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("business.metaTitle"),
    description: t("business.metaDescription"),
  };
}

export default async function BusinessLanding() {
  const locale = await getServerLocale();
  const t = await serverT(marketingMessages);
  const tj = await serverT(jobPagesMessages);
  const cards = businessPricingCards(t, locale);
  const industries = Object.values(industryPagesFor(locale));
  const features = Object.values(featurePagesFor(locale));
  const waUrl = supportWhatsappUrl(t("business.wa.message"));

  return (
    <main className="bg-white">
      <Hero
        eyebrow={t("business.eyebrow")}
        headline={t("business.headline")}
        sub={t("business.sub")}
        primaryLabel={t("shell.startFree")}
        primaryHref="/business/start"
        secondaryLabel={waUrl ? t("business.wa.label") : undefined}
        secondaryHref={waUrl || undefined}
        secondaryExternal
        backgroundImage="/high_end_salon_bg.jpg"
      />

      <section className="container-page section-y" aria-labelledby="value-heading">
        <h2 id="value-heading" className="section-title mb-10 md:mb-14">{t("business.value.title")}</h2>
        <ol className="grid grid-cols-1 gap-x-8 gap-y-10 md:grid-cols-3">
          {[
            { title: t("business.value.offpeak.title"), body: t("business.value.offpeak.body") },
            { title: t("business.value.directory.title"), body: t("business.value.directory.body") },
            { title: t("business.value.allinone.title"), body: t("business.value.allinone.body") },
          ].map(({ title, body }, index) => (
            <li key={title} className="border-t border-ink pt-5">
              <span className="numeral" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <h3 className="t-h3 mt-4">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-gray-600">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-cream" aria-labelledby="product-preview-heading">
        <div className="container-page section-y">
          <div className="mb-10">
            <p className="eyebrow">{t("business.preview.eyebrow")}</p>
            <h2 id="product-preview-heading" className="section-title mt-3">{t("business.preview.title")}</h2>
            <p className="section-lede">{t("business.preview.sub")}</p>
          </div>
          {/* A real screenshot of the business dashboard (Bronze/Silver/Gold
              plan names), shown at no more than its own 1280px width. */}
          <div className="mx-auto max-w-[1100px] overflow-hidden rounded-lg border border-black/[.12] bg-white">
            <Image
              src="/business-dashboard.png"
              alt={t("business.preview.alt")}
              width={1280}
              height={800}
              className="h-auto w-full"
              sizes="(max-width: 1148px) 100vw, 1100px"
            />
          </div>
        </div>
      </section>

      <FeatureGrid
        title={t("business.grid.title")}
        sub={t("business.grid.sub")}
        columns={3}
        items={[
          { icon: "calendar", title: t("business.grid.booking.title"), body: t("business.grid.booking.body"), href: "/business/features/calendar" },
          { icon: "contact", title: t("business.grid.customers.title"), body: t("business.grid.customers.body"), href: "/business/features/customer-management" },
          { icon: "users", title: t("business.grid.staff.title"), body: t("business.grid.staff.body"), href: "/business/features/staff-management" },
          { icon: "creditCard", title: t("business.grid.payments.title"), body: t("business.grid.payments.body"), href: "/business/features/payments" },
          { icon: "bellRing", title: t("business.grid.reminders.title"), body: t("business.grid.reminders.body"), href: "/business/features/reminders" },
          { icon: "megaphone", title: t("business.grid.marketplace.title"), body: t("business.grid.marketplace.body"), href: "/business/features/marketing" },
          // CRM: every plan; prices come from billingCatalogue.ts, never typed here.
          { icon: "message", title: t("business.grid.crm.title"), body: t("business.grid.crm.body", crmPriceVars((n) => formatNumber(locale, n))), href: "/pricing" },
          { icon: "chart", title: t("business.grid.reports.title"), body: t("business.grid.reports.body"), href: "/business/features/reports" },
          { icon: "phone", title: t("business.grid.app.title"), body: t("business.grid.app.body") },
        ]}
      />

      {/* Pricing preview */}
      <section className="bg-cream">
      <div className="container-page section-y">
        <h2 className="section-title">{t("business.pricing.title")}</h2>
        <p className="section-lede">
          {t("business.pricing.sub", {
            ...PLAN_VARS,
            count: FREE_BOOKING_LIMIT,
            monthly: SMALL_MONTHLY,
            annual: SMALL_ANNUAL,
            months: SMALL_MONTHS_FREE,
          })}
        </p>
        <div className="mt-8 md:mt-10 grid grid-cols-1 md:grid-cols-3 gap-5 pt-3">
          {cards.map((card) => (
            <PlanCard
              key={card.planId ?? card.name}
              plan={card}
              compact
              action={
                <Link href="/pricing" className="btn-rose w-full">
                  {t("business.pricing.cta")}
                </Link>
              }
            />
          ))}
        </div>
        {/* The same plans and prices in every country, with no commission. */}
        <p className="mt-6 text-sm text-gray-600">{t("business.pricing.marketNote", PLAN_VARS)}</p>
      </div>
      </section>

      {/*
        Every figure in these answers comes from PLAN_VARS (src/lib/plans.ts).
        The Gold (big) price used to be typed in as a literal here, and drifted
        the moment the tier ladder changed.
      */}
      <FAQAccordion
        faqs={[
          { q: t("business.faq.cost.q"), a: t("business.faq.cost.a", PLAN_VARS) },
          { q: t("business.faq.commission.q"), a: t("business.faq.commission.a", PLAN_VARS) },
          { q: t("business.faq.anywhere.q"), a: t("business.faq.anywhere.a", PLAN_VARS) },
          { q: t("business.faq.found.q"), a: t("business.faq.found.a") },
          { q: t("business.faq.staff.q"), a: t("business.faq.staff.a", { ...PLAN_VARS, staff: PLANS.small.staffLimit ?? 0 }) },
          { q: t("business.faq.contract.q"), a: t("business.faq.contract.a") },
        ]}
      />

      {/* SEO link grid */}
      <section className="border-t border-black/[.08] bg-cream">
        <div className="container-page py-14 md:py-16">
          <h2 className="mb-4 font-inter text-xs font-medium uppercase tracking-[0.24em] text-gray-600">{t("business.seo.industries")}</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 text-sm">
            {industries.map((page) => (
              <Link key={page.slug} href={`/business/${page.slug}`} className="inline-flex min-h-[44px] items-center text-gray-700 hover:text-ink hover:underline underline-offset-4 transition">
                {t("business.seo.industryLink", { industry: page.industryName })}
              </Link>
            ))}
          </div>
          <h2 className="mb-4 mt-10 font-inter text-xs font-medium uppercase tracking-[0.24em] text-gray-600">{t("business.seo.features")}</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 text-sm">
            {features.map((page) => (
              <Link key={page.slug} href={`/business/features/${page.slug}`} className="inline-flex min-h-[44px] items-center text-gray-700 hover:text-ink hover:underline underline-offset-4 transition">
                {page.navLabel}
              </Link>
            ))}
            <Link href="/business/features/customer-jobs" className="inline-flex min-h-[44px] items-center text-gray-700 hover:text-ink hover:underline underline-offset-4 transition">
              {tj("link.business.label")}
            </Link>
          </div>
        </div>
      </section>

      <CTABand
        headline={t("business.cta.headline")}
        sub={t("business.cta.sub")}
        primaryLabel={t("business.cta.label")}
        primaryHref="/business/start"
      />
    </main>
  );
}
