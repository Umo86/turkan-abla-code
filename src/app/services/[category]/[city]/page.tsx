import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LocalLandingPage } from "@/components/seo/LocalLandingPage";
import { getServerLocale } from "@/utils/locale";
import { localSeoPath, matchBusinesses, resolvePlace } from "@/lib/seo/localSeo";
import { getSeoBusinesses } from "@/lib/seo/localSeoServer";
import { buildLocalSeoCopy } from "@/lib/seo/localSeoCopy";

type Params = Promise<{ category: string; city: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { category, city } = await params;
  const place = resolvePlace(category, city);
  if (!place) return { robots: { index: false } };
  const count = matchBusinesses(await getSeoBusinesses(), place).length;
  const copy = buildLocalSeoCopy(place, count, await getServerLocale());
  const path = localSeoPath(place.category, place.city);
  return {
    title: copy.title,
    description: copy.description,
    alternates: { canonical: path },
    // Thin-content guard: a page with no listings is useful to a visitor but
    // not worth an index slot.
    robots: count > 0 ? undefined : { index: false, follow: true },
    openGraph: { title: copy.title, description: copy.description, url: path, type: "website" },
  };
}

export default async function Page({ params }: { params: Params }) {
  const { category, city } = await params;
  const place = resolvePlace(category, city);
  if (!place) notFound();
  return <LocalLandingPage place={place} />;
}
