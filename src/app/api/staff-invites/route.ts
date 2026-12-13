import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Public lookup of a staff invitation, used by the acceptance screen to show
 * who invited you before you sign in.
 *
 * Reads Supabase `staff_invites` - the same table `/api/invite-staff` writes and
 * `/api/account/accept-staff-invite` reads. It previously read Firestore
 * `staffInvites`, so every invitation issued after the invite route moved to
 * Supabase came back "not found" and could never be opened.
 *
 * Deliberately unauthenticated (the recipient has no account yet), so it returns
 * only what the screen needs to render. Nothing here identifies the business
 * beyond its public trading name.
 */
export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  const inviteId = new URL(request.url).searchParams.get("id");
  if (!inviteId || !/^[A-Za-z0-9_-]{10,80}$/.test(inviteId)) {
    return NextResponse.json({ error: t("invite.invalid") }, { status: 400 });
  }

  const { data: row, error } = await getSupabaseAdmin()
    .from("staff_invites")
    .select("email, role, status, expires_at, extra, business_id")
    .eq("id", inviteId)
    .maybeSingle();

  if (error) {
    console.error("staff invite lookup error:", error.message);
    return NextResponse.json({ error: t("invite.loadFailed") }, { status: 503 });
  }
  if (!row) return NextResponse.json({ error: t("invite.notFound") }, { status: 404 });

  const expiresAt = Number(row.expires_at ?? 0);
  if (row.status !== "pending" || !expiresAt || expiresAt <= Date.now()) {
    return NextResponse.json({ error: t("invite.expired") }, { status: 410 });
  }

  // `name` and `businessName` have no dedicated columns; invite-staff stores them
  // in `extra`.
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  // The business's CURRENT name: the one copied into the invite goes stale
  // when the business is renamed after inviting (QA L5).
  let businessName = String(extra.businessName ?? "");
  if (row.business_id) {
    const { data: business } = await getSupabaseAdmin().from("businesses").select("business_name").eq("id", row.business_id).maybeSingle();
    if (business?.business_name) businessName = String(business.business_name);
  }

  return NextResponse.json({
    invite: {
      email: String(row.email ?? ""),
      businessName,
      name: String(extra.name ?? ""),
      role: String(row.role ?? extra.roleTitle ?? "Staff"),
    },
  });
}
