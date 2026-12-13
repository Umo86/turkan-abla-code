import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { isLocalDevEnvironment } from "@/lib/localEnvironment";
import { safeEqual } from "@/lib/serverAuth";
import { shouldRefreshToken } from "@/lib/instagram";
import {
  INSTAGRAM_FEED_TAG,
  fetchInstagramUsername,
  getInstagramToken,
  refreshInstagramAccessToken,
  saveInstagramToken,
} from "@/lib/instagramServer";

// Keeps the homepage Instagram feed's long-lived token alive. Meta tokens last
// 60 days; this refreshes once a week, or sooner when the token is within 20
// days of expiring, and stores the new token and expiry in
// public.integration_tokens (migration 0036). A token that only exists in the
// INSTAGRAM_ACCESS_TOKEN env var is refreshed into the database on the first
// run, after which the database copy is the one in use.
//
// Scheduled daily in vercel.json (Vercel Hobby allows daily crons only).
// Auth: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`.

export const dynamic = "force-dynamic";

function isAuthorized(request: Request): boolean {
  if (isLocalDevEnvironment()) return true;
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed in production if unconfigured
  const header = request.headers.get("authorization") || "";
  return safeEqual(header, `Bearer ${secret}`);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const stored = await getInstagramToken();
    if (!stored) return NextResponse.json({ success: true, refreshed: false, reason: "not-configured" });

    const decision = shouldRefreshToken({ updatedAt: stored.updatedAt, expiresAt: stored.expiresAt, now: new Date() });
    if (!decision.refresh) {
      return NextResponse.json({ success: true, refreshed: false, reason: decision.reason });
    }

    const next = await refreshInstagramAccessToken(stored.token);
    const username = stored.username ?? (await fetchInstagramUsername(next.token).catch(() => null));
    await saveInstagramToken({ token: next.token, expiresAt: next.expiresAt, username, updatedBy: "cron" });
    revalidateTag(INSTAGRAM_FEED_TAG, "max");
    return NextResponse.json({
      success: true,
      refreshed: true,
      reason: decision.reason,
      expiresAt: next.expiresAt?.toISOString() ?? null,
    });
  } catch (error: unknown) {
    // The message comes from Instagram's error body, never the request URL, so no token leaks here.
    console.error("instagram-token cron failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Refresh failed." }, { status: 500 });
  }
}

export const POST = GET;
