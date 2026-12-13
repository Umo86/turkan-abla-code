/**
 * Reads the whole public listing from /api/businesses, which is paged
 * (limit/offset, max 200 per page). Callers that rank or filter the full set
 * client-side (discover, the homepage rails) use this so they keep seeing
 * every business; a caller that only needs the top of the ranking can pass
 * `maxPages: 1`.
 */
export async function fetchPublicBusinesses<T = Record<string, unknown>>(
  options: { pageSize?: number; maxPages?: number; init?: RequestInit } = {}
): Promise<T[]> {
  const pageSize = Math.min(Math.max(options.pageSize ?? 200, 1), 200);
  const maxPages = Math.max(options.maxPages ?? 25, 1);
  const all: T[] = [];
  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const response = await fetch(`/api/businesses?limit=${pageSize}&offset=${pageIndex * pageSize}`, options.init);
    if (!response.ok) throw new Error(`Could not load businesses (${response.status}).`);
    const payload = (await response.json()) as { businesses?: T[]; hasMore?: boolean };
    const page = Array.isArray(payload.businesses) ? payload.businesses : [];
    all.push(...page);
    if (!payload.hasMore || page.length === 0) break;
  }
  return all;
}
