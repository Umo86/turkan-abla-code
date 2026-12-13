/**
 * Offer rules that need no database (audit 2026-12-06: M2, M6, M7, L2).
 * Dependency-free so node --test can import it, like plans.ts.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Smallest discounted price an offer may have, in major units. Above every
 * card network minimum we charge in (GBP 0.30, EUR 0.50), and it stops a
 * price like 0.004 being stored as 0 and shown as "100% off" (M7).
 */
export const OFFER_MIN_PRICE = 0.5;

/** Two decimals, rounded half up - the value that is stored and charged. */
export function roundMoney(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Offer and product photos must be files this business uploaded through
 * /api/uploads/offer-image (Vercel Blob, offer-images/<uid>/<ms>-<8 hex>.jpg).
 * Any other URL would load a third-party image on the home page and the
 * offers page - leaking every visitor's IP to it and showing pictures nobody
 * checked (M6). Empty = no photo, which is allowed.
 */
const OWN_IMAGE = /^https:\/\/([a-z0-9-]+)\.public\.blob\.vercel-storage\.com\/offer-images\/([0-9a-f-]{36})\/[0-9]{10,16}-[0-9a-f]{8}\.jpg$/;

/**
 * The app's OWN Blob store id, lower-case, as it appears in its public host
 * (<id>.public.blob.vercel-storage.com). BLOB_STORE_ID wins; otherwise it is
 * read from BLOB_READ_WRITE_TOKEN ("vercel_blob_rw_<storeId>_<secret>", the
 * same split @vercel/blob makes). Without either, uploads cannot happen at
 * all: production then accepts no photo URL, other environments accept any
 * store (local previews only).
 */
export function ownBlobStoreId(env: Record<string, string | undefined> = process.env): string | null {
  const explicit = (env.BLOB_STORE_ID || "").trim().replace(/^store_/i, "");
  const fromToken = (env.BLOB_READ_WRITE_TOKEN || "").trim().split("_")[3] || "";
  const id = (explicit || fromToken).toLowerCase();
  return /^[a-z0-9-]+$/.test(id) ? id : null;
}

export function isOwnOfferImageUrl(url: unknown, businessId: string, env: Record<string, string | undefined> = process.env): boolean {
  const match = OWN_IMAGE.exec(String(url ?? ""));
  if (!match || match[2] !== businessId.toLowerCase()) return false;
  const store = ownBlobStoreId(env);
  // Another Blob store (the business's own, say) is never "ours".
  if (store) return match[1] === store;
  return env.NODE_ENV !== "production";
}

/** For public pages: the URL when it is the business's own upload, else "". */
export function safeOfferImageUrl(url: unknown, businessId: string, env: Record<string, string | undefined> = process.env): string {
  return isOwnOfferImageUrl(url, businessId, env) ? String(url) : "";
}

/**
 * Uses of the monthly offer allowance: offers created since the 1st, plus
 * every renewal since the 1st (extra.renewedAtMs). The same count the
 * database function offers_used_this_month makes (migration 0066).
 */
export function offerUsesThisMonth(
  rows: Array<{ created_at?: unknown; extra?: unknown }>,
  monthStartMs: number
): number {
  let uses = 0;
  for (const row of rows) {
    const created = Date.parse(String(row.created_at ?? ""));
    if (Number.isFinite(created) && created >= monthStartMs) uses += 1;
    const extra = row.extra && typeof row.extra === "object" ? (row.extra as Record<string, unknown>) : {};
    const renewed = Array.isArray(extra.renewedAtMs) ? extra.renewedAtMs : [];
    for (const at of renewed) if (Number(at) >= monthStartMs) uses += 1;
  }
  return uses;
}

/**
 * A renewal's new end (M2). An ended offer runs `days` from now. A LIVE
 * offer is topped up to at most now + `days` - it can no longer be stacked
 * months ahead by pressing renew again and again. null = renewing would not
 * add any time (it is already at the plan's maximum).
 */
export function renewedExpiryMs(
  offer: { live: boolean; expiresAtMs: number },
  days: number,
  now: number = Date.now()
): number | null {
  const next = now + days * DAY_MS;
  if (offer.live && offer.expiresAtMs >= next - 60 * 60 * 1000) return null;
  return next;
}
