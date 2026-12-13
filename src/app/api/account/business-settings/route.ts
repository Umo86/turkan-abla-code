import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Small, tightly-scoped writer for `businesses.settings`.
 *
 * Deliberately NOT a client-side `supabase.from("businesses").update(...)`:
 * the "businesses owner write" RLS policy from 0001 is `for all`, so a browser
 * write could just as easily set `listing_status = 'published'` and skip the
 * go-live checks. Going through a service-role route with an
 * explicit key whitelist means the client can only change what it is allowed to.
 *
 * The whitelist is the security boundary - keep it minimal.
 */
// ownerTakesAppointments: "I take appointments myself" on the Team tab (QA H1).
const WRITABLE_KEYS = new Set(["soloOperator", "ownerTakesAppointments"]);

// Get Started checklist steps a business may dismiss with "Not now".
const DISMISSIBLE_SETUP_STEPS = new Set(["discounts", "giftcards"]);

export async function PATCH(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const body = (await request.json()) as Record<string, unknown>;

    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(body)) {
      if (WRITABLE_KEYS.has(key)) patch[key] = value === true;
      if (key === "dismissedSetupSteps" && Array.isArray(value)) {
        patch[key] = [...new Set(value.map(String).filter((id) => DISMISSIBLE_SETUP_STEPS.has(id)))];
      }
    }
    // Keep the two team flags coherent (see ownerTakesAppointments in
    // src/lib/bookableTeam.ts): a solo operator always takes appointments, and
    // an owner who stops taking them is not a solo operator.
    if (patch.soloOperator === true) patch.ownerTakesAppointments = true;
    if (patch.ownerTakesAppointments === false) patch.soloOperator = false;
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: t("common.nothingToUpdate") }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const { data: existing, error: readError } = await admin
      .from("businesses")
      .select("settings")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!existing) return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });

    const settings = (existing.settings && typeof existing.settings === "object" ? existing.settings : {}) as Record<string, unknown>;
    const { error } = await admin
      .from("businesses")
      .update({ settings: { ...settings, ...patch } })
      .eq("id", user.uid);
    if (error) throw new Error(error.message);

    return NextResponse.json({ settings: { ...settings, ...patch } });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("account.settingsSaveFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}
