import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { clientIp, enforceDurableRateLimit } from "@/lib/serverAuth";
import { isValidEmail } from "@/lib/validation";
import { isCrossSiteBrowserRequest } from "@/lib/verifyLater";
import { clearPasswordBeforeProof } from "@/lib/verifyLaterServer";

/**
 * Called by our pages just BEFORE they ask Neon Auth for a sign-in code
 * (requestLoginCode in supabaseAuth.ts), and by the business sign-up right
 * after it created the auth user and before the verification code is sent
 * (registerBusinessWithSupabase). If the address belongs to an account
 * that is still unproved and is a customer or has no profile, its credential
 * password is removed now - before the inbox owner can prove the address -
 * so that nobody who chose that password (for instance someone who signed up
 * with her address straight through Neon's API) can open a session after she
 * does. Business, staff and admin accounts are never touched.
 *
 * Always answers { ok: true } the same way, whether or not the address
 * exists, so it reveals nothing. Rate-limited per IP (not per address: see
 * below); over the limit it simply does nothing (the binding step still fails
 * closed).
 */
export const dynamic = "force-dynamic";

const OK = () => NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (isCrossSiteBrowserRequest(request.headers.get("origin"), request.headers.get("sec-fetch-site"), new URL(request.url).origin)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !isValidEmail(email)) return OK();
  // Per IP only. A per-ADDRESS limit would hand the squatter a switch: he
  // could use up her address's allowance from his own connections, and her
  // real call (right before she asks for her code) would then silently do
  // nothing and leave his password in place. Clearing is idempotent and only
  // ever touches an unproved account with no business/staff/admin profile.
  try {
    await enforceDurableRateLimit(`before-code-ip:${clientIp(request)}`, 30, 60 * 60 * 1000);
  } catch {
    return OK();
  }
  try {
    await clearPasswordBeforeProof(getSupabaseAdmin(), { email });
  } catch (error) {
    console.error("[verify-later] before-code:", error instanceof Error ? error.message : error);
  }
  return OK();
}
