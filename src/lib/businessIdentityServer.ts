import "server-only";

import type { getSupabaseAdmin } from "@/lib/supabaseAdmin";

type Admin = ReturnType<typeof getSupabaseAdmin>;

/**
 * True when another BUSINESS account already holds this phone number.
 *
 * `phone` must already be canonical E.164 (canonicalPhone) - that is the form
 * profiles.phone_number is stored in, so one equality lookup is the whole
 * check. Customer and staff accounts are deliberately not considered: the rule
 * is one business-owner account per number.
 *
 * Callers must only ever answer "already linked to another account" - never
 * who, or anything about that account.
 */
export async function isBusinessPhoneTaken(admin: Admin, phone: string, exceptUserId?: string | null): Promise<boolean> {
  if (!phone) return false;
  let query = admin.from("profiles").select("id").eq("role", "business").eq("phone_number", phone);
  if (exceptUserId) query = query.neq("id", exceptUserId);
  const { data, error } = await query.limit(1);
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}
