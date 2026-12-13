import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { clientIp, enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { JOB_DRAFT_MAX_UPLOADS, JOB_DRAFT_UPLOADS_PER_HOUR_ALL } from "@/lib/jobDraft";
import { findJobDraft, jobDraftPhotoFolder } from "@/lib/jobDraftServer";
import { publicErrorMessage } from "@/lib/publicError";
import { looksLikeJpeg } from "@/lib/businessImages";
import { JOB_MAX_PHOTOS, JOB_PHOTO_MAX_BYTES, stripJpegMetadata } from "@/lib/jobs";
import { jobPhotoFolder } from "@/lib/jobsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { jobsMessages } from "@/lib/i18n/messages/jobs";

/**
 * Inspiration photo for a job - the same mechanism as offer photos
 * (/api/uploads/offer-image): the browser downscales and re-encodes to JPEG,
 * the server accepts only real JPEG bytes under 4MB and stores them in Vercel
 * Blob. Customer accounts only. The folder is a one-way hash of the caller's
 * id (jobPhotoFolder), so a photo URL shown to businesses carries no customer
 * id; POST /api/jobs accepts only URLs in the caller's own folder.
 *
 * A visitor who is not signed in yet may add photos to the job form she is
 * filling in, so they are not lost when she goes to sign in. That needs her
 * job draft (the httpOnly cookie from PUT /api/jobs/draft): the photo goes
 * into that draft's own hashed folder, is capped per draft and per address,
 * and is deleted with the draft if it is abandoned. It only reaches a job -
 * and businesses - after she has signed in (POST /api/jobs/draft/submit moves
 * it into her own folder).
 */
export async function POST(request: Request) {
  const t = makeT(jobsMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    // Signed in: her own folder. Not signed in: her draft's folder.
    let folder: string;
    let draftId: string | null = null;
    if (request.headers.get("authorization")) {
      const user = await requireServerUser(request);
      if (user.role !== "customer") return NextResponse.json({ error: t("jobs.api.customersOnly") }, { status: 403 });
      await enforceDurableRateLimit(`job-photo:${user.uid}`, 20, 60 * 60 * 1000);
      if (user.verifyLater.unverified) {
        // Verify later: an unconfirmed account costs nothing to make, so its
        // photos get the same caps as a signed-out visitor's draft (per
        // account per day, per address, and across all visitors).
        await enforceDurableRateLimit(`job-photo-unverified:${user.uid}`, JOB_DRAFT_MAX_UPLOADS, 24 * 60 * 60 * 1000);
        await enforceDurableRateLimit(`job-photo-draft:${clientIp(request)}`, 12, 60 * 60 * 1000);
        await enforceDurableRateLimit("job-photo-draft:all", JOB_DRAFT_UPLOADS_PER_HOUR_ALL, 60 * 60 * 1000);
      }
      folder = jobPhotoFolder(user.uid);
    } else {
      const draft = await findJobDraft(getSupabaseAdmin(), request);
      if (!draft || draft.jobId) return NextResponse.json({ error: t("jobs.form.signInPhotos"), code: "no_draft" }, { status: 401 });
      await enforceDurableRateLimit(`job-photo-draft:${clientIp(request)}`, 12, 60 * 60 * 1000);
      // And across ALL visitors: rotating addresses cannot fill the store.
      await enforceDurableRateLimit("job-photo-draft:all", JOB_DRAFT_UPLOADS_PER_HOUR_ALL, 60 * 60 * 1000);
      if (draft.uploadsCount >= JOB_DRAFT_MAX_UPLOADS) return NextResponse.json({ error: t("jobs.api.upload.tooMany", { count: JOB_MAX_PHOTOS }) }, { status: 429 });
      folder = jobDraftPhotoFolder(draft.id);
      draftId = draft.id;
    }

    if (request.headers.get("content-type") !== "image/jpeg") {
      return NextResponse.json({ error: t("jobs.api.upload.type") }, { status: 415 });
    }
    const body = await request.arrayBuffer();
    if (body.byteLength === 0) return NextResponse.json({ error: t("jobs.api.upload.empty") }, { status: 400 });
    if (body.byteLength > JOB_PHOTO_MAX_BYTES) return NextResponse.json({ error: t("jobs.api.upload.size") }, { status: 413 });
    // The header is the client's claim; the bytes must agree (no HTML/SVG on our Blob domain).
    if (!looksLikeJpeg(new Uint8Array(body, 0, Math.min(body.byteLength, 4)))) {
      return NextResponse.json({ error: t("jobs.api.upload.type") }, { status: 415 });
    }

    // Businesses see these photos: never pass on EXIF/GPS or other metadata.
    const clean = stripJpegMetadata(new Uint8Array(body));
    if (!clean) return NextResponse.json({ error: t("jobs.api.upload.type") }, { status: 415 });

    if (draftId) {
      // Counted before the upload, so a burst cannot slip past the cap.
      const admin = getSupabaseAdmin();
      const { data: counted, error: countError } = await admin.rpc("count_job_draft_upload", { p_draft: draftId, p_max: JOB_DRAFT_MAX_UPLOADS });
      if (countError) throw new Error(countError.message);
      if (counted !== true) return NextResponse.json({ error: t("jobs.api.upload.tooMany", { count: JOB_MAX_PHOTOS }) }, { status: 429 });
    }

    const path = `job-photos/${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;
    const blob = await put(path, Buffer.from(clean.buffer, clean.byteOffset, clean.byteLength), { access: "public", contentType: "image/jpeg", addRandomSuffix: false });
    return NextResponse.json({ url: blob.url });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("jobs.api.upload.failed"), localeFromRequest(request)) }, { status: serverErrorStatus(error) });
  }
}
