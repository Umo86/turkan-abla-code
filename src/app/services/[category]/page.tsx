import { notFound, redirect } from "next/navigation";
import { categoryFromSlug } from "@/lib/seo/localSeo";

// /services/<category> has no content of its own; send it to the matching
// filtered search rather than 404 a URL that breadcrumbs and shares may carry.
export default async function Page({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  const match = categoryFromSlug(category);
  if (!match) notFound();
  redirect(`/discover?category=${encodeURIComponent(match.name)}`);
}
