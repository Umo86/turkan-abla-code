import type { Metadata } from "next";
import FeaturePage from "@/components/marketing/FeaturePage";
import { FEATURE_SLUGS, getFeaturePage } from "@/lib/marketing/featurePages";
import { getServerLocale } from "@/utils/locale";

export function generateStaticParams() {
  return FEATURE_SLUGS.map((slug) => ({ slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const content = getFeaturePage(slug, await getServerLocale());
  if (!content) return {};
  const path = `/business/features/${slug}`;
  return {
    title: content.title,
    description: content.metaDescription,
    alternates: { canonical: path },
    openGraph: { title: content.title, description: content.metaDescription, url: path, type: "website" },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <FeaturePage slug={slug} />;
}
