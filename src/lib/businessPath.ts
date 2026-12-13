/**
 * Public profile path. /business/[id] resolves a slug, an old slug alias or a
 * raw id, so the readable slug is preferred wherever the data carries one and
 * the id is the fallback for rows that have none yet.
 */
export function businessPath(business: { id: string; slug?: string | null }): string {
  const slug = typeof business.slug === "string" ? business.slug.trim() : "";
  return `/business/${encodeURIComponent(slug || business.id)}`;
}
