import type { Metadata } from "next";
import Link from "next/link";
import StaticPage from "@/components/StaticPage";
import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { jobPagesMessages } from "@/lib/i18n/messages/jobPages";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(marketingMessages);
  return {
    title: t("sitemap.metaTitle"),
    description: t("sitemap.metaDescription"),
  };
}

export default async function SitemapPage() {
  const t = await serverT(marketingMessages);
  const tj = await serverT(jobPagesMessages);

  const groups = [
    {
      heading: t("sitemap.group.explore"),
      links: [
        { href: "/", label: t("sitemap.link.home") },
        { href: "/discover", label: t("sitemap.link.discover") },
        { href: "/services", label: t("sitemap.link.services") },
        { href: "/offers", label: t("sitemap.link.offers") },
        { href: "/salons", label: t("sitemap.link.salons") },
        { href: "/professionals", label: t("sitemap.link.professionals") },
        { href: "/gift-cards", label: t("sitemap.link.giftCards") },
        { href: "/post-a-job", label: tj("link.sitemap.customer") },
      ],
    },
    {
      heading: t("sitemap.group.business"),
      links: [
        { href: "/business", label: t("sitemap.link.businessSoftware") },
        { href: "/business/features", label: t("sitemap.link.features") },
        { href: "/business/features/customer-jobs", label: tj("link.sitemap.business") },
        { href: "/pricing", label: t("sitemap.link.pricing") },
        { href: "/business/login", label: t("sitemap.link.businessLogin") },
      ],
    },
    {
      heading: t("sitemap.group.account"),
      links: [
        { href: "/customer", label: t("sitemap.link.customerPortal") },
        { href: "/business/login", label: t("sitemap.link.businessPortal") },
      ],
    },
    {
      heading: t("sitemap.group.company"),
      links: [
        { href: "/about", label: t("sitemap.link.about") },
        { href: "/how-it-works", label: t("sitemap.link.howItWorks") },
        { href: "/blog", label: t("sitemap.link.blog") },
        { href: "/contact", label: t("sitemap.link.contact") },
      ],
    },
    {
      heading: t("sitemap.group.legal"),
      links: [
        { href: "/help", label: t("sitemap.link.help") },
        { href: "/privacy", label: t("sitemap.link.privacy") },
        { href: "/terms", label: t("sitemap.link.terms") },
      ],
    },
  ];

  return (
    <StaticPage eyebrow={t("sitemap.eyebrow")} title={t("sitemap.title")} intro={t("sitemap.intro")}>
      <div className="grid sm:grid-cols-2 gap-8 not-prose">
        {groups.map((g) => (
          <div key={g.heading}>
            <h2 className="text-lg font-bold text-gray-900 mb-3">{g.heading}</h2>
            <ul className="space-y-2">
              {g.links.map((l) => (
                <li key={l.label}>
                  <Link href={l.href} className="text-accent-ink hover:underline">{l.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </StaticPage>
  );
}
