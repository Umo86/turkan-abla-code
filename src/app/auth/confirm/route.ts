import { NextResponse, type NextRequest } from "next/server";

/**
 * Retired with the move to Neon Auth.
 *
 * On Supabase this route redeemed emailed confirmation links (token_hash), and
 * only on POST, because mail scanners that pre-fetch links were spending
 * single-use tokens on GET. Neon Auth handles its own links: signup and
 * email-change are typed codes, and the password-reset link is verified by
 * Neon Auth itself, which then redirects to /reset-password?token=... .
 *
 * Old Supabase emails may still be sitting in inboxes, so both methods now
 * just send the visitor somewhere useful. Nothing is redeemed here, so a
 * scanner fetching the link changes no state.
 */
function destination(request: NextRequest): URL {
  const type = request.nextUrl.searchParams.get("type");
  const path = type === "recovery" ? "/customer?reset=expired" : "/customer";
  return new URL(path, request.nextUrl.origin);
}

export function GET(request: NextRequest) {
  const response = NextResponse.redirect(destination(request), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

export function POST(request: NextRequest) {
  return GET(request);
}
