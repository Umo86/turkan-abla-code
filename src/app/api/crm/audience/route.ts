import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { CrmError, crmErrorResponse, crmT, requireCrmOwner } from "@/lib/crm/crmApi";
import { buildAudience, loadBalances, loadCrmBusiness, smsTextFor } from "@/lib/crm/crmServer";
import { CRM_LIMITS, isCrmChannel, planFunding, sanitizeSegment } from "@/lib/crm/core";
import { isQuietHour, localHour, smsSegments } from "@/lib/crm/sms";

export const dynamic = "force-dynamic";

/**
 * Live segment preview for the composer: how many clients match, how many
 * are MARKETABLE on the chosen channel (and why the rest are not), what one
 * message costs and how the total would be paid (included emails first,
 * then credits). Nothing is reserved here.
 */
export async function POST(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    await enforceDurableRateLimit(`crm-audience:${user.uid}`, 600, 60 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isCrmChannel(body.channel)) throw new CrmError("err.badRequest", 400);
    const channel = body.channel;
    const segment = sanitizeSegment(body.segment);
    const admin = getSupabaseAdmin();
    const business = await loadCrmBusiness(user.uid, admin);
    const [{ counts }, balances] = await Promise.all([buildAudience(business, channel, segment, admin), loadBalances(business, admin)]);

    const locale = body.locale === "tr" ? "tr" : "en";
    const smsInfo = channel === "sms" ? smsSegments(smsTextFor(business, { body: String(body.body ?? ""), locale }, "00000000-0000-4000-8000-000000000000")) : null;
    const unitsPerMessage = channel === "sms" ? Math.max(1, smsInfo?.segments ?? 1) : 1;
    const recipients = Math.min(counts.marketable, CRM_LIMITS.maxRecipients[channel]);
    const funding = planFunding(
      recipients,
      unitsPerMessage,
      channel === "email" ? balances.emailAllowanceLeft : 0,
      channel === "email" ? balances.emailCredits : balances.smsCredits
    );
    return NextResponse.json({
      counts,
      recipients,
      capped: counts.marketable > recipients,
      unitsPerMessage,
      sms: smsInfo,
      funding,
      balances,
      quietHoursNow: channel === "sms" && isQuietHour(localHour(new Date(), business.timeZone)),
    });
  } catch (error) {
    return crmErrorResponse(error, t);
  }
}
