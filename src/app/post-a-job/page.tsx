import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Hero, FeatureGrid, StepList, FAQAccordion } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { jobPagesMessages } from "@/lib/i18n/messages/jobPages";
import { JOB_PAGE_PATHS, JOB_ROUTES, JOB_VARS } from "@/lib/marketing/jobPagesCopy";

// Customer landing page for the "Post a job / get quotes" feature. A real route
// folder, so it wins over the src/app/[slug] catch-all. Every CTA goes to the
// feature's fixed routes in JOB_ROUTES; every number comes from JOB_VARS.

const PATH = JOB_PAGE_PATHS.customer;

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(jobPagesMessages);
  const locale = await getServerLocale();
  const title = t("customer.metaTitle");
  const description = t("customer.metaDescription");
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
  // "<" is escaped so copy can never close the script element.
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}

export default async function PostAJobPage() {
  const t = await serverT(jobPagesMessages);

  const faqs = [1, 2, 3, 4, 5, 6].map((n) => ({
    q: t(`customer.faq${n}.q` as "customer.faq1.q"),
    a: t(`customer.faq${n}.a` as "customer.faq1.a", JOB_VARS),
  }));

  const examples = ["bridal", "lashes", "balayage", "nails", "home"] as const;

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
        backgroundImage="/hero_hair_styling_1783536068530.jpg"
        eyebrow={t("customer.eyebrow")}
        headline={t("customer.headline")}
        sub={t("customer.sub")}
        primaryLabel={t("customer.cta")}
        primaryHref={JOB_ROUTES.customerPost}
        secondaryLabel={t("customer.myJobs")}
        secondaryHref={JOB_ROUTES.customerJobs}
      />
      <p className="bg-black px-5 pb-8 text-center text-sm font-semibold text-accent" data-on-dark>{t("customer.freeNote")}</p>

      <StepList
        title={t("customer.steps.title")}
        steps={[
          { step: t("customer.step1.title"), body: t("customer.step1.body", JOB_VARS) },
          { step: t("customer.step2.title"), body: t("customer.step2.body") },
          { step: t("customer.step3.title"), body: t("customer.step3.body") },
        ]}
      />

      <FeatureGrid
        title={t("customer.benefits.title")}
        items={[
          { icon: "wallet", title: t("customer.benefit.free.title"), body: t("customer.benefit.free.body") },
          { icon: "phone", title: t("customer.benefit.calls.title"), body: t("customer.benefit.calls.body") },
          { icon: "star", title: t("customer.benefit.compare.title"), body: t("customer.benefit.compare.body") },
          { icon: "shield", title: t("customer.benefit.private.title"), body: t("customer.benefit.private.body") },
          { icon: "creditCard", title: t("customer.benefit.secure.title"), body: t("customer.benefit.secure.body") },
          { icon: "mapPin", title: t("customer.benefit.home.title"), body: t("customer.benefit.home.body") },
        ]}
      />

      <section className="bg-black text-white" data-on-dark>
        <div className="mx-auto max-w-6xl px-5 py-12 md:py-16">
          <h2 className="section-title text-center">{t("customer.examples.title")}</h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-white/75">{t("customer.examples.sub")}</p>
          <ul className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {examples.map((key) => (
              <li key={key} className="rounded-2xl border border-accent/40 bg-white/5 p-5">
                <p className="font-bold text-accent">{t(`customer.example.${key}.title` as "customer.example.bridal.title")}</p>
                <p className="mt-2 text-sm leading-relaxed text-white/80">{t(`customer.example.${key}.body` as "customer.example.bridal.body")}</p>
              </li>
            ))}
          </ul>
          <div className="mt-10 flex justify-center">
            <Link href={JOB_ROUTES.customerPost} className="btn-gold px-8 py-3.5 text-base">
              {t("customer.cta")} <ChevronRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <FAQAccordion faqs={faqs} />

      <section className="bg-black px-5 py-14 text-center text-white md:py-20" data-on-dark>
        <h2 className="section-title">{t("customer.final.title")}</h2>
        <p className="mx-auto mt-4 max-w-2xl text-white/80">{t("customer.final.sub")}</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row sm:gap-4">
          <Link href={JOB_ROUTES.customerPost} className="btn-gold px-8 py-3.5">{t("customer.cta")}</Link>
          <Link href={JOB_ROUTES.customerJobs} className="btn-outline-dark px-8 py-3.5">{t("customer.myJobs")}</Link>
        </div>
      </section>
    </main>
  );
}
