import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, Check, Lock } from "lucide-react";
import { Hero, FeatureGrid, StepList, FAQAccordion } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { jobPagesMessages } from "@/lib/i18n/messages/jobPages";
import { JOB_PAGE_PATHS, JOB_ROUTES, JOB_VARS } from "@/lib/marketing/jobPagesCopy";
import { planName } from "@/lib/plans";
import PlanTierMark from "@/components/PlanTierMark";
import CountriesPricingNote from "@/components/marketing/CountriesPricingNote";

// Business landing page for customer job requests. A real folder, so it is
// served instead of the /business/features/[slug] template (whose content
// lives in featurePages.ts); the overview page and the sitemap link here
// explicitly. Owner rule 2026-11: jobs are visible to Silver and Gold only.

const PATH = JOB_PAGE_PATHS.business;

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(jobPagesMessages);
  const locale = await getServerLocale();
  const title = t("biz.metaTitle");
  const description = t("biz.metaDescription", JOB_VARS);
  return {
    title,
    description,
    alternates: { canonical: PATH },
    openGraph: {
      type: "website",
      siteName: "Turkan Abla",
      title,
      description,
      url: PATH,
      locale: locale === "tr" ? "tr_TR" : "en_GB",
      images: [{ url: "/hero.jpg", width: 1200, height: 630, alt: "Turkan Abla" }],
    },
  };
}

function jsonLd(data: unknown) {
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}

export default async function CustomerJobsFeaturePage() {
  const t = await serverT(jobPagesMessages);
  const locale = await getServerLocale();

  const faqs = [1, 2, 3, 4, 5].map((n) => ({
    q: t(`biz.faq${n}.q` as "biz.faq1.q"),
    a: t(`biz.faq${n}.a` as "biz.faq1.a", JOB_VARS),
  }));

  const paidPlans = [
    { id: "small" as const, name: planName("small", locale), limit: t("biz.plan.small.limit", JOB_VARS), body: t("biz.plan.small.body", JOB_VARS) },
    { id: "big" as const, name: planName("big", locale), limit: t("biz.plan.big.limit"), body: t("biz.plan.big.body", JOB_VARS) },
  ];

  return (
    <main className="bg-cream">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((faq) => ({
            "@type": "Question",
            name: faq.q,
            acceptedAnswer: { "@type": "Answer", text: faq.a },
          })),
        })}
      />

      <Hero
        backgroundImage="/happy_owner_laptop.jpg"
        eyebrow={t("biz.eyebrow")}
        headline={t("biz.headline")}
        sub={t("biz.sub")}
        primaryLabel={t("biz.ctaPricing")}
        primaryHref={JOB_ROUTES.pricing}
        secondaryLabel={t("biz.ctaSignUp")}
        secondaryHref={JOB_ROUTES.businessSignUp}
      />
      <div className="bg-black px-5 pb-8 text-center" data-on-dark>
        <span className="inline-flex min-h-[36px] items-center gap-2 rounded bg-accent px-4 py-1.5 text-sm font-bold text-black">
          <BadgeCheck size={16} aria-hidden="true" /> {t("biz.badge")}
        </span>
      </div>

      <StepList
        title={t("biz.steps.title")}
        steps={[
          { step: t("biz.step1.title"), body: t("biz.step1.body") },
          { step: t("biz.step2.title"), body: t("biz.step2.body") },
          { step: t("biz.step3.title"), body: t("biz.step3.body") },
        ]}
      />

      {/* Plan box - the key package feature, highlighted in brand gold. */}
      <section className="mx-auto max-w-5xl px-5 py-12 md:py-16" aria-labelledby="jobs-plans-heading">
        <div className="rounded-3xl border-2 border-accent bg-black p-6 text-white shadow-xl shadow-black/10 sm:p-10" data-on-dark>
          <div className="text-center">
            <span className="inline-flex min-h-[36px] items-center gap-2 rounded bg-accent px-4 py-1.5 text-sm font-bold text-black">
              <BadgeCheck size={16} aria-hidden="true" /> {t("biz.badge")}
            </span>
            <h2 id="jobs-plans-heading" className="section-title mt-5">{t("biz.plans.title", JOB_VARS)}</h2>
            <p className="mx-auto mt-3 max-w-2xl text-white/80">{t("biz.plans.sub", JOB_VARS)}</p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
            {paidPlans.map((plan) => (
              <div key={plan.id} className="rounded-2xl border border-accent bg-white/5 p-5">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-accent">{t("biz.plan.included")}</p>
                <h3 className="mt-2 flex items-center gap-2 text-lg font-bold"><PlanTierMark plan={plan.id} />{plan.name}</h3>
                <p className="mt-3 flex items-start gap-2 font-semibold text-accent">
                  <Check size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> {plan.limit}
                </p>
                <p className="mt-2 text-sm text-white/75">{plan.body}</p>
              </div>
            ))}
            <div className="rounded-2xl border border-white/20 p-5">
              <p lang={locale} className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-white/60"><PlanTierMark plan="free" />{planName("free", locale)}</p>
              <h3 className="mt-2 text-lg font-bold">{t("biz.plan.free.limit")}</h3>
              <p className="mt-3 flex items-start gap-2 text-sm text-white/75">
                <Lock size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {t("biz.plan.free.body", JOB_VARS)}
              </p>
            </div>
          </div>

          <p className="mt-6 text-center text-sm text-white/80">{t("biz.plan.commission", JOB_VARS)}</p>

          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row sm:gap-4">
            <Link href={JOB_ROUTES.pricing} className="btn-gold px-8 py-3.5">{t("biz.ctaPricing")}</Link>
            <Link href={JOB_ROUTES.businessJobs} className="btn-outline-dark px-8 py-3.5">{t("biz.ctaDashboard")}</Link>
          </div>
        </div>
      </section>
      {/* The same plans and prices everywhere. */}
      <div className="mx-auto max-w-5xl px-5 pb-4"><CountriesPricingNote /></div>

      <FeatureGrid
        title={t("biz.benefits.title")}
        columns={2}
        items={[
          { icon: "megaphone", title: t("biz.benefit.customers.title"), body: t("biz.benefit.customers.body") },
          { icon: "percent", title: t("biz.benefit.fees.title"), body: t("biz.benefit.fees.body", JOB_VARS) },
          { icon: "wallet", title: t("biz.benefit.price.title"), body: t("biz.benefit.price.body") },
          { icon: "shield", title: t("biz.benefit.deposits.title"), body: t("biz.benefit.deposits.body") },
        ]}
      />

      <FAQAccordion faqs={faqs} />

      <section className="bg-black px-5 py-14 text-center text-white md:py-20" data-on-dark>
        <h2 className="section-title">{t("biz.final.title")}</h2>
        <p className="mx-auto mt-4 max-w-2xl text-white/80">{t("biz.final.sub", JOB_VARS)}</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row sm:gap-4">
          <Link href={JOB_ROUTES.businessSignUp} className="btn-gold px-8 py-3.5">{t("biz.ctaSignUp")}</Link>
          <Link href={JOB_ROUTES.pricing} className="btn-outline-dark px-8 py-3.5">{t("biz.ctaPricing")}</Link>
          <Link href={JOB_ROUTES.businessJobs} className="btn-outline-dark px-8 py-3.5">{t("biz.ctaDashboard")}</Link>
        </div>
      </section>
    </main>
  );
}
