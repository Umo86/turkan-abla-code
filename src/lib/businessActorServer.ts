import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid } from "@/lib/commerceRows";
import type { AuthenticatedServerUser } from "@/lib/serverAuth";

/**
 * Who is acting for a business at the till: the OWNER (uid = business id) or
 * a STAFF member with an ACTIVE seat at that business. A staff profile still
 * pointing at a business after the seat was released gets nothing.
 */
export async function resolveBusinessActor(
  user: AuthenticatedServerUser
): Promise<{ businessId: string; actorId: string; role: "owner" | "staff" } | null> {
  if (user.role === "business") return { businessId: user.uid, actorId: user.uid, role: "owner" };
  if (user.role !== "staff") return null;
  const businessId = String(user.profile.businessId || user.profile.business_id || "");
  if (!isUuid(businessId)) return null;
  const { data } = await getSupabaseAdmin()
    .from("business_seats")
    .select("id")
    .eq("business_id", businessId)
    .eq("staff_profile_id", user.uid)
    .eq("status", "active")
    .limit(1);
  if (!data || data.length === 0) return null;
  return { businessId, actorId: user.uid, role: "staff" };
}
