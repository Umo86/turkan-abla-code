import "server-only";

import { GET as getBusinesses } from "@/app/api/businesses/route";
import type { BusinessPayload } from "@/app/business/[id]/BusinessProfileClient";

/**
 * r34 (B3): the public business payload for the server-rendered profile page,
 * produced by the very same handler that answers GET /api/businesses?id=.
 * Called WITHOUT an Authorization header, so it only ever returns a
 * PUBLISHED business (published-only rules, hidden/test listings, slug and
 * alias resolution all exactly as the API applies them). Anything else - not
 * found, not published, a server fault - returns null and the page falls
 * back to its browser fetch, which handles the owner preview with the token.
 */
export async function loadPublicBusinessPayload(id: string): Promise<BusinessPayload | null> {
  try {
    const response = await getBusinesses(new Request(`http://internal.invalid/api/businesses?id=${encodeURIComponent(id)}`));
    if (!response.ok) return null;
    const payload = (await response.json()) as BusinessPayload;
    if (!payload?.business || payload.preview === true) return null;
    return payload;
  } catch {
    return null;
  }
}
