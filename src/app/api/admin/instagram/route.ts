import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { looksLikeInstagramToken, tokenLastFour } from "@/lib/instagram";
import {
  INSTAGRAM_FEED_TAG,
  clearInstagramToken,
  fetchInstagramUsername,
  getInstagramToken,
  refreshInstagramAccessToken,
  resetInstagramFeedCooldown,
  saveInstagramToken,
} from "@/lib/instagramServer";

/**
 * Super-admin controls for the homepage Instagram feed's access token.
 * The token itself is NEVER returned: only its last four characters, where it
 * came from (database or env) and its expiry.
 *
 *   GET                         -> status
 *   POST { action: "save", token } -> validate with Instagram, store, refresh the feed
 *   POST { action: "test" }        -> fetch the account username with the current token
 *   DELETE                      -> remove the stored token (the env var, if any, takes over)
 */

async function status() {
  const stored = await getInstagramToken();
  if (!stored) return { configured: false as const };
  return {
    configured: true as const,
    source: stored.source,
    lastFour: tokenLastFour(stored.token),
    expiresAt: stored.expiresAt?.toISOString() ?? null,
    updatedAt: stored.updatedAt?.toISOString() ?? null,
    username: stored.username,
  };
}

/**
 * Error bodies carry a stable `code` so the admin screen can show its own
 * translated text; `error` is the English fallback. `detail` is Instagram's
 * (already token-scrubbed) message, shown after the translated text.
 */
type ErrorCode = "no-token" | "bad-format" | "rejected" | "unknown-action" | "storage";

function problem(code: ErrorCode, error: string, status: number, detail?: string) {
  return NextResponse.json({ ok: false, code, error, ...(detail ? { detail } : {}) }, { status });
}

function instagramDetail(error: unknown): string | undefined {
  return error instanceof Error && error.message ? error.message : undefined;
}

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);
    return NextResponse.json({ instagram: await status() });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load the Instagram settings.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; token?: unknown };

    if (body.action === "test") {
      const stored = await getInstagramToken();
      if (!stored) return problem("no-token", "No Instagram access key is set.", 400);
      let username: string | null;
      try {
        username = await fetchInstagramUsername(stored.token);
      } catch (error) {
        return problem("rejected", "Instagram did not accept this access key.", 400, instagramDetail(error));
      }
      await writeAdminAudit({
        adminUid: admin.uid,
        adminEmail: admin.email,
        action: "instagram_token.test",
        targetPath: "integration_tokens/instagram",
        diff: { source: stored.source, username },
      });
      return NextResponse.json({ ok: true, username, instagram: await status() });
    }

    if (body.action !== "save") {
      return problem("unknown-action", "Unknown action.", 400);
    }

    const pasted = typeof body.token === "string" ? body.token.trim() : "";
    if (!looksLikeInstagramToken(pasted)) {
      return problem("bad-format", "That does not look like an Instagram access key.", 400);
    }

    let username: string | null;
    try {
      username = await fetchInstagramUsername(pasted);
    } catch (error) {
      return problem("rejected", "Instagram did not accept this access key.", 400, instagramDetail(error));
    }

    // Try an immediate refresh: it returns the exact expiry. Meta refuses for a
    // key under 24 hours old, in which case the pasted key is stored as-is and
    // the daily cron refreshes it later.
    let token = pasted;
    let expiresAt: Date | null = null;
    try {
      const refreshed = await refreshInstagramAccessToken(pasted);
      token = refreshed.token;
      expiresAt = refreshed.expiresAt;
    } catch {
      // keep the pasted key
    }

    try {
      await saveInstagramToken({ token, expiresAt, username, updatedBy: admin.uid });
    } catch (error) {
      // Database errors are logged, never returned (and never mention the key).
      console.error("Saving the Instagram key failed:", error instanceof Error ? error.message : error);
      return problem("storage", "Could not save the Instagram access key.", 500);
    }
    resetInstagramFeedCooldown();
    revalidateTag(INSTAGRAM_FEED_TAG, { expire: 0 });
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "instagram_token.set",
      targetPath: "integration_tokens/instagram",
      diff: { username, lastFour: tokenLastFour(token), expiresAt: expiresAt?.toISOString() ?? null },
    });
    return NextResponse.json({ ok: true, username, instagram: await status() });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update the Instagram settings.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);
    try {
      await clearInstagramToken();
    } catch (error) {
      console.error("Clearing the Instagram key failed:", error instanceof Error ? error.message : error);
      return problem("storage", "Could not remove the Instagram access key.", 500);
    }
    revalidateTag(INSTAGRAM_FEED_TAG, { expire: 0 });
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "instagram_token.clear",
      targetPath: "integration_tokens/instagram",
    });
    return NextResponse.json({ ok: true, instagram: await status() });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not clear the Instagram settings.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
