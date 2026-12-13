import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { rowMillis } from "@/lib/commerceRows";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin } from "@/lib/adminApi";

// Reads public.admin_audit_log - the table writeAdminAudit (src/lib/adminApi.ts)
// has been writing to since the adminApi port. This GET was still reading the
// Firestore adminAuditLog collection, so the /gs Audit tab showed nothing.

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const url = new URL(request.url);
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 100));

    const { data, error } = await getSupabaseAdmin()
      .from("admin_audit_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);

    const entries = (data ?? []).map((row) => ({
      id: String(row.id ?? ""),
      adminUid: String(row.actor_id ?? ""),
      adminEmail: (row.actor_email as string | null) ?? "",
      action: String(row.action ?? ""),
      targetPath: String(row.target ?? ""),
      diff: (row.detail ?? {}) as Record<string, unknown>,
      at: rowMillis(row.created_at),
    }));

    return NextResponse.json({ entries });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load audit log.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
