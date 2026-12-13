import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { decodeImageDataUrl, logoRedirectTarget } from "@/lib/businessImages";

/**
 * Serves a published business's logo (or ?kind=header image) as bytes, so
 * list payloads can reference it by URL instead of inlining base64. A stored
 * https URL is redirected to ONLY when it is this business's own upload in the
 * app's Blob store; any other host (a legacy third-party URL) is a 404, so the
 * route never sends a browser off-site (security S1). Anything else is a 404.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return new NextResponse(null, { status: 404 });
  const kind = new URL(request.url).searchParams.get("kind") === "header" ? "header" : "logo";

  const { data: row } = await getSupabaseAdmin()
    .from("businesses")
    .select("id, business_name, company_name, slug, listing_status, trust_state, logo, header_image, extra")
    .eq("id", id)
    .maybeSingle();
  if (!row || !isPublishedBusinessRow(row)) return new NextResponse(null, { status: 404 });

  const value = String((kind === "header" ? row.header_image : row.logo) || "").trim();
  if (/^https:\/\//i.test(value)) {
    const target = logoRedirectTarget(value, String(row.id));
    return target ? NextResponse.redirect(target, 302) : new NextResponse(null, { status: 404 });
  }
  const image = decodeImageDataUrl(value);
  if (!image) return new NextResponse(null, { status: 404 });

  // r39: pages now reference logos by this URL instead of inlining them, so
  // repeat views revalidate with the ETag (a 304, no bytes) once the short
  // browser cache runs out. A new upload changes the ETag at once.
  const etag = `"${createHash("sha256").update(value).digest("base64url").slice(0, 27)}"`;
  const caching = {
    "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
  };
  const wanted = request.headers.get("if-none-match") || "";
  if (wanted.split(",").map((tag) => tag.trim().replace(/^W\//, "")).includes(etag)) {
    return new NextResponse(null, { status: 304, headers: caching });
  }

  return new NextResponse(Buffer.from(image.bytes), {
    status: 200,
    headers: { "Content-Type": image.contentType, ...caching },
  });
}
