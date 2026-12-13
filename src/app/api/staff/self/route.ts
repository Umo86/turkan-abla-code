import { NextResponse } from "next/server";
import { isAllowedAvatar, isNoAvatar, normaliseAvatar } from "@/lib/avatars";
import { blankRequiredFields } from "@/lib/businessFields";
import { hoursProblems } from "@/lib/hoursValidation";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { profileToRow } from "@/lib/profileMapping";
import { sanitizeText } from "@/lib/validation";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * A staff member updating their OWN display profile.
 *
 * The staff dashboard used to do a client-side `supabase.from("profiles")
 * .update(...)` - a silent no-op ever since the security lockdown removed the
 * client write policies (the request 200s and changes nothing). This is the
 * server-side path, with the same field whitelist the owner's /api/staff PATCH
 * uses, minus hideFromProfile (that call is the owner's).
 *
 * Bookable services are NOT written here: those live in public.services via
 * /api/services, which staff may now manage for rows that are theirs alone.
 * The `services` list accepted below is only the display copy on the profile.
 */
/**
 * GET: the opening hours of the business this team member works for, so
 * their own calendar draws the salon's real week (r54 E20) instead of a
 * made-up one. Opening hours only - nothing private about the business.
 */
export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    const user = await requireServerRole(request, ["staff"]);
    const extra = (user.profile.extra && typeof user.profile.extra === "object" ? user.profile.extra : {}) as Record<string, unknown>;
    const businessId = String(extra.businessId || "");
    if (!businessId) return NextResponse.json({ businessHours: null });
    const { data, error } = await getSupabaseAdmin().from("businesses").select("hours, matching_profile").eq("id", businessId).maybeSingle();
    if (error) throw new Error(error.message);
    return NextResponse.json({ country: (data?.matching_profile as Record<string, unknown> | null)?.country, businessHours: Array.isArray(data?.hours) ? data.hours : null });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("staff.hoursLoadFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["staff"]);
    await enforceDurableRateLimit(`staff-self:${user.uid}`, 60, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const admin = getSupabaseAdmin();

    const { data: existing, error: readError } = await admin
      .from("profiles")
      .select("extra")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    // The same rule as PATCH /api/staff (final check r28: a team member
    // editing her own profile could still save an empty name).
    const missing = blankRequiredFields(body, ["name"]);
    if (Object.keys(missing).length > 0) return NextResponse.json({ error: t("common.requiredFields"), code: "invalid_fields", fields: missing }, { status: 400 });

    const patch: Record<string, unknown> = {};
    if (typeof body.name === "string") patch.displayName = sanitizeText(body.name, 80);
    if (typeof body.role === "string") patch.roleTitle = sanitizeText(body.role, 80);
    if (typeof body.bio === "string") patch.bio = sanitizeText(body.bio, 1000);
    // r39: an illustrated preset (/avatars/<slot>.svg), nothing, or a photo
    // the browser resized (src/lib/avatars.ts). "" = no picture.
    if (typeof body.avatar === "string" && isAllowedAvatar(body.avatar)) {
      patch.avatar = isNoAvatar(body.avatar) ? "" : normaliseAvatar(body.avatar);
    }
    if (Array.isArray(body.hours)) {
      // Closing after opening on every working day (QA H2).
      if (hoursProblems(body.hours, "isWorking").length > 0) {
        return NextResponse.json({ error: t("hours.invalid"), code: "hours_invalid" }, { status: 400 });
      }
      patch.hours = body.hours.slice(0, 7);
    }
    if (body.hoursMode === "business" || body.hoursMode === "custom") patch.hoursMode = body.hoursMode;
    if (Array.isArray(body.services)) {
      patch.services = body.services.slice(0, 50).map((item) => {
        const service = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
        return {
          id: sanitizeText(String(service.id ?? ""), 80),
          name: sanitizeText(String(service.name ?? ""), 100),
          price: Math.max(0, Number(service.price) || 0),
          duration: Math.min(720, Math.max(5, Number(service.duration) || 60)),
        };
      });
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: t("common.nothingToUpdate") }, { status: 400 });
    }

    const baseExtra = (existing?.extra && typeof existing.extra === "object" ? existing.extra : {}) as Record<string, unknown>;
    const { error: writeError } = await admin
      .from("profiles")
      .update(profileToRow(patch, baseExtra))
      .eq("id", user.uid);
    if (writeError) throw new Error(writeError.message);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error("staff self update error:", error);
    const message = publicErrorMessage(error, t("account.profileSaveFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
