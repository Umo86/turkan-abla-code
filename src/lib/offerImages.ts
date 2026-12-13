"use client";

import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";

/**
 * Offer photos are stored as files (Vercel Blob, via /api/uploads/offer-image)
 * rather than as base64 in the row. /api/offers returns every live offer in
 * one payload, so inlining image data would bloat that response badly - we
 * store a URL instead. The upload route writes only under the caller's own uid
 * folder, the rule the Supabase storage policy used to enforce.
 */

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_EDGE = 1400;

/** Downscales and re-encodes to JPEG so uploads stay small regardless of source. Shared with job photos (jobPhotos.ts). */
export async function compressImageToJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.drawImage(bitmap, 0, 0, width, height);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || file), "image/jpeg", 0.82);
  });
}

export async function uploadOfferImage(file: File, businessId: string): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  if (file.size > MAX_BYTES) throw new Error("Images must be under 5MB.");

  const blob = await compressImageToJpeg(file);
  void businessId; // the server derives the folder from the verified session
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Please sign in again to upload images.");
  const response = await fetch("/api/uploads/offer-image", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
    body: blob,
  });
  const result = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!response.ok || !result.url) throw new Error(result.error || "Could not upload that image.");
  return result.url;
}

/**
 * Offers created before image upload existed still need to look right, so fall
 * back to the business's own photography and finally a stock image.
 */
export function offerImageFor(offer: { imageUrl?: string; businessImage?: string }): string {
  return offer.imageUrl || offer.businessImage || "/nails.jpg";
}
