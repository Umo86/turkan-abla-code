import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { verifySvix } from "@/lib/crm/webhookVerify";
import { addSuppression, optOutClient } from "@/lib/crm/crmServer";

export const dynamic = "force-dynamic";

/**
 * Resend delivery events for CRM marketing email (configure the endpoint in
 * Resend with RESEND_WEBHOOK_SECRET). Only messages we can find in
 * crm_messages (by Resend's email id) are touched - transactional mail that
 * shares the account is ignored.
 *
 *   email.delivered   -> delivered
 *   email.opened      -> opened_at   (only if open tracking is on in Resend)
 *   email.clicked     -> clicked_at  (only if click tracking is on)
 *   email.bounced     -> bounced + refund; a PERMANENT bounce suppresses the
 *                        address platform-wide (deliverability)
 *   email.complained  -> complained + the client is opted out of this
 *                        business's email, exactly like an unsubscribe
 */
export async function POST(request: Request) {
  const raw = await request.text();
  const ok = verifySvix(
    process.env.RESEND_WEBHOOK_SECRET,
    { id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature") },
    raw
  );
  if (!ok) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

  let event: { type?: string; data?: Record<string, unknown> };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const emailId = String(event.data?.email_id || "");
  if (!emailId) return NextResponse.json({ ok: true });
  const admin = getSupabaseAdmin();
  const rows = await admin.sql(`select id, business_id, client_id, address from public.crm_messages where provider_message_id = $1 and channel = 'email' limit 1`, [emailId]);
  const message = rows[0];
  if (!message) return NextResponse.json({ ok: true, ignored: true });
  const id = String(message.id);

  switch (event.type) {
    case "email.delivered":
      await admin.sql(`update public.crm_messages set status = 'delivered', delivered_at = now() where id = $1::uuid and status = 'sent'`, [id]);
      break;
    case "email.opened":
      await admin.sql(`update public.crm_messages set opened_at = coalesce(opened_at, now()) where id = $1::uuid`, [id]);
      break;
    case "email.clicked":
      await admin.sql(`update public.crm_messages set clicked_at = coalesce(clicked_at, now()), opened_at = coalesce(opened_at, now()) where id = $1::uuid`, [id]);
      break;
    case "email.bounced": {
      await admin.sql(`update public.crm_messages set status = 'bounced', error = 'bounced' where id = $1::uuid and status in ('sent','delivered')`, [id]);
      await admin.rpc("crm_refund_messages", { p_campaign: null, p_message: id });
      const bounce = (event.data?.bounce ?? {}) as Record<string, unknown>;
      const permanent = /permanent|hard/i.test(String(bounce.type || bounce.subType || ""));
      if (permanent) await addSuppression(null, "email", String(message.address), "hard_bounce", admin);
      break;
    }
    case "email.complained":
      await admin.sql(`update public.crm_messages set status = 'complained' where id = $1::uuid`, [id]);
      if (message.client_id) await optOutClient(String(message.client_id), "email", "complaint", admin);
      else await addSuppression(String(message.business_id), "email", String(message.address), "complaint", admin);
      break;
    default:
      break;
  }
  return NextResponse.json({ ok: true });
}
