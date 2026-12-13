import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid } from "@/lib/commerceRows";
import { enforceDurableRateLimit, requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { readLicence } from "@/lib/regulatedCategories";
import { decideCountry, storedBusinessCountry } from "@/lib/countryLock";
import { checkSubmittedBusinessCountry, currencyForCountry, timezoneForCountry } from "@/lib/markets";
import { cardAvailableInCountry } from "@/lib/paymentMethods";

/**
 * Admin-only business review actions (sign-up v2):
 *
 *   { action: "licence", reviewed: true|false }
 *       Marks the owner's licence details for higher-risk treatments as
 *       reviewed (removes the public "not yet checked" note) or not. Refused
 *       when there are no details to review. Never a "Verified" badge.
 *
 *   { action: "country", country: "GB"|"TR"|<EU code>, force?: true }
 *       The ONLY way to change a business's country once it is on record (it
 *       decides the currency and whether card payments exist - see
 *       src/lib/countryLock.ts). The plans are the same everywhere, so no
 *       billing conflicts; a move to a country without Stripe accounts
 *       (Turkey) sets payment_methods to cash. `force` is still recorded in
 *       the audit log. The listing status is not touched; currency and time
 *       zone follow the new country.
 *
 * Every change is written to the admin audit log.
 */
export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);
    await enforceDurableRateLimit(`business-review:${admin.uid}`, 100, 60 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" ? body.businessId : "";
    const supabase = getSupabaseAdmin();
    const { data: business } = isUuid(businessId)
      ? await supabase.from("businesses").select("id, extra, matching_profile").eq("id", businessId).maybeSingle()
      : { data: null };
    if (!business) return NextResponse.json({ error: "Business not found." }, { status: 404 });
    const extra = (business.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
    const matching = (business.matching_profile && typeof business.matching_profile === "object" ? business.matching_profile : {}) as Record<string, unknown>;

    if (body.action === "licence") {
      const licence = readLicence(extra.licence);
      if (!licence.authorityName || !licence.licenceNumber) {
        return NextResponse.json({ error: "There are no licence details to review yet." }, { status: 409 });
      }
      const reviewed = body.reviewed === true;
      const next = { ...licence, reviewedAt: reviewed ? Date.now() : null, reviewedBy: reviewed ? admin.uid : null };
      const { error } = await supabase.from("businesses").update({ extra: { ...extra, licence: next } }).eq("id", businessId);
      if (error) throw new Error(error.message);
      await writeAdminAudit({ adminUid: admin.uid, adminEmail: admin.email, action: reviewed ? "businessLicence.reviewed" : "businessLicence.unreviewed", targetPath: `businesses/${businessId}`, diff: { reviewed } });
      return NextResponse.json({ success: true, reviewedAt: next.reviewedAt });
    }

    if (body.action === "country") {
      const wanted = typeof body.country === "string" ? body.country.trim().toUpperCase() : "";
      const current = storedBusinessCountry(business);
      // Any real country code (src/lib/worldCountries.ts).
      if (checkSubmittedBusinessCountry(wanted, current) !== "ok") return NextResponse.json({ error: "That country is not supported." }, { status: 400 });
      const decision = decideCountry(current, wanted, true);
      if (decision.country === current) return NextResponse.json({ success: true, country: current, unchanged: true });
      const { error } = await supabase.from("businesses").update({
        matching_profile: { ...matching, country: decision.country, currency: currencyForCountry(decision.country), timezone: timezoneForCountry(decision.country) },
        // The plans are the same in every country, so nothing about billing
        // conflicts. Card payments do not exist everywhere (Turkey): a
        // business moved there falls back to pay-at-the-salon.
        ...(cardAvailableInCountry(decision.country) ? {} : { payment_methods: "cash" }),
      }).eq("id", businessId);
      if (error) throw new Error(error.message);
      await supabase.from("profiles").select("extra").eq("id", businessId).maybeSingle().then(async ({ data: profile }) => {
        const profileExtra = (profile?.extra && typeof profile.extra === "object" ? profile.extra : {}) as Record<string, unknown>;
        await supabase.from("profiles").update({ extra: { ...profileExtra, country: decision.country } }).eq("id", businessId);
      });
      await writeAdminAudit({ adminUid: admin.uid, adminEmail: admin.email, action: "businessCountry.set", targetPath: `businesses/${businessId}`, diff: { from: current, to: decision.country, forced: body.force === true } });
      return NextResponse.json({ success: true, country: decision.country });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update the business.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
