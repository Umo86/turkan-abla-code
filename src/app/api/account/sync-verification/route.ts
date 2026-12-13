import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { profileToRow } from "@/lib/profileMapping";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    // Already mirrored: answer without a write and without spending the
    // limiter, so ordinary dashboard loads never hit a 429.
    if (user.email_confirmed_at && user.profile.email_verified === true && user.profile.email_verified_at && !user.phone_confirmed_at) {
      return NextResponse.json({ emailVerified: true, phoneVerified: false });
    }
    await enforceDurableRateLimit(`sync-verification:${user.uid}`, 30, 60 * 60 * 1000);

    // Supabase Auth is the source of truth. Read the CONFIRMED timestamps off
    // the verified access token and mirror them onto the profile row.
    //
    // This previously derived its answer from the profile flags it was about to
    // write (circular), and counted a stored phone number as proof of
    // verification - so an unverified number marked itself verified.
    const emailVerified = Boolean(user.email_confirmed_at);
    const phoneVerified = Boolean(user.phone_confirmed_at);
    const phoneNumber = user.phone || (user.profile.phone_number as string) || "";

    const patch: Record<string, unknown> = { emailVerified, phoneVerified };
    if (emailVerified && !user.profile.email_verified_at) {
      patch.emailVerifiedAt = user.email_confirmed_at ? new Date(user.email_confirmed_at).getTime() : Date.now();
    }
    if (phoneVerified) {
      if (phoneNumber) patch.phoneNumber = phoneNumber;
      if (!user.profile.phone_verified_at) {
        patch.phoneVerifiedAt = user.phone_confirmed_at ? new Date(user.phone_confirmed_at).getTime() : Date.now();
      }
    }

    const admin = getSupabaseAdmin();
    const { error } = await admin.from("profiles").update(profileToRow(patch)).eq("id", user.uid);
    if (error) throw new Error(error.message);

    return NextResponse.json({ emailVerified, phoneVerified });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("account.syncVerificationFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
