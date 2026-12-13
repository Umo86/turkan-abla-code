import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { CrmError, crmErrorResponse, crmT, isUuid, requireCrmOwner } from "@/lib/crm/crmApi";

export const dynamic = "force-dynamic";

/** Dismisses one of the caller's CRM notices. */
export async function POST(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isUuid(body.id)) throw new CrmError("err.badRequest", 400);
    await getSupabaseAdmin().sql(
      `update public.crm_notices set dismissed_at = now() where id = $1::uuid and business_id = $2::uuid`,
      [body.id, user.uid]
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return crmErrorResponse(error, t);
  }
}
