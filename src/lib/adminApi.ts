import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireServerUser } from "@/lib/serverAuth";

export interface AdminIdentity {
  uid: string;
  email: string;
  admin: true;
}

/**
 * Verifies the caller is a signed-in user with admin status, then applies a
 * durable per-admin rate limit. Generalized for super-admin panel routes.
 */
export async function requireAdmin(request: Request): Promise<AdminIdentity> {
  const user = await requireServerUser(request);
  // Admin is sourced ONLY from the dedicated, client-unwritable is_admin column
  // (migration 0023). The old `role === "admin"` / `profile.admin` fallbacks
  // trusted the self-writable `extra` blob and were a privilege-escalation vector.
  const isAdmin = user.profile.isAdmin === true;
  if (!isAdmin) {
    throw new Error("You are not authorized to perform this action.");
  }
  await enforceDurableRateLimit(`admin:${user.uid}`, 300, 60 * 60 * 1000);
  return { uid: user.uid, email: user.email, admin: true };
}

/**
 * Records an entry in the super-admin audit log. Audit failures must never
 * fail the mutation they're describing, so all errors are swallowed here
 * (and logged) rather than propagated to the caller.
 */
export async function writeAdminAudit(entry: {
  adminUid: string;
  adminEmail?: string;
  action: string;
  targetPath: string;
  diff?: Record<string, unknown>;
}): Promise<void> {
  try {
    await getSupabaseAdmin()
      .from("admin_audit_log")
      .insert({
        actor_id: entry.adminUid,
        actor_email: entry.adminEmail ?? null,
        action: entry.action,
        target: entry.targetPath,
        detail: entry.diff ?? {},
      });
  } catch (error) {
    console.error("Failed to write admin audit log entry:", error);
  }
}
