import type { Metadata } from "next";
import Link from "next/link";
import StaticPage, { Section } from "@/components/StaticPage";
import { serverT } from "@/utils/serverT";
import { getServerLocale } from "@/utils/locale";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { intlLocale, type Locale } from "@/lib/i18n/config";

/**
 * Revision date. Formatted per locale, never stored as prose. Bumped from
 * 13 July because the sharing clause named Google Firebase as the hosting and
 * storage processor; bumped again on 7 August for the new direct-marketing
 * section (consent-based email and SMS marketing, withdrawal routes, consent
 * records); bumped again on 8 August for the new cookies section pointing at
 * the dedicated /cookies disclosure that shipped with the consent banner.
 * The policy commits to reflecting material changes in this date.
 */
// Bumped on 31 October for the pre-launch accuracy pass: named controller
// (placeholders until the company details are final), the real processor
// list (Neon, Infobip, Google, Meta - Supabase removed), international
// transfers, the controller/processor split for salon client lists, a
// concrete retention schedule, and the shipped data-export right.
const LAST_UPDATED = new Date(Date.UTC(2026, 9, 31)); // 31 October 2026

/**
 * "13 July 2026" / "13 Temmuz 2026". format.ts only exposes weekday-bearing
 * long dates, and a weekday on a policy revision line reads like a typo.
 */
function publishedOn(locale: Locale, date: Date): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "long", year: "numeric" }).format(date);
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("privacy.metaTitle"),
    description: t("privacy.metaDescription"),
  };
}

export default async function PrivacyPage() {
  const locale = await getServerLocale();
  const t = await serverT(marketingMessages);

  return (
    <StaticPage
      toc
      eyebrow={t("privacy.eyebrow")}
      title={t("privacy.title")}
      updated={publishedOn(locale, LAST_UPDATED)}
      intro={t("privacy.intro")}
    >
      {/*
        The English text is the operative document; the translation is a
        convenience. Only the Turkish rendering carries the notice - saying it
        on the English page would be nonsense.
      */}
      {locale === "tr" && (
        <p className="text-sm font-semibold text-gray-500">{t("staticPage.turkishNotice")}</p>
      )}

      <Section title={t("privacy.who.title")}>
        <p>
          {t("privacy.who.p1")}{" "}
          <a href="mailto:privacy@turkanabla.com" className="inline-flex min-h-[44px] max-w-full items-center [overflow-wrap:anywhere] text-accent-ink font-semibold hover:underline">privacy@turkanabla.com</a>
          {t("privacy.who.p2")}
        </p>
      </Section>

      <Section title={t("privacy.collect.title")}>
        <ul className="list-disc pl-6 space-y-1">
          <li><strong>{t("privacy.collect.accountLabel")}</strong> — {t("privacy.collect.accountBody")}</li>
          <li><strong>{t("privacy.collect.ageLabel")}</strong> — {t("privacy.collect.ageBody")}</li>
          <li><strong>{t("privacy.collect.bookingLabel")}</strong> — {t("privacy.collect.bookingBody")}</li>
          <li><strong>{t("privacy.collect.paymentLabel")}</strong> — {t("privacy.collect.paymentBody")}</li>
          <li><strong>{t("privacy.collect.usageLabel")}</strong> — {t("privacy.collect.usageBody")}</li>
        </ul>
      </Section>

      <Section title={t("privacy.cookies.title")}>
        <p>
          {t("privacy.cookies.p1")}{" "}
          <Link href="/cookies" className="text-accent-ink font-semibold hover:underline">{t("privacy.cookies.link")}</Link>
          {t("privacy.cookies.p2")}
        </p>
      </Section>

      <Section title={t("privacy.use.title")}>
        <p>{t("privacy.use.body")}</p>
      </Section>

      <Section title={t("privacy.marketing.title")}>
        <p>{t("privacy.marketing.body")}</p>
      </Section>

      <Section title={t("privacy.sharing.title")}>
        <p>{t("privacy.sharing.body")}</p>
      </Section>

      <Section title={t("privacy.roles.title")}>
        <p>{t("privacy.roles.body")}</p>
      </Section>

      <Section title={t("privacy.transfers.title")}>
        <p>{t("privacy.transfers.body")}</p>
      </Section>

      <Section title={t("privacy.retention.title")}>
        <p>{t("privacy.retention.body")}</p>
      </Section>

      <Section title={t("privacy.changes.title")}>
        <p>{t("privacy.changes.body")}</p>
      </Section>

    </StaticPage>
  );
}
