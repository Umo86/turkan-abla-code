import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { isLocale } from "@/lib/i18n/config";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { settingsWithLocale } from "@/lib/businessLocale";

/**
 * Remembers a signed-in person's language on their profile.
 *
 * The cookie alone is enough for the website - it is read on every request. But
 * emails are sent from cron jobs and webhooks, where there is no request and no
 * cookie, so the choice has to be durable somewhere the sender can read it.
 * `profiles.extra` is an existing jsonb bucket, so this needs no migration.
 *
 * Fire-and-forget from the switcher: a failure here must never block the
 * language actually changing, so the client ignores the response.
 */
export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    const body = (await request.json()) as { locale?: unknown };
    if (!isLocale(body.locale)) {
      return NextResponse.json({ error: t("account.unsupportedLanguage") }, { status: 400 });
    }

    const user = await requireServerUser(request);
    const admin = getSupabaseAdmin();

    const { data: current } = await admin
      .from("profiles")
      .select("extra, role")
      .eq("id", user.uid)
      .maybeSingle();
    const extra = (current?.extra && typeof current.extra === "object" ? current.extra : {}) as Record<string, unknown>;

    const { error } = await admin
      .from("profiles")
      .update({ extra: { ...extra, locale: body.locale } })
      .eq("id", user.uid);
    if (error) throw new Error(error.message);

    // r58 round 7 (J3): the OWNER's choice is also the language of the
    // business's emails (businesses.settings.locale, read by
    // src/lib/bookingEmails.ts). businesses.id is the owner's uid, so a staff
    // member or a customer never writes it. Best effort: the emails fall back
    // to the profile choice above.
    if ((current?.role || user.role) === "business") {
      try {
        const { data: business } = await admin.from("businesses").select("settings").eq("id", user.uid).maybeSingle();
        const settings = business ? settingsWithLocale(business.settings, body.locale) : null;
        if (settings) {
          const { error: businessError } = await admin.from("businesses").update({ settings }).eq("id", user.uid);
          if (businessError) console.warn("[locale] business language not saved:", businessError.message);
        }
      } catch (businessError) {
        console.warn("[locale] business language not saved:", businessError instanceof Error ? businessError.name : typeof businessError);
      }
    }

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("account.localeSaveFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
