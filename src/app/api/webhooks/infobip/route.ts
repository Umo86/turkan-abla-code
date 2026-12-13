import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { safeEqual } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

/**
 * Infobip SMS delivery reports for CRM marketing texts. Infobip does not sign
 * reports, so the notifyUrl we hand it carries ?token=INFOBIP_WEBHOOK_SECRET
 * (set in crmServer.deliverMessages) and anything without it is refused.
 *
 * DELIVERED -> delivered. UNDELIVERABLE / REJECTED / EXPIRED -> failed and the
 * credits for that text are refunded (once - crm_refund_messages).
 */
export async function POST(request: Request) {
  const secret = process.env.INFOBIP_WEBHOOK_SECRET;
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!secret || !safeEqual(token, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const payload = (await request.json().catch(() => null)) as { results?: { messageId?: string; status?: { groupName?: string; name?: string } }[] } | null;
  const admin = getSupabaseAdmin();
  for (const result of payload?.results ?? []) {
    const messageId = String(result.messageId || "");
    if (!messageId) continue;
    const group = String(result.status?.groupName || "").toUpperCase();
    if (group === "DELIVERED") {
      await admin.sql(`update public.crm_messages set status = 'delivered', delivered_at = now() where provider_message_id = $1 and channel = 'sms' and status = 'sent'`, [messageId]);
    } else if (group === "UNDELIVERABLE" || group === "REJECTED" || group === "EXPIRED") {
      const rows = await admin.sql(
        `update public.crm_messages set status = 'failed', error = $2 where provider_message_id = $1 and channel = 'sms' and status in ('sent','delivered') returning id`,
        [messageId, `infobip:${String(result.status?.name || group).slice(0, 80)}`]
      );
      for (const row of rows) await admin.rpc("crm_refund_messages", { p_campaign: null, p_message: String(row.id) });
    }
  }
  return NextResponse.json({ ok: true });
}
