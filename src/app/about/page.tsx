import type { Metadata } from "next";
import Link from "next/link";
import StaticPage, { Section } from "@/components/StaticPage";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("about.metaTitle"),
    description: t("about.metaDescription"),
  };
}

export default async function AboutPage() {
  const t = await serverT(marketingMessages);

  return (
    <StaticPage
      eyebrow={t("about.eyebrow")}
      title={t("about.title")}
      intro={t("about.intro")}
    >
      <Section title={t("about.mission.title")}>
        <p>{t("about.mission.p1")}</p>
        <p>{t("about.mission.p2")}</p>
      </Section>

      <Section title={t("about.what.title")}>
        <p>{t("about.what.body")}</p>
      </Section>

      <Section title={t("about.why.title")}>
        <p>{t("about.why.body")}</p>
      </Section>

      <Section title={t("about.standards.title")}>
        <p>{t("about.standards.body")}</p>
      </Section>

      <div className="not-prose">
        <div data-on-dark className="bg-black text-white rounded-3xl">
          <div className="px-6 py-12 text-center md:py-14">
            <h2 className="section-title">{t("about.cta.title")}</h2>
            <p className="section-lede !text-white/85 mx-auto max-w-xl">{t("about.cta.body")}</p>
            <div className="mt-8 flex flex-col sm:flex-row justify-center gap-3 sm:gap-4">
              <Link href="/discover" className="btn-gold px-8 py-3.5">
                {t("about.cta.find")}
              </Link>
              <Link href="/business/start" className="btn-outline-dark px-8 py-3.5">
                {t("about.cta.list")}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </StaticPage>
  );
}
