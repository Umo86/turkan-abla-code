import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isSmsConfigured, isSmsTestMode } from "@/lib/infobip";
import { crmErrorResponse, crmT, requireCrmOwner } from "@/lib/crm/crmApi";
import {
  isMarketingEmailConfigured,
  loadBalances,
  loadConsents,
  loadCrmBusiness,
  loadCrmClients,
  loadSuppressions,
} from "@/lib/crm/crmServer";
import { channelAddress } from "@/lib/crm/core";
import { isMarketingSmsDestination } from "@/lib/crm/sms";

export const dynamic = "force-dynamic";

/**
 * Everything the CRM screen needs in one call: the business's balances and
 * allowance, notices (e.g. "credits ran out, automations stopped"), sending
 * configuration, and per-client consent + opt-out state. Owner only.
 */
export async function GET(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    const admin = getSupabaseAdmin();
    const business = await loadCrmBusiness(user.uid, admin);
    const [balances, consents, suppressions, clients, notices] = await Promise.all([
      loadBalances(business, admin),
      loadConsents(business.id, admin),
      loadSuppressions(business.id, admin),
      loadCrmClients(business.id, business.country, admin),
      admin.sql(
        `select id, kind, channel, detail, created_at from public.crm_notices
          where business_id = $1::uuid and dismissed_at is null order by created_at desc limit 10`,
        [business.id]
      ),
    ]);

    const clientMarketing: Record<string, unknown> = {};
    for (const client of clients) {
      const email = channelAddress("email", client, business.country);
      const phone = channelAddress("sms", client, business.country);
      clientMarketing[client.id] = {
        consent: consents.get(client.id) ?? {},
        emailSuppressed: Boolean(email && suppressions.has(`email:${email}`)),
        smsSuppressed: Boolean(phone && suppressions.has(`sms:${phone}`)),
        smsReachable: Boolean(phone && isMarketingSmsDestination(phone)),
        stats: client.stats,
      };
    }

    return NextResponse.json({
      business: {
        name: business.name,
        country: business.country,
        turkey: business.turkey,
        plan: business.plan,
        published: business.published,
        paused: business.paused,
        logoUrl: business.published ? business.logoUrl : "",
        headerUrl: business.published ? business.headerUrl : "",
        address: business.address,
        phone: business.phone,
        ownerEmail: business.ownerEmail,
      },
      branding: business.branding,
      balances,
      notices,
      config: {
        emailConfigured: isMarketingEmailConfigured(),
        smsConfigured: isSmsConfigured(),
        smsTestMode: isSmsTestMode(),
      },
      clients: clientMarketing,
    });
  } catch (error) {
    return crmErrorResponse(error, t, "err.loadFailed");
  }
}
