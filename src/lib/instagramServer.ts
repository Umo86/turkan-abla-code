import "server-only";

import { unstable_cache } from "next/cache";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  FEED_TILE_COUNT,
  INSTAGRAM_PROVIDER,
  createCooldown,
  fetchInstagramMedia,
  mapMediaToTiles,
  type InstagramTile,
} from "@/lib/instagram";

/**
 * Server half of the Instagram feed. The access token never leaves this file's
 * callers: it is read from public.integration_tokens (migration 0036, RLS on,
 * no policies) or, failing that, the INSTAGRAM_ACCESS_TOKEN env var.
 */

export const INSTAGRAM_FEED_TAG = "instagram-feed";
/** Seconds. Instagram CDN image URLs expire, so this stays far under a day. */
export const INSTAGRAM_FEED_REVALIDATE_SECONDS = 1800;
/** Seconds to leave Instagram alone after a failed fetch (per server instance). */
const FAILURE_COOLDOWN_MS = 60_000;

export interface StoredInstagramToken {
  token: string;
  source: "database" | "env";
  updatedAt: Date | null;
  expiresAt: Date | null;
  username: string | null;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? date : null;
}

/**
 * The database row wins; the env var is the bootstrap fallback. Returns null
 * only when the database answered and no key is set anywhere. If the database
 * cannot be read (and there is no env key) it THROWS, so callers never mistake
 * an outage for "not configured" (that would cache placeholders over a good feed).
 */
export async function getInstagramToken(): Promise<StoredInstagramToken | null> {
  let lookupFailure: string | null = null;
  try {
    // The query builder returns { data, error } rather than throwing.
    const { data, error } = await getSupabaseAdmin()
      .from("integration_tokens")
      .select("token, expires_at, updated_at, account_username")
      .eq("provider", INSTAGRAM_PROVIDER)
      .maybeSingle();
    if (error) {
      lookupFailure = error.message || "database error";
    } else if (data?.token && typeof data.token === "string") {
      return {
        token: data.token,
        source: "database",
        updatedAt: toDate(data.updated_at),
        expiresAt: toDate(data.expires_at),
        username: typeof data.account_username === "string" ? data.account_username : null,
      };
    }
  } catch (error) {
    lookupFailure = error instanceof Error ? error.message : "database error";
  }
  const envToken = process.env.INSTAGRAM_ACCESS_TOKEN?.trim();
  if (lookupFailure) console.error("Instagram key lookup failed:", lookupFailure);
  if (envToken) return { token: envToken, source: "env", updatedAt: null, expiresAt: null, username: null };
  if (lookupFailure) throw new Error("Instagram settings are unavailable.");
  return null;
}

export async function saveInstagramToken(input: {
  token: string;
  expiresAt: Date | null;
  username: string | null;
  updatedBy: string;
}): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("integration_tokens")
    .upsert(
      {
        provider: INSTAGRAM_PROVIDER,
        token: input.token,
        expires_at: input.expiresAt ? input.expiresAt.toISOString() : null,
        account_username: input.username,
        updated_at: new Date().toISOString(),
        updated_by: input.updatedBy,
      },
      { onConflict: "provider" },
    );
  if (error) throw new Error(error.message);
}

export async function clearInstagramToken(): Promise<void> {
  const { error } = await getSupabaseAdmin().from("integration_tokens").delete().eq("provider", INSTAGRAM_PROVIDER);
  if (error) throw new Error(error.message);
}

export { fetchInstagramMedia, fetchInstagramUsername, refreshInstagramAccessToken } from "@/lib/instagram";

export interface InstagramFeed {
  status: "ok" | "unconfigured";
  tiles: InstagramTile[];
}

/**
 * Cached for INSTAGRAM_FEED_REVALIDATE_SECONDS. An Instagram failure THROWS
 * inside the cache scope so a failed refresh never overwrites a good cached
 * feed; getInstagramFeed() turns the throw into an empty result for the page.
 */
const failureCooldown = createCooldown(FAILURE_COOLDOWN_MS);

const loadFeedCached = unstable_cache(
  async (): Promise<InstagramFeed> => {
    if (failureCooldown.active()) throw new Error("Instagram feed cooling down after a failure.");
    try {
      const stored = await getInstagramToken();
      if (!stored) return { status: "unconfigured", tiles: [] };
      const items = await fetchInstagramMedia(stored.token);
      failureCooldown.reset();
      return { status: "ok", tiles: mapMediaToTiles(items, FEED_TILE_COUNT) };
    } catch (error) {
      failureCooldown.trip();
      throw error;
    }
  },
  ["instagram-feed-v1"],
  { revalidate: INSTAGRAM_FEED_REVALIDATE_SECONDS, tags: [INSTAGRAM_FEED_TAG] },
);

/** Called after an admin saves a new key, so an earlier failure does not delay the first fetch with it. */
export function resetInstagramFeedCooldown(): void {
  failureCooldown.reset();
}

/** Never throws: the homepage must render even when Instagram is down. */
export async function getInstagramFeed(): Promise<InstagramTile[]> {
  try {
    return (await loadFeedCached()).tiles;
  } catch (error) {
    console.error("Instagram feed unavailable:", error instanceof Error ? error.message : error);
    return [];
  }
}
