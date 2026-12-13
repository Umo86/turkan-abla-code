import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid } from "@/lib/commerceRows";
import { enforceDurableRateLimit, requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";

const STATES = new Set(["verified", "rejected", "suspended"]);

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);
    await enforceDurableRateLimit(`business-verification:${admin.uid}`, 100, 60 * 60 * 1000);
    const body = await request.json() as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" ? body.businessId : "";
    const trustState = typeof body.trustState === "string" ? body.trustState : "";
    if (!businessId || !STATES.has(trustState)) return NextResponse.json({ error: "Invalid review decision." }, { status: 400 });

    const supabase = getSupabaseAdmin();
    const { data: business } = isUuid(businessId)
      ? await supabase.from("businesses").select("id, extra").eq("id", businessId).maybeSingle()
      : { data: null };
    if (!business) return NextResponse.json({ error: "Business not found." }, { status: 404 });

    if (trustState === "verified") {
      // The completeness gates live on the owner's profile row (verification
      // flags, onboarding state) and businesses.extra (insurance attestation).
      // Email-only app: phone_verified is no longer attainable (no SMS is ever
      // sent), so it is deliberately not part of the publication gate.
      const { data: profile } = await supabase
        .from("profiles")
        .select("onboarding_completed, email_verified")
        .eq("id", businessId)
        .maybeSingle();
      const extra = (business.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
      if (!profile?.onboarding_completed || !profile.email_verified || extra.insuranceConfirmed !== true) {
        return NextResponse.json({ error: "Contact, onboarding, insurance, and evidence checks must be complete before publication." }, { status: 409 });
      }
    }

    const listingStatus = trustState === "verified" ? "published" : trustState === "suspended" ? "suspended" : "draft";
    // Merge the review stamps against a freshly-selected extra.
    const baseExtra = (business.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
    const { error } = await supabase.from("businesses").update({
      trust_state: trustState,
      listing_status: listingStatus,
      extra: {
        ...baseExtra,
        verificationReviewedAt: Date.now(),
        verificationReviewedBy: admin.uid,
        verificationNotes: typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : "",
      },
    }).eq("id", businessId);
    if (error) throw new Error(error.message);

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "businessVerification.set",
      targetPath: `businesses/${businessId}`,
      diff: { trustState },
    });
    return NextResponse.json({ success: true, trustState, listingStatus });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update verification.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
