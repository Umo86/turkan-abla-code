"use client";

import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { JOB_MAX_PHOTOS } from "@/lib/jobs";
import { emptyDraft, isEmptyJobDraft, sanitizeJobDraft, type JobDraft } from "@/lib/jobDraft";

/**
 * Browser side of "Post a job" drafts.
 *
 * Two copies are kept on purpose:
 *  - the SERVER draft (PUT /api/jobs/draft, found by an httpOnly cookie) is the
 *    one that becomes the job after sign-in, and the only place photos added
 *    while signed out can live;
 *  - localStorage is the instant, offline fallback - it survives a reload even
 *    if a save request never left the phone.
 * Every storage call is wrapped: private mode must never break the form.
 * Nothing about the job is ever put in a URL.
 */

/** localStorage: what was typed. */
export const JOB_DRAFT_KEY = "ta_job_draft_v1";
/** localStorage: "she pressed Post; create the job as soon as she is signed in". */
export const JOB_POST_PENDING_KEY = "ta_job_post_pending";
const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function readLocalJobDraft(): JobDraft | null {
  try {
    const raw = window.localStorage.getItem(JOB_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<JobDraft>;
    return { ...emptyDraft(), ...parsed, photos: Array.isArray(parsed.photos) ? parsed.photos.slice(0, JOB_MAX_PHOTOS) : [] };
  } catch {
    return null;
  }
}

export function writeLocalJobDraft(draft: JobDraft): void {
  try {
    window.localStorage.setItem(JOB_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Private mode: the server draft still holds it.
  }
}

export function clearLocalJobDraft(): void {
  try {
    window.localStorage.removeItem(JOB_DRAFT_KEY);
    window.localStorage.removeItem(JOB_POST_PENDING_KEY);
  } catch {
    // nothing to clear
  }
}

/**
 * Throws away this visitor's unposted job: the copy on this device and the
 * server draft with its photos. Used when a registration is refused for age -
 * nothing a refused applicant typed is kept. Never throws.
 */
export async function discardJobDraft(): Promise<void> {
  clearLocalJobDraft();
  try {
    await fetch("/api/jobs/draft", { method: "DELETE", credentials: "same-origin", cache: "no-store", keepalive: true, headers: { ...(await getAppCheckHeader().catch(() => ({}))) } });
  } catch {
    // The daily cleanup removes an abandoned draft within 7 days.
  }
}

/**
 * Explicit sign-out: the device copy goes once the server holds the draft (or
 * there is nothing unposted). If the server save fails the device copy stays
 * - "never lose the info" wins over tidiness. Never throws.
 */
export async function handOverJobDraftOnSignOut(): Promise<void> {
  const local = readLocalJobDraft();
  if (!local || isEmptyJobDraft(local)) {
    clearLocalJobDraft();
    return;
  }
  if (await saveServerJobDraft(local)) clearLocalJobDraft();
}

/** She pressed "Post" while signed out: remember to finish it after sign-in. */
export function markJobPostPending(): void {
  try {
    window.localStorage.setItem(JOB_POST_PENDING_KEY, String(Date.now()));
  } catch {
    // The sign-in page still returns her to the form with everything filled in.
  }
}

export function clearJobPostPending(): void {
  try {
    window.localStorage.removeItem(JOB_POST_PENDING_KEY);
  } catch {
    // nothing to clear
  }
}

export function isJobPostPending(): boolean {
  try {
    const at = Number(window.localStorage.getItem(JOB_POST_PENDING_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < PENDING_TTL_MS;
  } catch {
    return false;
  }
}

const JOB_POST_LOCK_KEY = "ta_job_post_lock";

/**
 * One tab at a time may post the copy held on this device (the fallback used
 * when there is no server draft). Returns false when another tab took the
 * lock in the last minute, or when storage is unavailable - in both cases the
 * caller must not post, so two tabs can never create two jobs from one form.
 */
export function claimLocalJobPost(): boolean {
  try {
    const held = Number(window.localStorage.getItem(JOB_POST_LOCK_KEY));
    if (Number.isFinite(held) && held > 0 && Date.now() - held < 60_000) return false;
    const mine = Date.now() + Math.random();
    window.localStorage.setItem(JOB_POST_LOCK_KEY, String(mine));
    return Number(window.localStorage.getItem(JOB_POST_LOCK_KEY)) === mine;
  } catch {
    return false;
  }
}

/** Saves the form to the server draft. Resolves false instead of throwing. */
export async function saveServerJobDraft(draft: JobDraft): Promise<boolean> {
  try {
    const response = await fetch("/api/jobs/draft", {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(await getAppCheckHeader().catch(() => ({}))) },
      body: JSON.stringify({ draft }),
      credentials: "same-origin",
      cache: "no-store",
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Her server draft, or null when there is none (or it could not be read). */
export async function fetchServerJobDraft(): Promise<JobDraft | null> {
  try {
    // Signed in, the token goes too: a draft typed as an account is only
    // handed back to that account (GET /api/jobs/draft).
    const token = await getSupabaseAccessToken().catch(() => null);
    const response = await fetch("/api/jobs/draft", { credentials: "same-origin", cache: "no-store", ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}) });
    if (!response.ok) return null;
    const data = (await response.json().catch(() => ({}))) as { draft?: unknown };
    return data.draft ? sanitizeJobDraft(data.draft) : null;
  } catch {
    return null;
  }
}

export interface SubmitDraftResult {
  ok: boolean;
  status: number;
  jobId?: string;
  /** Verify later: the job is held until her email is confirmed. */
  held?: boolean;
  error?: string;
  /** The form field at fault, when the draft did not pass validation. */
  field?: string;
  code?: string;
}

/**
 * Turns the saved draft into a job. Safe to call twice: the server returns the
 * job that already exists for this draft instead of creating another.
 */
export async function submitServerJobDraft(): Promise<SubmitDraftResult> {
  try {
    const token = await getSupabaseAccessToken();
    if (!token) return { ok: false, status: 401 };
    const response = await fetch("/api/jobs/draft/submit", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = (await response.json().catch(() => ({}))) as { job?: { id?: string; held?: boolean }; error?: string; field?: string; code?: string };
    return { ok: response.ok, status: response.status, jobId: data.job?.id, held: data.job?.held === true, error: data.error, field: data.field, code: data.code };
  } catch {
    return { ok: false, status: 0 };
  }
}
