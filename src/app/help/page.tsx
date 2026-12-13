import type { Metadata } from "next";
import Link from "next/link";
import StaticPage, { Section } from "@/components/StaticPage";
import { FAQAccordion } from "@/components/marketing/MarketingShell";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { PLAN_VARS } from "@/lib/pricingCopy";
import { JOB_LIFETIME_DAYS } from "@/lib/jobs";
import { crmPriceVars } from "@/lib/billingCatalogue";
import { EMAIL_PER_MONTH } from "@/lib/plans";
import { formatNumber } from "@/lib/i18n/format";
import { getServerLocale } from "@/utils/locale";
import CountriesPricingNote from "@/components/marketing/CountriesPricingNote";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("help.metaTitle"),
    description: t("help.metaDescription"),
  };
}

export default async function HelpPage() {
  const t = await serverT(marketingMessages);
  const locale = await getServerLocale();
  const n = (value: number) => formatNumber(locale, value);
  const crmVars = { ...PLAN_VARS, ...crmPriceVars(n), small: n(EMAIL_PER_MONTH.small), big: n(EMAIL_PER_MONTH.big) };

  // "How do payments and the online fee work?" asked about a fee its own answer
  // said did not exist. The plan questions now quote src/lib/plans.ts instead of
  // the retired "free with unlimited bookings, pay per seat" model.
  const faqs = [
    { q: t("help.faq.book.q"), a: t("help.faq.book.a") },
    { q: t("help.faq.account.q"), a: t("help.faq.account.a") },
    { q: t("help.faq.cancel.q"), a: t("help.faq.cancel.a") },
    { q: t("help.faq.payments.q"), a: t("help.faq.payments.a") },
    // Only what src/lib/klarna.ts actually does: UK booking deposits, never
    // Europe, Turkey or pay-at-salon. Offers, gift cards and the shop use
    // Stripe-hosted Checkout with no explicit method list, so we promise nothing there.
    { q: t("help.faq.klarna.q"), a: t("help.faq.klarna.a") },
    { q: t("help.faq.giftCards.q"), a: t("help.faq.giftCards.a") },
    { q: t("help.faq.review.q"), a: t("help.faq.review.a") },
    { q: t("help.faq.offers.q"), a: t("help.faq.offers.a") },
    { q: t("help.faq.join.q"), a: t("help.faq.join.a", PLAN_VARS) },
    { q: t("help.faq.staff.q"), a: t("help.faq.staff.a", PLAN_VARS) },
    { q: t("help.faq.support.q"), a: t("help.faq.support.a") },
  ];

  return (
    <StaticPage
      eyebrow={t("help.eyebrow")}
      title={t("help.title")}
      intro={t("help.intro")}
    >
      <div className="not-prose -mx-5 sm:-mx-6">
        <FAQAccordion title={t("shell.faqTitle")} faqs={faqs} />
      </div>
      {/* The same plans and prices everywhere. */}
      <CountriesPricingNote className="mt-2" />

      <Section title={t("help.jobs.title")}>
        <h3 className="text-lg font-semibold text-gray-900">{t("help.jobs.customers.title")}</h3>
        <p>{t("help.jobs.customers.p1")}</p>
        <p>{t("help.jobs.customers.p2", PLAN_VARS)}</p>
        <p>{t("help.jobs.customers.p3", { days: JOB_LIFETIME_DAYS })}</p>
        <p>
          <Link href="/customer/jobs/new" className="inline-flex min-h-11 items-center text-accent-ink font-semibold hover:underline">{t("help.jobs.customers.link")}</Link>
        </p>
        <h3 className="text-lg font-semibold text-gray-900">{t("help.jobs.business.title")}</h3>
        <p>{t("help.jobs.business.p1", PLAN_VARS)}</p>
        <p>{t("help.jobs.business.p2")}</p>
        <p>{t("help.jobs.business.p3")}</p>
        <CountriesPricingNote />
      </Section>

      <div id="crm" />
      <Section title={t("help.crm.title")}>
        <p>{t("help.crm.p1")}</p>
        <p>{t("help.crm.p2", crmVars)}</p>
        <h3 className="text-lg font-semibold text-gray-900">{t("help.crm.consent.title")}</h3>
        <p>{t("help.crm.consent.p1")}</p>
        <p>{t("help.crm.consent.p2")}</p>
        <p>{t("help.crm.consent.p3")}</p>
        <p>{t("help.crm.consent.p4")}</p>
      </Section>

      {/* r29: the footer's "Payments" link lands here (the anchor used to sit
          above the job requests section). */}
      <div id="payments" />
      <Section title={t("help.payments.title")}>
        <p>{t("help.payments.body")}</p>
      </Section>

      {/* Owner-facing. No commission: there is no rate to show (src/lib/onlineCharge.ts). */}
      <div id="getting-paid" />
      <Section title={t("help.gettingPaid.title")}>
        <p>{t("help.gettingPaid.intro")}</p>
        <h3 className="text-lg font-semibold text-gray-900">{t("help.gettingPaid.stepsTitle")}</h3>
        <ol className="list-decimal space-y-1 pl-5">
          <li>{t("help.gettingPaid.step1")}</li>
          <li>{t("help.gettingPaid.step2")}</li>
          <li>{t("help.gettingPaid.step3")}</li>
        </ol>
        <p>{t("help.gettingPaid.asks")}</p>
        <p>{t("help.gettingPaid.when")}</p>
        <p>{t("help.gettingPaid.commission", PLAN_VARS)}</p>
        <p>{t("help.gettingPaid.refunds")}</p>
        <p>{t("help.gettingPaid.turkey")}</p>
        <CountriesPricingNote />
      </Section>

      <div id="support" />
      <Section title={t("help.support.title")}>
        <p>
          {t("help.support.p1")}{" "}
          <a href="mailto:support@turkanabla.com" className="inline-flex min-h-[44px] max-w-full items-center [overflow-wrap:anywhere] text-accent-ink font-semibold hover:underline">support@turkanabla.com</a>{" "}
          {t("help.support.p2")}{" "}
          <Link href="/contact" className="text-accent-ink font-semibold hover:underline">{t("help.support.link")}</Link>
          {t("help.support.p3")}
        </p>
      </Section>
    </StaticPage>
  );
}
