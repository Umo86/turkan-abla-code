/**
 * Instagram feed: the pure pieces (no network, no database, no Next), so the
 * node test runner can import them directly. The server half that fetches and
 * stores the access token lives in instagramServer.ts.
 *
 * API: Instagram API with Instagram Login (graph.instagram.com), permission
 * instagram_business_basic. Docs:
 *   https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started
 *   https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media
 *   https://developers.facebook.com/documentation/instagram-platform/reference/refresh_access_token
 */

export const INSTAGRAM_GRAPH_BASE = "https://graph.instagram.com";
export const INSTAGRAM_PROVIDER = "instagram";

/** Fields asked of /me/media. `caption` is listed by Meta as Facebook-Login only, so the fetch retries without it if it is refused. */
export const MEDIA_FIELDS = ["id", "caption", "media_type", "media_url", "thumbnail_url", "permalink", "timestamp"] as const;
export const MEDIA_FIELDS_NO_CAPTION = MEDIA_FIELDS.filter((field) => field !== "caption");

/** How many posts the homepage grid shows. */
export const FEED_TILE_COUNT = 6;
/** Alt text is trimmed to this many characters (a full caption is far too long for a screen reader). */
export const ALT_MAX_LENGTH = 120;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Meta refuses to refresh a token younger than 24 hours. */
export const MIN_REFRESH_AGE_MS = DAY_MS;
/** Refresh once a week ... */
export const REFRESH_AFTER_AGE_MS = 7 * DAY_MS;
/** ... or whenever it is within 20 days of expiring. */
export const REFRESH_WHEN_EXPIRES_WITHIN_MS = 20 * DAY_MS;

/** One item from GET /me/media, as Instagram returns it (every field may be missing). */
export interface InstagramMediaItem {
  id?: string;
  caption?: string;
  media_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp?: string;
}

/** What the homepage grid renders: always a square image plus a link. */
export interface InstagramTile {
  id: string;
  imageUrl: string;
  permalink: string;
  /** Trimmed caption; empty when there is none (the UI uses a translated fallback). */
  alt: string;
  kind: "image" | "video" | "carousel";
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** Collapses whitespace, drops hashtag/mention runs at the end, and cuts on a word boundary with an ellipsis. */
export function trimCaption(caption: unknown, max = ALT_MAX_LENGTH): string {
  if (typeof caption !== "string") return "";
  let text = caption.replace(/\s+/g, " ").trim();
  // A caption that ends in a wall of hashtags reads badly as alt text.
  text = text.replace(/(?:\s*[#@][^\s#@]+)+$/u, "").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:!?-]+$/u, "")}…`;
}

/**
 * API items -> grid tiles. Videos use their thumbnail (media_url is the video
 * file itself), images and carousels use media_url (a carousel's media_url is
 * its first image). Anything without an id, an https image or an https
 * permalink is skipped rather than rendered broken.
 */
export function mapMediaToTiles(items: unknown, limit = FEED_TILE_COUNT): InstagramTile[] {
  if (!Array.isArray(items)) return [];
  const tiles: InstagramTile[] = [];
  for (const raw of items) {
    if (tiles.length >= limit) break;
    if (!raw || typeof raw !== "object") continue;
    const item = raw as InstagramMediaItem;
    if (typeof item.id !== "string" || !item.id) continue;
    if (!isHttpsUrl(item.permalink)) continue;
    const type = String(item.media_type ?? "").toUpperCase();
    const kind: InstagramTile["kind"] = type === "VIDEO" ? "video" : type === "CAROUSEL_ALBUM" ? "carousel" : "image";
    const imageUrl = kind === "video" ? item.thumbnail_url : item.media_url;
    if (!isHttpsUrl(imageUrl)) continue;
    tiles.push({ id: item.id, imageUrl, permalink: item.permalink, alt: trimCaption(item.caption), kind });
  }
  return tiles;
}

export type RefreshReason = "no-history" | "too-new" | "expired" | "weekly" | "expiring-soon" | "fresh";

/**
 * Whether the daily cron should refresh the stored long-lived token.
 * `updatedAt` is when the token was stored or last refreshed (null when it only
 * exists in the env var, so its age is unknown); `expiresAt` is null when Meta
 * has not told us yet.
 */
export function shouldRefreshToken(input: {
  updatedAt: Date | null;
  expiresAt: Date | null;
  now: Date;
}): { refresh: boolean; reason: RefreshReason } {
  const now = input.now.getTime();
  const updatedAt = input.updatedAt?.getTime();
  const expiresAt = input.expiresAt?.getTime();
  if (expiresAt !== undefined && Number.isFinite(expiresAt) && expiresAt <= now) return { refresh: false, reason: "expired" };
  if (updatedAt === undefined || !Number.isFinite(updatedAt)) return { refresh: true, reason: "no-history" };
  const age = now - updatedAt;
  if (age < MIN_REFRESH_AGE_MS) return { refresh: false, reason: "too-new" };
  if (age >= REFRESH_AFTER_AGE_MS) return { refresh: true, reason: "weekly" };
  if (expiresAt !== undefined && Number.isFinite(expiresAt) && expiresAt - now <= REFRESH_WHEN_EXPIRES_WITHIN_MS) {
    return { refresh: true, reason: "expiring-soon" };
  }
  return { refresh: false, reason: "fresh" };
}

/** The only part of a token the admin panel ever shows. */
export function tokenLastFour(token: string): string {
  return token.length >= 8 ? token.slice(-4) : "";
}

/** Light shape check on a pasted token before spending an API call on it. */
export function looksLikeInstagramToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_\-.|]{40,1024}$/.test(value);
}

// ---------------------------------------------------------------------------
// Network half (global fetch only, so tests can stub it). Server-side use only:
// every request carries the access token in the query string.
// ---------------------------------------------------------------------------

const REQUEST_TIMEOUT_MS = 5000;

export class InstagramApiError extends Error {
  readonly status: number;
  readonly code?: number;
  constructor(message: string, status: number, code?: number) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Removes the access token (and anything that looks like one) from a message, so no error text can leak it. */
export function scrubToken(message: string, token: string): string {
  let text = token ? message.split(token).join("[key]") : message;
  text = text.replace(/\b(?:IG|EA)[A-Za-z0-9_-]{30,}/g, "[key]");
  return text;
}

/**
 * Whether a refused /me/media call is worth retrying without `caption`. Only a
 * 400 about a field or a permission (code 100 / 10) qualifies; an invalid
 * token (190) or a rate limit (4, 17, 32, 613) would fail again and a retry
 * would only burn more of the rate limit.
 */
export function shouldRetryWithoutCaption(error: unknown): boolean {
  if (!(error instanceof InstagramApiError) || error.status !== 400) return false;
  return error.code === undefined || error.code === 100 || error.code === 10;
}

async function graphGet(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const token = params.access_token ?? "";
  const url = new URL(path, INSTAGRAM_GRAPH_BASE);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  let response: Response;
  let body: Record<string, unknown>;
  try {
    response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const parsed: unknown = await response.json().catch(() => null);
    body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch (error) {
    // Timeout / network failure. Never echo the URL: it carries the access token.
    throw new InstagramApiError(scrubToken(error instanceof Error ? error.message : "Network error", token), 0);
  }
  if (!response.ok) {
    const err = (body.error ?? {}) as { message?: unknown; code?: unknown };
    const message = typeof err.message === "string" && err.message ? err.message : `Instagram returned HTTP ${response.status}`;
    throw new InstagramApiError(scrubToken(message, token), response.status, typeof err.code === "number" ? err.code : undefined);
  }
  return body;
}

/** Latest posts for the token's account. Retries once without `caption` if Instagram refuses that field. */
export async function fetchInstagramMedia(token: string, limit = 12): Promise<unknown[]> {
  const run = (fields: readonly string[]) =>
    graphGet("/me/media", { fields: fields.join(","), limit: String(limit), access_token: token });
  let body: Record<string, unknown>;
  try {
    body = await run(MEDIA_FIELDS);
  } catch (error) {
    if (!shouldRetryWithoutCaption(error)) throw error;
    body = await run(MEDIA_FIELDS_NO_CAPTION);
  }
  // A 200 without a data array is not "an empty account": treat it as a failure so it never replaces a good cached feed.
  if (!Array.isArray(body.data)) throw new InstagramApiError("Instagram returned an unexpected response.", 502);
  return body.data;
}

/** The account the token belongs to (used by the admin "test" button). */
export async function fetchInstagramUsername(token: string): Promise<string | null> {
  const body = await graphGet("/me", { fields: "user_id,username", access_token: token });
  return typeof body.username === "string" ? body.username : null;
}

/** Exchanges a valid long-lived token (at least 24h old) for a fresh 60-day one. `expires_in` is in seconds. */
export async function refreshInstagramAccessToken(token: string): Promise<{ token: string; expiresAt: Date | null }> {
  const body = await graphGet("/refresh_access_token", { grant_type: "ig_refresh_token", access_token: token });
  if (typeof body.access_token !== "string" || !body.access_token) throw new Error("Instagram returned no access token.");
  const expiresIn = Number(body.expires_in);
  return {
    token: body.access_token,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000) : null,
  };
}

/** After a failure, skip Instagram for `ms` so an outage or rate limit is not hammered by every visitor. */
export function createCooldown(ms: number, now: () => number = Date.now) {
  let until = 0;
  return {
    active: () => now() < until,
    trip: () => {
      until = now() + ms;
    },
    reset: () => {
      until = 0;
    },
  };
}
