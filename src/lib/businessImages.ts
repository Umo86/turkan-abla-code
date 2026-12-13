/**
 * Business logos and header images in public LIST payloads.
 *
 * Both columns may hold an inline `data:` URL (the onboarding uploader stores
 * the resized image straight in the row). Inlined into a listing of every
 * business, that turned one request into megabytes of base64. Lists carry a
 * short URL instead - /api/businesses/<id>/logo, which serves the bytes with
 * long caching - and keep plain https/relative URLs as they are.
 *
 * Dependency-free (bar offerRules, itself dependency-free) so node --test can pin it.
 */

import { isOwnOfferImageUrl } from "./offerRules.ts";

export type BusinessImageKind = "logo" | "header";

export function businessImagePath(businessId: string, kind: BusinessImageKind): string {
  const base = `/api/businesses/${encodeURIComponent(businessId)}/logo`;
  return kind === "header" ? `${base}?kind=header` : base;
}

/**
 * A short, stable fingerprint of a stored image (FNV-1a, 32 bit, base 36).
 * Added to the image URL as ?v=, so a NEW upload is a new URL: the CDN keeps
 * /api/businesses/<id>/logo for up to an hour, and without this an owner's
 * new logo stayed hidden behind the old one on her public page for that long.
 */
export function imageVersion(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/**
 * The value a list payload may carry for a stored image. Never a data: URL,
 * and an https URL only when it is this business's own Blob upload (S1,
 * defence in depth: the 0067 constraint pins the Blob host and folder but not
 * the store id, so another Vercel Blob store's file is not rendered either).
 */
export function listImageUrl(
  value: unknown,
  businessId: string,
  kind: BusinessImageKind,
  env: Record<string, string | undefined> = process.env
): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (/^data:image\//i.test(raw)) {
    if (!businessId) return "";
    const path = businessImagePath(businessId, kind);
    return `${path}${path.includes("?") ? "&" : "?"}v=${imageVersion(raw)}`;
  }
  if (/^https:\/\//i.test(raw)) return isOwnOfferImageUrl(raw, businessId, env) ? raw : "";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "";
}

/** Decodes a stored `data:image/(png|jpeg|webp|gif);base64,...` URL. Null for anything else. */
export function decodeImageDataUrl(value: unknown): { contentType: string; bytes: Uint8Array } | null {
  const raw = typeof value === "string" ? value.trim() : "";
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw);
  if (!match) return null;
  const bytes = Uint8Array.from(Buffer.from(match[2].replace(/\s+/g, ""), "base64"));
  if (bytes.length === 0) return null;
  return { contentType: match[1].toLowerCase(), bytes };
}

export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 200;

/** Parses ?limit=&offset= with sane defaults and bounds. */
export function parseListPage(params: URLSearchParams): { limit: number; offset: number } {
  const rawLimit = Number(params.get("limit"));
  const rawOffset = Number(params.get("offset"));
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIST_LIMIT) : DEFAULT_LIST_LIMIT;
  const offset = Number.isInteger(rawOffset) && rawOffset > 0 ? Math.min(rawOffset, 100_000) : 0;
  return { limit, offset };
}

/**
 * The largest inline (data: URL) image a business may store. The browser
 * resizes every upload to a 512px JPEG first (src/lib/imageResize.ts), which
 * is far below this; a bigger value did not come from our uploader.
 */
export const MAX_STORED_IMAGE_CHARS = 400_000;

/**
 * May this value be STORED as a logo/header image? Empty (clears it), a
 * site-relative path (the preset cover images, e.g. /massage.jpg), a base64
 * PNG/JPEG/WebP data URL (what the logo uploader sends), or - the only https
 * URL - a file THIS business uploaded to the app's own Vercel Blob store
 * (isOwnOfferImageUrl). Any other https host was refused from r55: a stored
 * third-party URL put someone else's server behind our public pages and the
 * /api/businesses/<id>/logo route (security S1). Never javascript:, http:, a
 * protocol-relative //host, SVG (scriptable) or anything else. Mirrored by the
 * 0067 check constraint.
 */
export function isAllowedStoredImage(
  value: unknown,
  businessId: string = "",
  env: Record<string, string | undefined> = process.env
): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== "string") return false;
  const raw = value.trim();
  if (raw === "") return true;
  if (/^https:\/\//i.test(raw)) return Boolean(businessId) && isOwnOfferImageUrl(raw, businessId, env);
  if (/^\/(?!\/)[A-Za-z0-9._\-/]+$/.test(raw)) return true;
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw);
}

/**
 * Where GET /api/businesses/<id>/logo may send a browser for a stored https
 * value: only to this business's own upload in our Blob store. Anything else
 * (a legacy third-party URL) is a 404, never an off-site redirect (S1).
 */
export function logoRedirectTarget(
  value: unknown,
  businessId: string,
  env: Record<string, string | undefined> = process.env
): string | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!/^https:\/\//i.test(raw)) return null;
  return isOwnOfferImageUrl(raw, businessId, env) ? raw : null;
}

/** First bytes of a real JPEG (SOI + marker). */
export function looksLikeJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * r34: may next/image's optimizer resize this listing image? Only a plain
 * static file under /public. Everything else stays `unoptimized`: data: URLs,
 * https URLs (no images.remotePatterns are configured, the optimizer would
 * answer 400) and /api/... URLs (the header one carries ?kind=header, and
 * Next 16 refuses local query strings without images.localPatterns).
 */
export function optimizableImageSrc(src: unknown): boolean {
  const value = typeof src === "string" ? src : "";
  return value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/api/") && !value.includes("?");
}

/**
 * May next/image send this src through the optimizer at all? Only a
 * same-origin path with no query string (a /public file, or the cached
 * /api/businesses/<id>/logo route). An https URL (Vercel Blob or any other
 * host: no images.remotePatterns are configured) or a query string makes the
 * optimizer answer 400 and the picture disappears; data: URLs are skipped by
 * next/image itself. Used on the business page, where the business's own
 * header, logo, team avatars and product photos may be https URLs.
 */
export function optimizerCanFetch(src: unknown): boolean {
  const value = typeof src === "string" ? src : "";
  return value.startsWith("/") && !value.startsWith("//") && !value.includes("?");
}
