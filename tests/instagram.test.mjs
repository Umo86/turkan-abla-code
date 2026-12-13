import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  InstagramApiError,
  createCooldown,
  fetchInstagramMedia,
  fetchInstagramUsername,
  refreshInstagramAccessToken,
  scrubToken,
  shouldRetryWithoutCaption,
  ALT_MAX_LENGTH,
  FEED_TILE_COUNT,
  looksLikeInstagramToken,
  mapMediaToTiles,
  shouldRefreshToken,
  tokenLastFour,
  trimCaption,
} from "../src/lib/instagram.ts";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "../src/lib/social.ts";

const DAY = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// API items -> tiles
// ---------------------------------------------------------------------------

const image = { id: "1", media_type: "IMAGE", media_url: "https://scontent.cdninstagram.com/a.jpg", permalink: "https://www.instagram.com/p/A/", caption: "Fresh nails" };
const video = { id: "2", media_type: "VIDEO", media_url: "https://video.cdninstagram.com/v.mp4", thumbnail_url: "https://scontent.cdninstagram.com/t.jpg", permalink: "https://www.instagram.com/reel/B/" };
const carousel = { id: "3", media_type: "CAROUSEL_ALBUM", media_url: "https://scontent.fbcdn.net/first.jpg", permalink: "https://www.instagram.com/p/C/" };

test("video tiles use thumbnail_url, never the video file", () => {
  const [tile] = mapMediaToTiles([video]);
  assert.equal(tile.kind, "video");
  assert.equal(tile.imageUrl, video.thumbnail_url);
});

test("image and carousel tiles use media_url (a carousel's first image)", () => {
  const tiles = mapMediaToTiles([image, carousel]);
  assert.deepEqual(tiles.map((t) => [t.kind, t.imageUrl]), [
    ["image", image.media_url],
    ["carousel", carousel.media_url],
  ]);
  assert.equal(tiles[0].permalink, image.permalink);
  assert.equal(tiles[0].alt, "Fresh nails");
  assert.equal(tiles[1].alt, "", "no caption -> empty alt, the UI supplies a translated fallback");
});

test("items missing an id, image or permalink are skipped, not rendered broken", () => {
  const tiles = mapMediaToTiles([
    { ...image, id: undefined },
    { ...image, id: "x1", permalink: undefined },
    { ...image, id: "x2", media_url: undefined },
    { ...video, id: "x3", thumbnail_url: undefined }, // copyrighted-audio reels can lack media
    { ...image, id: "x4", media_url: "http://insecure.example/a.jpg" },
    { ...image, id: "x5", permalink: "javascript:alert(1)" },
    null,
    "junk",
    image,
  ]);
  assert.deepEqual(tiles.map((t) => t.id), ["1"]);
  assert.deepEqual(mapMediaToTiles(undefined), []);
  assert.deepEqual(mapMediaToTiles({ data: [] }), []);
});

test("the grid is capped at the tile count", () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ ...image, id: String(i) }));
  assert.equal(mapMediaToTiles(many).length, FEED_TILE_COUNT);
  assert.equal(mapMediaToTiles(many, 4).length, 4);
});

test("captions are trimmed for alt text", () => {
  assert.equal(trimCaption("  Glow   up\n\nday  "), "Glow up day");
  assert.equal(trimCaption("Brows done ✨ #brows #london @salon"), "Brows done ✨");
  assert.equal(trimCaption(undefined), "");
  assert.equal(trimCaption(42), "");
  const long = "Lorem ipsum dolor sit amet ".repeat(20);
  const trimmed = trimCaption(long);
  assert.ok(trimmed.length <= ALT_MAX_LENGTH, `length ${trimmed.length}`);
  assert.ok(trimmed.endsWith("…"));
  assert.ok(!trimmed.includes("  "));
});

// ---------------------------------------------------------------------------
// Token refresh decision
// ---------------------------------------------------------------------------

const now = new Date("2026-11-21T12:00:00Z");
const ago = (days) => new Date(now.getTime() - days * DAY);
const ahead = (days) => new Date(now.getTime() + days * DAY);

test("refresh weekly, or when expiry is within 20 days", () => {
  assert.deepEqual(shouldRefreshToken({ updatedAt: ago(8), expiresAt: ahead(52), now }), { refresh: true, reason: "weekly" });
  assert.deepEqual(shouldRefreshToken({ updatedAt: ago(3), expiresAt: ahead(15), now }), { refresh: true, reason: "expiring-soon" });
  assert.deepEqual(shouldRefreshToken({ updatedAt: ago(3), expiresAt: ahead(57), now }), { refresh: false, reason: "fresh" });
  assert.deepEqual(shouldRefreshToken({ updatedAt: ago(3), expiresAt: null, now }), { refresh: false, reason: "fresh" });
});

test("never refresh a token under 24 hours old or already expired", () => {
  assert.deepEqual(shouldRefreshToken({ updatedAt: ago(0.5), expiresAt: ahead(5), now }), { refresh: false, reason: "too-new" });
  assert.deepEqual(shouldRefreshToken({ updatedAt: ago(30), expiresAt: ago(1), now }), { refresh: false, reason: "expired" });
});

test("an env-only token (unknown age) is refreshed so it moves into the database", () => {
  assert.deepEqual(shouldRefreshToken({ updatedAt: null, expiresAt: null, now }), { refresh: true, reason: "no-history" });
});

test("only the last four characters of a token are ever displayed", () => {
  assert.equal(tokenLastFour("IGAAabcdefghijklmnopWXYZ"), "WXYZ");
  assert.equal(tokenLastFour("short"), "");
  assert.ok(looksLikeInstagramToken("IGAA" + "x".repeat(60)));
  assert.ok(!looksLikeInstagramToken("not a token"));
  assert.ok(!looksLikeInstagramToken(undefined));
});

// ---------------------------------------------------------------------------
// Static checks: admin guard, cron auth, server-only token, single source
// ---------------------------------------------------------------------------

test("the admin Instagram route requires admin and audits every change", () => {
  const source = readFileSync("src/app/api/admin/instagram/route.ts", "utf8");
  const handlers = source.match(/export async function (GET|POST|PATCH|DELETE|PUT)\b/g) ?? [];
  const guards = source.match(/await requireAdmin\(request\)/g) ?? [];
  assert.ok(handlers.length >= 3);
  assert.equal(guards.length, handlers.length);
  assert.match(source, /instagram_token\.set/);
  assert.match(source, /instagram_token\.clear/);
  // The response must never carry the token itself.
  assert.doesNotMatch(source, /token:\s*stored\.token/);
});

test("the token refresh cron checks CRON_SECRET and is scheduled daily", () => {
  const source = readFileSync("src/app/api/cron/instagram-token/route.ts", "utf8");
  assert.match(source, /CRON_SECRET/);
  assert.match(source, /safeEqual/);
  const vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
  const cron = vercel.crons.find((c) => c.path === "/api/cron/instagram-token");
  assert.ok(cron, "cron listed in vercel.json");
  assert.match(cron.schedule, /^\d+ \d+ \* \* \*$/, "daily (Vercel Hobby)");
});

test("the token is only handled server-side, from a locked-down table", () => {
  assert.match(readFileSync("src/lib/instagramServer.ts", "utf8"), /^import "server-only";/);
  const migration = readFileSync("supabase/migrations/0036_integration_tokens.sql", "utf8");
  assert.match(migration, /enable row level security/);
  assert.doesNotMatch(migration, /create policy/i);
  assert.match(migration, /revoke all on public\.integration_tokens from public/);
  for (const file of ["src/components/instagram/InstagramSection.tsx", "src/components/instagram/InstagramTileImage.tsx", "src/components/Footer.tsx"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /INSTAGRAM_ACCESS_TOKEN|access_token/, file);
  }
});

test("social links come from one place", () => {
  assert.equal(INSTAGRAM_HANDLE, "@turkanabla.co.uk");
  assert.equal(INSTAGRAM_URL, "https://www.instagram.com/turkanabla.co.uk/");
  for (const file of ["src/app/coming-soon/page.tsx", "src/components/Footer.tsx", "src/components/Navbar.tsx", "src/components/instagram/InstagramSection.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /from "@\/lib\/social"/, file);
    assert.doesNotMatch(source, /instagram\.com\/turkanabla/, `${file} hard-codes the URL`);
  }
});

// ---------------------------------------------------------------------------
// API calls against a stubbed fetch (no network, no real credentials)
// ---------------------------------------------------------------------------

const TOKEN = "IGAAtesttesttesttesttesttesttesttesttesttesttest1234";

/** Replaces global fetch for one test; `handler(url)` returns a Response (or throws). Records every URL. */
async function withFetch(handler, run) {
  const original = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url);
    return handler(url, urls.length);
  };
  try {
    return await run(urls);
  } finally {
    globalThis.fetch = original;
  }
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("media request uses graph.instagram.com /me/media with a limit and the token", async () => {
  await withFetch(() => json({ data: [image] }), async (urls) => {
    const items = await fetchInstagramMedia(TOKEN);
    assert.equal(items.length, 1);
    assert.equal(urls.length, 1);
    assert.equal(urls[0].origin, "https://graph.instagram.com");
    assert.equal(urls[0].pathname, "/me/media");
    assert.equal(urls[0].searchParams.get("limit"), "12");
    assert.equal(urls[0].searchParams.get("access_token"), TOKEN);
    assert.match(urls[0].searchParams.get("fields"), /caption/);
  });
});

test("an empty account is a valid empty feed, but a 200 without data is a failure", async () => {
  await withFetch(() => json({ data: [] }), async () => assert.deepEqual(await fetchInstagramMedia(TOKEN), []));
  await withFetch(() => json({ nothing: true }), async () => {
    await assert.rejects(fetchInstagramMedia(TOKEN), InstagramApiError);
  });
  await withFetch(() => new Response("<html>oops</html>", { status: 200 }), async () => {
    await assert.rejects(fetchInstagramMedia(TOKEN), InstagramApiError);
  });
  await withFetch(() => new Response("[]", { status: 200 }), async () => {
    await assert.rejects(fetchInstagramMedia(TOKEN), InstagramApiError);
  });
});

test("caption is dropped and retried once only when Instagram refuses the field", async () => {
  await withFetch(
    (url, n) => (n === 1 ? json({ error: { message: "(#100) Tried accessing nonexisting field (caption)", code: 100 } }, 400) : json({ data: [image] })),
    async (urls) => {
      assert.equal((await fetchInstagramMedia(TOKEN)).length, 1);
      assert.equal(urls.length, 2);
      assert.doesNotMatch(urls[1].searchParams.get("fields"), /caption/);
      assert.match(urls[1].searchParams.get("fields"), /media_url/);
    },
  );
});

test("an invalid token or a rate limit is NOT retried (it would fail again and burn the limit)", async () => {
  for (const [status, code] of [[400, 190], [400, 4], [400, 17], [400, 613], [429, undefined], [500, undefined]]) {
    await withFetch(() => json({ error: { message: "nope", code } }, status), async (urls) => {
      await assert.rejects(fetchInstagramMedia(TOKEN), (error) => error instanceof InstagramApiError && error.status === status);
      assert.equal(urls.length, 1, `status ${status} code ${code}`);
    });
  }
  assert.ok(shouldRetryWithoutCaption(new InstagramApiError("x", 400, 100)));
  assert.ok(!shouldRetryWithoutCaption(new InstagramApiError("x", 400, 190)));
  assert.ok(!shouldRetryWithoutCaption(new Error("boom")));
});

test("error messages never contain the access token or the request URL", async () => {
  await withFetch(() => json({ error: { message: `Invalid OAuth access token ${TOKEN}`, code: 190 } }, 400), async () => {
    await assert.rejects(fetchInstagramMedia(TOKEN), (error) => !error.message.includes(TOKEN) && !error.message.includes("access_token"));
  });
  // A network failure whose message embeds the URL.
  await withFetch(() => { throw new TypeError(`fetch failed https://graph.instagram.com/me?access_token=${TOKEN}`); }, async () => {
    await assert.rejects(fetchInstagramUsername(TOKEN), (error) => error instanceof InstagramApiError && !error.message.includes(TOKEN));
  });
  assert.equal(scrubToken(`bad ${TOKEN} here`, TOKEN), "bad [key] here");
  assert.ok(!scrubToken("IGAA" + "z".repeat(60), "other").includes("zzzz"));
});

test("a timeout surfaces as an error, not a hang or an unhandled rejection", async () => {
  await withFetch(() => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); }, async () => {
    await assert.rejects(fetchInstagramMedia(TOKEN), InstagramApiError);
  });
});

test("refresh uses ig_refresh_token and converts expires_in (seconds) to a date", async () => {
  await withFetch(() => json({ access_token: "NEWTOKEN", token_type: "bearer", expires_in: 5183944 }), async (urls) => {
    const before = Date.now();
    const result = await refreshInstagramAccessToken(TOKEN);
    assert.equal(urls[0].pathname, "/refresh_access_token");
    assert.equal(urls[0].searchParams.get("grant_type"), "ig_refresh_token");
    assert.equal(result.token, "NEWTOKEN");
    const days = (result.expiresAt.getTime() - before) / DAY;
    assert.ok(days > 59.9 && days < 60.1, `${days} days`);
  });
  await withFetch(() => json({ access_token: "NEWTOKEN" }), async () => {
    assert.equal((await refreshInstagramAccessToken(TOKEN)).expiresAt, null);
  });
  await withFetch(() => json({ token_type: "bearer" }), async () => {
    await assert.rejects(refreshInstagramAccessToken(TOKEN));
  });
  await withFetch(() => json({ error: { message: "Token must be at least 24 hours old", code: 190 } }, 400), async () => {
    await assert.rejects(refreshInstagramAccessToken(TOKEN), InstagramApiError);
  });
});

test("username lookup tolerates a missing username", async () => {
  await withFetch(() => json({ user_id: "1" }), async () => assert.equal(await fetchInstagramUsername(TOKEN), null));
  await withFetch(() => json({ user_id: "1", username: "turkanabla.co.uk" }), async () => {
    assert.equal(await fetchInstagramUsername(TOKEN), "turkanabla.co.uk");
  });
});

test("the failure cooldown blocks calls for its window, then lets one through", () => {
  let clock = 1000;
  const cooldown = createCooldown(60_000, () => clock);
  assert.equal(cooldown.active(), false);
  cooldown.trip();
  assert.equal(cooldown.active(), true);
  clock += 59_000;
  assert.equal(cooldown.active(), true);
  clock += 2_000;
  assert.equal(cooldown.active(), false);
  cooldown.trip();
  cooldown.reset();
  assert.equal(cooldown.active(), false);
});

// ---------------------------------------------------------------------------
// Static checks for the behaviours that live in server-only modules
// ---------------------------------------------------------------------------

test("a database error is never mistaken for 'no key set' (it would cache placeholders over a good feed)", () => {
  const source = readFileSync("src/lib/instagramServer.ts", "utf8");
  assert.match(source, /const \{ data, error \} = await getSupabaseAdmin\(\)/, "the query result's error must be read");
  assert.match(source, /if \(lookupFailure\) throw new Error/);
  // The thrown text must not trip serverErrorStatus's /token|session|authorization/ -> 401 mapping.
  assert.doesNotMatch(source.match(/throw new Error\("Instagram settings[^)]*\)/)?.[0] ?? "", /token|session|authoriz|bearer/i);
});

test("the admin route returns stable codes, never database text, and guards every method", () => {
  const source = readFileSync("src/app/api/admin/instagram/route.ts", "utf8");
  assert.match(source, /code: ErrorCode|problem\("storage"/);
  assert.match(source, /resetInstagramFeedCooldown\(\)/);
  const appChecks = source.match(/await requireAppCheck\(request\)/g) ?? [];
  assert.equal(appChecks.length, 3);
  assert.doesNotMatch(source, /NextResponse\.json\([^)]*\btoken\b/, "no response includes a token field");
});

test("the homepage never shows empty placeholder tiles and Turkish/English admin messages match", () => {
  const page = readFileSync("src/app/page.tsx", "utf8");
  assert.match(page, /<Suspense fallback=\{null\}>\s*<InstagramFeedGrid \/>/);
  const section = readFileSync("src/components/instagram/InstagramSection.tsx", "utf8");
  assert.match(section, /if \(tiles\.length === 0\) return null;/);
  assert.doesNotMatch(section, /InstagramPlaceholderGrid/);
  const admin = readFileSync("src/lib/i18n/messages/admin.ts", "utf8");
  const keys = (admin.match(/"instagram\.err\.[a-z-]+\.?[a-z]*"/g) ?? []);
  assert.equal(keys.length % 2, 0, "every instagram.err key exists in both languages");
});
