import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { profileToRow, rowToProfile } from "@/lib/profileMapping";
import { releaseLegacySeatBilling } from "@/lib/subscriptionsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Removes a team member and frees their seat.
 *
 * This replaces a client-side Firestore `deleteDoc(users/{id})`, which deleted
 * the person's entire account. Removal now only unlinks them from the business:
 * their login survives, and the seat goes back to the plan's staff allowance.
 * Seats cost nothing, so nothing is refunded and nothing is re-invoiced.
 */
export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`staff-remove:${user.uid}`, 40, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const staffId = typeof body.staffId === "string" ? body.staffId.trim() : "";
    const inviteId = typeof body.inviteId === "string" ? body.inviteId.trim() : "";
    if (!staffId && !inviteId) {
      return NextResponse.json({ error: t("staff.missingIds") }, { status: 400 });
    }

    const admin = getSupabaseAdmin();

    // Release the seat. Scoped to this business so an owner can never release
    // somebody else's seat by guessing an id.
    const releaseQuery = admin
      .from("business_seats")
      .update({ status: "released", released_at: new Date().toISOString() })
      .eq("business_id", user.uid)
      .neq("status", "released");

    const { error: seatError } = staffId
      ? await releaseQuery.eq("staff_profile_id", staffId)
      : await releaseQuery.eq("invite_id", inviteId);
    if (seatError) throw new Error(seatError.message);

    // Revoke an invitation that was never accepted.
    if (inviteId) {
      await admin.from("staff_invites").update({ status: "revoked" }).eq("id", inviteId).eq("business_id", user.uid);
    }

    // Unlink the staff profile from this business. Deliberately does NOT delete
    // the account - that is the person's own login.
    if (staffId) {
      const { data: staffRow } = await admin.from("profiles").select("*").eq("id", staffId).maybeSingle();
      const staffProfile = rowToProfile(staffRow as Record<string, unknown> | null);
      if (staffProfile.businessId === user.uid) {
        const baseExtra = (staffRow?.extra && typeof staffRow.extra === "object" ? staffRow.extra : {}) as Record<string, unknown>;
        const { businessId: _removed, ...remainingExtra } = baseExtra;
        void _removed;
        const { error: profileError } = await admin
          .from("profiles")
          .update(profileToRow({ role: "customer" }, remainingExtra))
          .eq("id", staffId);
        if (profileError) throw new Error(profileError.message);
      }
    }

    // Nothing to re-bill - but this is a good moment to make sure the abolished
    // £8/month seat item is really gone from Stripe rather than quietly
    // invoicing for a team member who has just been removed.
    try {
      await releaseLegacySeatBilling(user.uid);
    } catch (releaseError) {
      console.error("Legacy seat billing release failed after removal:", releaseError);
    }

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error("staff remove error:", error);
    const message = publicErrorMessage(error, t("staff.removeFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
