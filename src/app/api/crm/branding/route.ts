import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { CrmError, crmErrorResponse, crmT, requireCrmOwner } from "@/lib/crm/crmApi";
import { isHexColor, sanitizeBranding } from "@/lib/crm/content";

export const dynamic = "force-dynamic";

/**
 * The business's email branding. There are NO custom sending domains: every
 * CRM email goes from "<Business> via Turkan Abla" at the platform's
 * marketing address; reply-to is the business's own address set here.
 */
export async function PUT(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    await enforceDurableRateLimit(`crm-branding:${user.uid}`, 120, 60 * 60 * 1000);
    const raw = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if ((raw.primaryColor && !isHexColor(raw.primaryColor)) || (raw.accentColor && !isHexColor(raw.accentColor))) {
      throw new CrmError("err.badColor", 400);
    }
    const replyTo = String(raw.replyTo ?? "").trim();
    const branding = sanitizeBranding(raw);
    if (replyTo && !branding.replyTo) throw new CrmError("err.badReplyTo", 400);
    await getSupabaseAdmin().sql(
      `insert into public.crm_settings (business_id, branding, updated_at) values ($1::uuid, $2::jsonb, now())
       on conflict (business_id) do update set branding = excluded.branding, updated_at = now()`,
      [user.uid, JSON.stringify(branding)]
    );
    return NextResponse.json({ ok: true, branding });
  } catch (error) {
    return crmErrorResponse(error, t, "err.saveFailed");
  }
}
