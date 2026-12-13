import type { MetadataRoute } from "next";
import { FEATURE_SLUGS } from "@/lib/marketing/featurePages";
import { INDUSTRY_SLUGS } from "@/lib/marketing/industryPages";
import { countCombos, localSeoPath } from "@/lib/seo/localSeo";
import { getSeoBusinesses } from "@/lib/seo/localSeoServer";

const BASE = "https://www.turkanabla.com";

// XML sitemap for search engines. Only static, public marketing/customer
// pages - business profiles are discovered via internal links.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticPaths = [
    "", "/discover", "/services", "/offers", "/salons", "/professionals", "/gift-cards",
    "/help", "/about", "/how-it-works", "/contact",
    "/privacy", "/terms", "/sitemap",
    "/business", "/business/features", "/pricing", "/business/login", "/business/start",
    // Post-a-job landing pages (customer + business side).
    "/post-a-job", "/business/features/customer-jobs",
  ];
  const featurePaths = FEATURE_SLUGS.map((slug) => `/business/features/${slug}`);
  const industryPaths = INDUSTRY_SLUGS.map((slug) => `/business/${slug}`);
  // Local landing pages: only category x city (x London borough) combinations
  // with at least one published business. Empty ones render but are noindex, so
  // listing them here would contradict their own robots tag. A database blip
  // must not fail the whole sitemap - it just omits this section.
  let localPaths: string[] = [];
  try {
    localPaths = countCombos(await getSeoBusinesses()).map((combo) => localSeoPath(combo.category, combo.city, combo.area));
  } catch (error) {
    console.error("sitemap: local SEO pages skipped", error);
  }
  return [...staticPaths, ...featurePaths, ...industryPaths, ...localPaths].map((path) => ({
    url: `${BASE}${path}`,
    changeFrequency: "weekly",
    priority: path === "" || path === "/business" || path === "/pricing" ? 1 : 0.7,
  }));
}
