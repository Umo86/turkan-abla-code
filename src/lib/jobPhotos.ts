"use client";

import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { compressImageToJpeg } from "@/lib/offerImages";

/**
 * Job inspiration photos use the offer-photo mechanism: downscale and
 * re-encode to JPEG in the browser, then POST the bytes to
 * /api/uploads/job-photo, which re-checks type and size and stores the file in
 * Vercel Blob under the customer's own (hashed) folder.
 */

/** What the picker accepts before re-encoding. */
export const JOB_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const JOB_PHOTO_SOURCE_MAX_BYTES = 5 * 1024 * 1024;

export type JobPhotoError = "type" | "size" | "failed" | "signin";

export class JobPhotoUploadError extends Error {
  constructor(public readonly code: JobPhotoError, message?: string) {
    super(message || code);
  }
}

export async function uploadJobPhoto(file: File): Promise<string> {
  if (!(JOB_PHOTO_TYPES as readonly string[]).includes(file.type)) throw new JobPhotoUploadError("type");
  if (file.size > JOB_PHOTO_SOURCE_MAX_BYTES) throw new JobPhotoUploadError("size");
  // Signed in: the photo goes to her own folder. Not signed in: it goes to her
  // job draft (the httpOnly draft cookie rides along), so it is still there
  // after she signs in - the caller makes sure a draft exists first.
  const token = await getSupabaseAccessToken().catch(() => null);
  const blob = await compressImageToJpeg(file);
  const response = await fetch("/api/uploads/job-photo", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await getAppCheckHeader().catch(() => ({}))) },
    body: blob,
    credentials: "same-origin",
  });
  const result = (await response.json().catch(() => ({}))) as { url?: string; error?: string; code?: string };
  if (response.status === 401 && result.code === "no_draft") throw new JobPhotoUploadError("signin");
  if (!response.ok || !result.url) throw new JobPhotoUploadError("failed", result.error);
  return result.url;
}
