import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";

function allowedAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    await enforceDurableRateLimit(`admin-bootstrap:${user.uid}`, 10, 60 * 60 * 1000);

    const email = String(user.email || "").toLowerCase();
    if (!email || !allowedAdminEmails().includes(email)) {
      return NextResponse.json({ error: "Not an administrator account." }, { status: 403 });
    }
    // The admin grant hangs entirely off the email matching ADMIN_EMAILS, so
    // that email must be PROVEN (verified), not merely claimed at sign-up.
    if (!user.email_confirmed_at) {
      return NextResponse.json({ error: "Verify the account email first." }, { status: 403 });
    }

    if (user.profile.isAdmin === true) {
      return NextResponse.json({ admin: true });
    }

    // Admin status lives in the dedicated is_admin column (migration 0023),
    // which only the service-role client here can write — `authenticated` has no
    // grant on it. requireAdmin() reads it back via the normalized profile shape.
    const admin = getSupabaseAdmin();
    const { data: granted, error: grantError } = await admin
      .from("profiles")
      .update({ is_admin: true })
      .eq("id", user.uid)
      .select("id");
    // Report a failed write instead of claiming admin access that was never granted.
    if (grantError) throw new Error(grantError.message);
    // No profile row means nothing was updated: an UPDATE matching zero rows is
    // not an error, so this used to answer admin: true with no grant behind it.
    if (!Array.isArray(granted) || granted.length === 0) {
      return NextResponse.json({ admin: false, error: "Finish creating the account profile first." }, { status: 409 });
    }

    return NextResponse.json({ admin: true, refreshToken: true });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, "Could not verify administrator access.", localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
