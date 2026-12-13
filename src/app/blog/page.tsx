import type { Metadata } from "next";
import Link from "next/link";
import StaticPage, { Section } from "@/components/StaticPage";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("blog.metaTitle"),
    description: t("blog.metaDescription"),
  };
}

export default async function BlogPage() {
  const t = await serverT(marketingMessages);

  return (
    <StaticPage
      eyebrow={t("blog.eyebrow")}
      title={t("blog.title")}
      intro={t("blog.intro")}
    >
      <Section title={t("blog.comingSoon.title")}>
        {/*
          The two links used to sit inside one sentence. Turkish puts its verb
          last, so a mid-sentence link cannot be translated without splitting
          the clause the wrong way - they are their own lines instead.
        */}
        <p>{t("blog.comingSoon.body")}</p>
        <p>
          <Link href="/discover" className="text-rose font-semibold hover:underline">{t("blog.comingSoon.venues")}</Link>
        </p>
        <p>
          <Link href="/offers" className="text-rose font-semibold hover:underline">{t("blog.comingSoon.offers")}</Link>
        </p>
      </Section>
    </StaticPage>
  );
}
