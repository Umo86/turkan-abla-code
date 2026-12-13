import type { Metadata } from "next";
import Link from "next/link";
import { Search, CalendarCheck, Sparkles, Store } from "lucide-react";
import StaticPage, { Section } from "@/components/StaticPage";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { jobPagesMessages } from "@/lib/i18n/messages/jobPages";
import { FREE_BOOKING_LIMIT } from "@/lib/pricingCopy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("howItWorks.metaTitle"),
    description: t("howItWorks.metaDescription"),
  };
}

export default async function HowItWorksPage() {
  const t = await serverT(marketingMessages);
  const tj = await serverT(jobPagesMessages);

  const clientSteps = [
    { icon: Search, title: t("howItWorks.step1.title"), text: t("howItWorks.step1.text") },
    { icon: CalendarCheck, title: t("howItWorks.step2.title"), text: t("howItWorks.step2.text") },
    { icon: Sparkles, title: t("howItWorks.step3.title"), text: t("howItWorks.step3.text") },
  ];

  return (
    <StaticPage
      eyebrow={t("howItWorks.eyebrow")}
      title={t("howItWorks.title")}
      intro={t("howItWorks.intro")}
    >
      <Section title={t("howItWorks.clients.title")}>
        <div className="grid gap-4 sm:grid-cols-3 md:gap-6 not-prose">
          {clientSteps.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.title} className="card-soft p-6">
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-rose/10"><Icon className="text-rose" size={22} aria-hidden="true" /></div>
                <h3 className="text-lg font-bold leading-snug text-gray-900">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-600">{s.text}</p>
              </div>
            );
          })}
        </div>
        <p className="mt-6">
          {t("howItWorks.readyPrefix")}{" "}
          <Link href="/discover" className="font-semibold text-rose underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">{t("howItWorks.readyLink")}</Link>.
        </p>
        <p className="mt-3">
          {tj("link.howItWorks.prefix")}{" "}
          <Link href="/post-a-job" className="font-semibold text-rose underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">{tj("link.howItWorks.link")}</Link>.
        </p>
      </Section>

      <Section title={t("howItWorks.business.title")}>
        <div className="flex items-start gap-3">
          <Store className="text-accent-ink mt-1 flex-shrink-0" size={24} aria-hidden="true" />
          <p className="max-w-[72ch]">
            {t("howItWorks.business.body", { count: FREE_BOOKING_LIMIT })}{" "}
            <Link href="/pricing" className="font-semibold text-rose underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">{t("howItWorks.business.linkPricing")}</Link>{" "}
            {t("howItWorks.business.or")}{" "}
            <Link href="/business" className="font-semibold text-rose underline decoration-accent decoration-2 underline-offset-4 hover:text-accent-ink">{t("howItWorks.business.linkPartner")}</Link>.
          </p>
        </div>
      </Section>
    </StaticPage>
  );
}
