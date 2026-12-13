import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { looksLikeJpeg } from "@/lib/businessImages";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Offer photo upload (replaces the browser writing straight to the Supabase
 * Storage bucket `offer-images`; Neon Object Storage is not offered in the
 * London region, so files go to Vercel Blob).
 *
 * The browser has already downscaled and re-encoded the photo to JPEG
 * (offerImages.ts), so bodies are small. The path is prefixed with the
 * caller's own uid - the same ownership rule the storage RLS policy enforced.
 *
 * Requires BLOB_READ_WRITE_TOKEN (set automatically when a Blob store is
 * connected to the Vercel project).
 */

const MAX_MB = 4;
const MAX_BYTES = MAX_MB * 1024 * 1024; // under Vercel's 4.5MB request-body limit

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`offer-image:${user.uid}`, 30, 60 * 60 * 1000);

    if (request.headers.get("content-type") !== "image/jpeg") {
      return NextResponse.json({ error: t("upload.type") }, { status: 415 });
    }
    const body = await request.arrayBuffer();
    if (body.byteLength === 0) return NextResponse.json({ error: t("upload.empty") }, { status: 400 });
    if (body.byteLength > MAX_BYTES) return NextResponse.json({ error: t("upload.size", { mb: MAX_MB }) }, { status: 413 });
    // The Content-Type header is the client's claim; the bytes must agree.
    // Stored publicly under our Blob domain, so anything else (HTML, SVG,
    // scripts) could be served as an attack page from our storage.
    if (!looksLikeJpeg(new Uint8Array(body, 0, Math.min(body.byteLength, 4)))) {
      return NextResponse.json({ error: t("upload.type") }, { status: 415 });
    }

    const path = `offer-images/${user.uid}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;
    const blob = await put(path, body, { access: "public", contentType: "image/jpeg", addRandomSuffix: false });
    return NextResponse.json({ url: blob.url });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("upload.failed"), locale) }, { status: serverErrorStatus(error) });
  }
}
