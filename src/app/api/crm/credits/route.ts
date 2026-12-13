import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { crmErrorResponse, crmT, requireCrmOwner } from "@/lib/crm/crmApi";

export const dynamic = "force-dynamic";

/** Purchase history for both credit types (newest first). Owner only. */
export async function GET(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    const rows = await getSupabaseAdmin().sql(
      `select * from (
         select 'email' as channel, delta as credits, reason, created_at from public.email_credit_ledger
          where business_id = $1::uuid and reason in ('purchase', 'grant')
         union all
         select 'sms' as channel, delta as credits, reason, created_at from public.sms_credit_ledger
          where business_id = $1::uuid and reason in ('purchase', 'grant')
       ) p order by created_at desc limit 50`,
      [user.uid]
    );
    return NextResponse.json({ purchases: rows });
  } catch (error) {
    return crmErrorResponse(error, t, "err.loadFailed");
  }
}
