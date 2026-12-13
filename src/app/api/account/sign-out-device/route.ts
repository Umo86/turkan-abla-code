import { NextResponse } from "next/server";
import { REGISTER_DEVICE_COOKIE, clearedDeviceCookie } from "@/lib/verifyLaterServer";
import { isCrossSiteBrowserRequest } from "@/lib/verifyLater";

/**
 * Explicit sign-out: forget this browser's "I started this account" cookie
 * (ta_reg_device, httpOnly, so only the server can remove it). On a shared
 * computer the next person to prove an inbox here must not be treated as the
 * one who registered. No sign-in needed: it only ever clears this browser's
 * own cookie. Refused for a cross-site browser request (a forged sign-out
 * from another site would otherwise clear it).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (isCrossSiteBrowserRequest(request.headers.get("origin"), request.headers.get("sec-fetch-site"), new URL(request.url).origin)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  const hasCookie = (request.headers.get("cookie") || "").includes(`${REGISTER_DEVICE_COOKIE}=`);
  if (hasCookie) response.headers.append("Set-Cookie", clearedDeviceCookie());
  return response;
}
