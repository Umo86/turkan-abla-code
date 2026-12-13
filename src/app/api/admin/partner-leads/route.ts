import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin } from "@/lib/adminApi";

/**
 * Read-only list of founding-partner leads captured by the public /partners
 * page (POST /api/partner-leads -> public.partner_leads, migration 0032).
 * The table is server-only (RLS on, no policies), so this is the only way the
 * admin panel can see it. No writes here: status/notes are managed in SQL.
 */
export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const { data, error } = await getSupabaseAdmin()
      .from("partner_leads")
      .select("id, created_at, business_name, contact_name, email, phone, category, ref, source, locale, marketing_consent, status, notes")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);

    return NextResponse.json({
      leads: (data ?? []).map((row) => ({
        id: String(row.id),
        createdAt: row.created_at ?? null,
        businessName: String(row.business_name ?? ""),
        contactName: String(row.contact_name ?? ""),
        email: String(row.email ?? ""),
        phone: String(row.phone ?? ""),
        category: row.category ?? null,
        ref: row.ref ?? null,
        source: row.source ?? null,
        locale: row.locale ?? null,
        marketingConsent: row.marketing_consent === true,
        status: String(row.status ?? "new"),
        notes: row.notes ?? null,
      })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load partner leads.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
