import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { profileToRow } from "@/lib/profileMapping";
import { applyMarketingConsentUpdate, readMarketingConsent } from "@/lib/marketingConsent";
import { syncMarketingConsentToBrevo } from "@/lib/brevo";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { publicErrorMessage } from "@/lib/publicError";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * The settings toggle for marketing consent - all three roles.
 *
 * Server-side for two reasons. First, public.profiles has no client write
 * policy under RLS (select-only since the security lockdown), so a browser
 * write would silently save nothing. Second, and more important here: a
 * consent RECORD is evidence. Its timestamps and wording version must be
 * stamped by the server - a record whose clock the browser controls proves
 * nothing to anyone.
 *
 * Withdrawal must be as easy as consent (UK GDPR), which is why this is one
 * POST with two booleans and no confirmation step: one click, effective
 * immediately, `withdrawnAt` stamped when the last channel goes off.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    await enforceDurableRateLimit(`marketing-consent:${user.uid}`, 30, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const next = { email: body.email === true, sms: body.sms === true };

    // Merge-safe: re-select the RAW extra column (user.profile has it spread
    // and the key itself dropped - see profileMapping).
    const admin = getSupabaseAdmin();
    const { data: current } = await admin.from("profiles").select("extra").eq("id", user.uid).maybeSingle();
    const baseExtra = (current?.extra && typeof current.extra === "object" ? current.extra : {}) as Record<string, unknown>;

    const marketing = applyMarketingConsentUpdate(
      readMarketingConsent(baseExtra),
      next,
      "settings",
      new Date().toISOString()
    );

    const { error } = await admin
      .from("profiles")
      .update(profileToRow({ marketing, marketingOptIn: marketing.email === true }, baseExtra))
      .eq("id", user.uid);
    if (error) throw new Error(error.message);

    // Mirror to Brevo AFTER the database write stands. AWAITED, deliberately:
    // Vercel freezes the function the moment the response is sent, so a
    // fire-and-forget promise here simply never runs (learned the hard way -
    // contacts silently never arrived). The sync itself never throws, so
    // awaiting cannot fail the toggle; it only costs one API round-trip.
    if (user.role === "customer" || user.role === "business") {
      await syncMarketingConsentToBrevo({
        email: String(user.email || ""),
        displayName: String(user.profile?.displayName || ""),
        phone: String(user.profile?.phoneNumber || ""),
        role: user.role,
        consent: marketing,
      });
    }

    return NextResponse.json({ success: true, marketing });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("marketing.updateFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}
