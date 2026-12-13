import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { readGooglePlaceLink } from "@/lib/googlePlaces";
import { isGooglePlacesServerConfigured, resolveGooglePlaceRecord } from "@/lib/googlePlacesServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Refreshes the caller's own Google rating snapshot.
 *
 * Takes NO client input at all - the place_id comes from the caller's stored
 * businesses.extra.googlePlace, so this endpoint can never ATTACH a listing,
 * only refresh one that an authenticated save already linked. The dashboard
 * profile editor calls it on mount, which keeps ratings fresh (and the
 * Google-ToS 30-day display window satisfied) through normal owner activity -
 * no cron needed.
 *
 * The 24h throttle lives in resolveGooglePlaceRecord, so even a rate-limit's
 * worth of calls costs at most one billed Google request per day.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`google-rating:${user.uid}`, 10, 60 * 60 * 1000);

    const admin = getSupabaseAdmin();
    const { data: existing, error: readError } = await admin
      .from("businesses").select("extra").eq("id", user.uid).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!existing) return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });
    const baseExtra = (existing.extra && typeof existing.extra === "object" ? existing.extra : {}) as Record<string, unknown>;

    const configured = isGooglePlacesServerConfigured();
    const link = readGooglePlaceLink(baseExtra);
    if (!link) {
      return NextResponse.json({ ok: true, configured, refreshed: false, googlePlace: null });
    }

    const record = await resolveGooglePlaceRecord(baseExtra.googlePlace, link.placeId);
    let refreshed = false;
    // resolveGooglePlaceRecord returns the EXISTING object when it kept it -
    // identity change means there is something new to persist.
    if (record !== baseExtra.googlePlace) {
      const { error } = await admin
        .from("businesses").update({ extra: { ...baseExtra, googlePlace: record } }).eq("id", user.uid);
      if (error) throw new Error(error.message);
      refreshed = true;
    }
    return NextResponse.json({ ok: true, configured, refreshed, googlePlace: record });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("account.businessProfileSaveFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
