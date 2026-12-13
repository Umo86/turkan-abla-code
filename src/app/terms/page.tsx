import type { Metadata } from "next";
import StaticPage, { Section } from "@/components/StaticPage";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { intlLocale, type Locale } from "@/lib/i18n/config";
import { PLAN_VARS } from "@/lib/pricingCopy";

/**
 * Revision date. Bumped from 18 July because the fees section below was
 * materially rewritten to match the plan ladder it is meant to describe.
 */
// Bumped on 31 October for the pre-launch pass: the booking clause now
// carries the off-session deposit/no-show charge mandate, and two sections
// were added - statutory cancellation rights for vouchers/gift cards, and
// the data-processing terms businesses accept for their customer records.
const LAST_UPDATED = new Date(Date.UTC(2026, 9, 31)); // 31 October 2026

/** "3 August 2026" / "3 Ağustos 2026" - no weekday on a revision line. */
function publishedOn(locale: Locale, date: Date): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "long", year: "numeric" }).format(date);
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("terms.metaTitle"),
    description: t("terms.metaDescription"),
  };
}

export default async function TermsPage() {
  const locale = await getServerLocale();
  const t = await serverT(marketingMessages);

  return (
    <StaticPage
      toc
      eyebrow={t("terms.eyebrow")}
      title={t("terms.title")}
      updated={publishedOn(locale, LAST_UPDATED)}
      intro={t("terms.intro")}
    >
      {/*
        The English text is the operative document; the translation is a
        convenience. Only the Turkish rendering carries the notice.
      */}
      {locale === "tr" && (
        <p className="text-sm font-semibold text-gray-500">{t("staticPage.turkishNotice")}</p>
      )}

      <Section title={t("terms.using.title")}>
        <p>{t("terms.using.body")}</p>
      </Section>

      <Section title={t("terms.bookings.title")}>
        <p>{t("terms.bookings.body")}</p>
      </Section>

      <Section title={t("terms.cancellations.title")}>
        <p>{t("terms.cancellations.body")}</p>
      </Section>

      {/*
        This section is the contractual statement of what a business pays, and
        it spent months contradicting the plan ladder it is supposed to describe
        - "free to join", a monthly charge per additional team member, and a
        12%/6% commission split no plan has ever charged. Every figure below now
        interpolates from src/lib/plans.ts, so the terms cannot drift from the
        code that bills.
      */}
      <Section title={t("terms.fees.title")}>
        <p>{t("terms.fees.responsibility")}</p>
        <p>{t("terms.fees.plans", PLAN_VARS)}</p>
        <p>{t("terms.fees.commission", PLAN_VARS)}</p>
        <p>{t("terms.fees.cardPayments", PLAN_VARS)}</p>
        <p>{t("terms.fees.promotion", PLAN_VARS)}</p>
      </Section>

      <Section title={t("terms.payments.title")}>
        <p>{t("terms.payments.body")}</p>
      </Section>

      <Section title={t("terms.dataProcessing.title")}>
        <p>{t("terms.dataProcessing.body")}</p>
      </Section>

      <Section title={t("terms.acceptable.title")}>
        <p>{t("terms.acceptable.body")}</p>
      </Section>

      <Section title={t("terms.liability.title")}>
        <p>{t("terms.liability.body")}</p>
      </Section>

      <Section title={t("terms.contact.title")}>
        <p>
          {t("terms.contact.prefix")}{" "}
          <a href="mailto:support@turkanabla.com" className="inline-flex min-h-[44px] max-w-full items-center [overflow-wrap:anywhere] text-accent-ink font-semibold hover:underline">support@turkanabla.com</a>
          {t("terms.contact.suffix")}
        </p>
      </Section>

    </StaticPage>
  );
}
