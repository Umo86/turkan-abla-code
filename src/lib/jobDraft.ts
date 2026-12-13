// "Post a job" drafts: what a visitor typed into the job form before she had
// (or was signed in to) an account, kept so nothing is lost on the way through
// sign-in or registration, and turned into exactly one job afterwards.
//
// Pure and import-light so node --test can pin the rules. The server side is
// src/lib/jobDraftServer.ts and the /api/jobs/draft routes; the table and the
// one-job-per-draft function are migration 0042.

import { JOB_DESCRIPTION_MAX, JOB_MAX_PHOTOS, type TimeOfDay } from "./jobs.ts";

/** httpOnly cookie holding the draft's secret token. Never readable by scripts. */
export const JOB_DRAFT_COOKIE = "ta_job_draft";
/** An abandoned draft (and its photos) is removed this long after its last save. */
export const JOB_DRAFT_TTL_DAYS = 7;
export const JOB_DRAFT_TTL_MS = JOB_DRAFT_TTL_DAYS * 24 * 60 * 60 * 1000;
/** Photos one draft may upload in total (including ones later removed). */
export const JOB_DRAFT_MAX_UPLOADS = JOB_MAX_PHOTOS * 4;
/** Signed-out photo uploads per hour across every visitor (storage-fill cap). */
export const JOB_DRAFT_UPLOADS_PER_HOUR_ALL = 300;
/** The job form. The auto-post flag is the only thing ever put in the URL. */
export const JOB_FORM_PATH = "/customer/jobs/new";
export const JOB_FORM_POST_PATH = `${JOB_FORM_PATH}?post=1`;

/** The form, exactly as typed (money still as text). */
export interface JobDraft {
  category: string;
  description: string;
  flexible: boolean;
  wantedDate: string;
  timeOfDay: TimeOfDay;
  country: string;
  city: string;
  area: string;
  locationType: "salon" | "home";
  budgetMin: string;
  budgetMax: string;
  photos: string[];
  /**
   * The account that typed it while signed in (r28). Absent for a form typed
   * while signed out: that one belongs to whoever signs in or registers next
   * ("do not lose the info"). A form typed as account A is shown to A only.
   */
  ownerId?: string;
}

/** May this viewer (null: signed out) see this draft? */
export function jobDraftVisibleTo(draft: Pick<JobDraft, "ownerId"> | null | undefined, viewerId: string | null | undefined): boolean {
  if (!draft) return false;
  if (!draft.ownerId) return true;
  return Boolean(viewerId) && draft.ownerId === viewerId;
}

/** The draft as it is saved by this viewer: signed in, it becomes hers. */
export function jobDraftOwnedBy(draft: JobDraft, viewerId: string | null | undefined): JobDraft {
  if (!viewerId) return draft;
  return draft.ownerId === viewerId ? draft : { ...draft, ownerId: viewerId };
}

export function emptyDraft(country = "GB", category = ""): JobDraft {
  return {
    category,
    description: "",
    flexible: false,
    wantedDate: "",
    timeOfDay: "any",
    country,
    city: "",
    area: "",
    locationType: "salon",
    budgetMin: "",
    budgetMax: "",
    photos: [],
  };
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");

/** Any job photo URL on our Blob store (the folder is checked when posting). */
const JOB_PHOTO_URL = /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/job-photos\/[a-f0-9]{16,64}\/[A-Za-z0-9_-]{1,80}\.jpg$/;

/**
 * Makes an untrusted draft safe to STORE - bounded strings, known shapes -
 * without judging it. A half-typed form must save; the real validation
 * (validateJobInput) runs when the job is posted.
 */
export function sanitizeJobDraft(raw: unknown): JobDraft {
  const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const timeOfDay = (["morning", "afternoon", "evening", "any"] as const).find((value) => value === body.timeOfDay) ?? "any";
  const photos = Array.isArray(body.photos)
    ? [...new Set(body.photos.filter((url): url is string => typeof url === "string" && JOB_PHOTO_URL.test(url)))].slice(0, JOB_MAX_PHOTOS)
    : [];
  return {
    category: text(body.category, 60),
    description: text(body.description, JOB_DESCRIPTION_MAX),
    flexible: body.flexible === true,
    wantedDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.wantedDate ?? "")) ? String(body.wantedDate) : "",
    timeOfDay,
    country: /^[A-Za-z]{2}$/.test(String(body.country ?? "")) ? String(body.country).toUpperCase() : "GB",
    city: text(body.city, 80),
    area: text(body.area, 80),
    locationType: body.locationType === "home" ? "home" : "salon",
    budgetMin: text(body.budgetMin, 9).replace(/[^\d.]/g, ""),
    budgetMax: text(body.budgetMax, 9).replace(/[^\d.]/g, ""),
    photos,
    ...(typeof body.ownerId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(body.ownerId) ? { ownerId: body.ownerId } : {}),
  };
}

/** True when there is nothing worth keeping yet. */
export function isEmptyJobDraft(draft: JobDraft): boolean {
  return !draft.category && !draft.description.trim() && !draft.city.trim() && !draft.wantedDate && !draft.budgetMin && !draft.budgetMax && draft.photos.length === 0;
}

/** "25" / "25.50" -> 2550 minor units; "" -> null; anything else -> NaN. */
export function toMinor(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(trimmed)) return Number.NaN;
  return Math.round(Number(trimmed) * 100);
}

/**
 * The form as the body POST /api/jobs (validateJobInput) expects. The one
 * conversion, used by the signed-in submit and by posting a saved draft, so
 * both create the same job from the same form.
 */
export function jobDraftToBody(draft: JobDraft): Record<string, unknown> {
  return {
    category: draft.category,
    description: draft.description,
    flexible: draft.flexible,
    wantedDate: draft.flexible ? null : draft.wantedDate,
    timeOfDay: draft.flexible ? "any" : draft.timeOfDay,
    country: draft.country,
    city: draft.city,
    area: draft.area,
    locationType: draft.locationType,
    budgetMinMinor: toMinor(draft.budgetMin),
    budgetMaxMinor: toMinor(draft.budgetMax),
    photos: draft.photos,
  };
}

/** The folder segment of a job photo URL, or "". */
export function jobPhotoUrlFolder(url: string): string {
  const match = /\/job-photos\/([a-f0-9]{16,64})\/[A-Za-z0-9_-]{1,80}\.jpg$/.exec(url);
  return match ? match[1] : "";
}

/** The file name (without .jpg) of a job photo URL, or "". */
export function jobPhotoUrlName(url: string): string {
  const match = /\/job-photos\/[a-f0-9]{16,64}\/([A-Za-z0-9_-]{1,80})\.jpg$/.exec(url);
  return match ? match[1] : "";
}

/** Only an internal path back to the job form may trigger the auto-post. */
export function isJobPostReturn(path: string | null | undefined): boolean {
  return path === JOB_FORM_POST_PATH;
}
