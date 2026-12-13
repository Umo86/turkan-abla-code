import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { copy, del, list } from "@vercel/blob";
import type { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { JOB_DRAFT_COOKIE, JOB_DRAFT_TTL_MS, jobPhotoUrlFolder, jobPhotoUrlName, sanitizeJobDraft, type JobDraft } from "@/lib/jobDraft";

type Admin = ReturnType<typeof getSupabaseAdmin>;

/**
 * Server side of "Post a job" drafts.
 *
 * A draft is one row in public.job_drafts (migration 0042), reachable only
 * with the random token in the visitor's httpOnly cookie. The table stores the
 * SHA-256 of that token, never the token itself, so a database read alone
 * cannot be turned into someone's draft cookie. The browser never sees a draft
 * id: every route finds the row from the cookie.
 */

export interface JobDraftRow {
  id: string;
  payload: JobDraft;
  jobId: string | null;
  postedBy: string | null;
  uploadsCount: number;
}

const DRAFT_COLUMNS = "id, payload, job_id, posted_by, uploads_count, expires_at";

export function newDraftToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashDraftToken(token: string): string {
  return createHash("sha256").update(`job-draft:${token}`).digest("hex");
}

/** Blob folder for a draft's photos: a one-way hash, like a customer's folder. */
export function jobDraftPhotoFolder(draftId: string): string {
  return createHash("sha256").update(`job-draft-photos:${draftId}`).digest("hex").slice(0, 32);
}

/** The token from the request's cookie header, or "". */
export function draftTokenFrom(request: Request): string {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === JOB_DRAFT_COOKIE) {
      const value = part.slice(index + 1).trim();
      return /^[A-Za-z0-9_-]{40,64}$/.test(value) ? value : "";
    }
  }
  return "";
}

/** Set-Cookie value: httpOnly, same-site, secure outside local development. */
export function draftCookie(token: string, maxAgeSeconds: number = Math.floor(JOB_DRAFT_TTL_MS / 1000)): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${JOB_DRAFT_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function clearedDraftCookie(): string {
  return draftCookie("", 0);
}

function toRow(row: Record<string, unknown>): JobDraftRow {
  return {
    id: String(row.id),
    payload: sanitizeJobDraft(row.payload),
    jobId: row.job_id ? String(row.job_id) : null,
    postedBy: row.posted_by ? String(row.posted_by) : null,
    uploadsCount: Number(row.uploads_count) || 0,
  };
}

/** The live draft for this request's cookie, or null (none, unknown, expired). */
export async function findJobDraft(admin: Admin, request: Request): Promise<JobDraftRow | null> {
  const token = draftTokenFrom(request);
  if (!token) return null;
  const { data, error } = await admin.from("job_drafts").select(DRAFT_COLUMNS).eq("token_hash", hashDraftToken(token)).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as Record<string, unknown>;
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) return null;
  return toRow(row);
}

/**
 * Saves the form into the visitor's draft, creating the draft (and its token)
 * the first time. Returns the token to set as a cookie when one was created.
 * A draft that has already become a job is never written to again: a new one
 * is started instead.
 */
export async function saveJobDraft(admin: Admin, request: Request, payload: JobDraft): Promise<{ draft: JobDraftRow; newToken: string | null }> {
  const existing = await findJobDraft(admin, request);
  const expiresAt = new Date(Date.now() + JOB_DRAFT_TTL_MS).toISOString();
  if (existing && !existing.jobId) {
    const { data, error } = await admin
      .from("job_drafts")
      .update({ payload, updated_at: new Date().toISOString(), expires_at: expiresAt })
      .eq("id", existing.id)
      .is("job_id", null)
      .select(DRAFT_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return { draft: toRow(data as Record<string, unknown>), newToken: null };
  }
  const token = newDraftToken();
  const { data, error } = await admin
    .from("job_drafts")
    .insert({ token_hash: hashDraftToken(token), payload, expires_at: expiresAt })
    .select(DRAFT_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return { draft: toRow(data as Record<string, unknown>), newToken: token };
}

/**
 * Moves a draft's photos into the customer's own folder, so the job that is
 * created holds only URLs under the customer's folder - the rule
 * validateJobInput already enforces, and the folder account deletion empties.
 * Deterministic target names: a retry overwrites the same files instead of
 * duplicating them. Photos already in the customer's folder pass through.
 */
export async function adoptDraftPhotos(photos: string[], draftFolder: string, customerFolder: string): Promise<string[]> {
  const adopted: string[] = [];
  for (const url of photos) {
    const folder = jobPhotoUrlFolder(url);
    if (folder === customerFolder) {
      adopted.push(url);
      continue;
    }
    // Anything that is neither hers nor this draft's is dropped, not copied.
    if (folder !== draftFolder) continue;
    const name = jobPhotoUrlName(url);
    if (!name) continue;
    // Copied by PATHNAME, never by the URL as stored: the draft's URL is
    // visitor-supplied, so only its file name is trusted, and only within
    // this draft's own folder on our own store.
    const moved = await copy(`job-photos/${draftFolder}/${name}.jpg`, `job-photos/${customerFolder}/${name}.jpg`, { access: "public", contentType: "image/jpeg", addRandomSuffix: false, allowOverwrite: true });
    adopted.push(moved.url);
  }
  return adopted;
}

/** Deletes every photo left in a draft's folder. Best effort; never throws. */
export async function deleteDraftPhotos(draftId: string): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    const { blobs } = await list({ prefix: `job-photos/${jobDraftPhotoFolder(draftId)}/`, limit: 1000 });
    if (blobs.length > 0) await del(blobs.map((blob) => blob.url));
  } catch (error) {
    console.warn("[job drafts] photo cleanup:", error instanceof Error ? error.message : error);
  }
}

/**
 * Removes drafts past their expiry - abandoned ones (7 days after the last
 * save) and ones that already became a job - together with any photos still in
 * their folders. Called from the daily expire-pending cron.
 */
export async function cleanupExpiredJobDrafts(admin: Admin, limit = 200): Promise<number> {
  const { data, error } = await admin.from("job_drafts").select("id").lte("expires_at", new Date().toISOString()).limit(limit);
  if (error) throw new Error(error.message);
  const ids = ((data ?? []) as Record<string, unknown>[]).map((row) => String(row.id));
  for (const id of ids) await deleteDraftPhotos(id);
  if (ids.length > 0) {
    const { error: deleteError } = await admin.from("job_drafts").delete().in("id", ids);
    if (deleteError) throw new Error(deleteError.message);
  }
  return ids.length;
}
