import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";

export const dynamic = "force-dynamic";

/**
 * Admin view of CRM money and volume, per business: email + SMS credit
 * balances, pack purchases, messages sent in the last 30 days, and the
 * sending-paused switch.
 *
 * GET  - rows for every business with any CRM activity or credits
 * POST - { businessId, paused: boolean, reason? } pauses / resumes ALL CRM
 *        sending for that business (campaigns and automations; crm_fund also
 *        refuses while paused, so nothing can be reserved either).
 */
export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);
    const rows = await getSupabaseAdmin().sql(
      `with ids as (
         select business_id from public.email_credit_balances
         union select business_id from public.sms_credit_balances
         union select business_id from public.crm_campaigns
         union select business_id from public.crm_settings
         union select business_id from public.crm_messages
       )
       select * from (
       select b.id as business_id,
              coalesce(b.business_name, b.company_name, '') as name,
              b.matching_profile->>'country' as country,
              coalesce(e.balance, 0) as email_credits,
              coalesce(s.balance, 0) as sms_credits,
              coalesce(st.sending_paused, false) as paused,
              st.paused_reason,
              (select coalesce(sum(delta), 0) from public.email_credit_ledger l where l.business_id = b.id and l.reason = 'purchase')::int as email_purchased,
              (select coalesce(sum(delta), 0) from public.sms_credit_ledger l where l.business_id = b.id and l.reason = 'purchase')::int as sms_purchased,
              (select count(*) from public.email_credit_ledger l where l.business_id = b.id and l.reason = 'purchase')::int
                + (select count(*) from public.sms_credit_ledger l where l.business_id = b.id and l.reason = 'purchase')::int as purchases,
              (select count(*) from public.crm_messages m where m.business_id = b.id and m.channel = 'email' and m.status in ('sent','delivered') and m.created_at > now() - interval '30 days')::int as emails_30d,
              (select count(*) from public.crm_messages m where m.business_id = b.id and m.channel = 'sms' and m.status in ('sent','delivered') and m.created_at > now() - interval '30 days')::int as sms_30d,
              (select count(*) from public.crm_campaigns c where c.business_id = b.id and c.created_at > now() - interval '30 days')::int as campaigns_30d,
              (select count(*) from public.crm_messages m where m.business_id = b.id and m.status in ('bounced','complained') and m.created_at > now() - interval '30 days')::int as complaints_30d
         from ids
         join public.businesses b on b.id = ids.business_id
         left join public.email_credit_balances e on e.business_id = b.id
         left join public.sms_credit_balances s on s.business_id = b.id
         left join public.crm_settings st on st.business_id = b.id
       ) usage
        order by emails_30d + sms_30d desc, name
        limit 500`,
      []
    );
    return NextResponse.json({ rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load CRM usage.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const adminUser = await requireAdmin(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" && /^[0-9a-f-]{36}$/i.test(body.businessId) ? body.businessId : "";
    if (!businessId || typeof body.paused !== "boolean") return NextResponse.json({ error: "Missing businessId or paused." }, { status: 400 });
    const reason = String(body.reason ?? "").trim().slice(0, 300) || null;
    await getSupabaseAdmin().sql(
      `insert into public.crm_settings (business_id, sending_paused, paused_reason, paused_at, paused_by, updated_at)
       values ($1::uuid, $2, $3, case when $2 then now() end, $4, now())
       on conflict (business_id) do update set sending_paused = excluded.sending_paused, paused_reason = excluded.paused_reason,
         paused_at = excluded.paused_at, paused_by = excluded.paused_by, updated_at = now()`,
      [businessId, body.paused, body.paused ? reason : null, adminUser.email || adminUser.uid]
    );
    await writeAdminAudit({
      adminUid: adminUser.uid,
      adminEmail: adminUser.email,
      action: body.paused ? "crm.pause" : "crm.resume",
      targetPath: `crm_settings/${businessId}`,
      diff: { reason },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update the business.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
