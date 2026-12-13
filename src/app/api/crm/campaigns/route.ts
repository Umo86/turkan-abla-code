import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { CrmError, crmErrorResponse, crmT, requireCrmOwner } from "@/lib/crm/crmApi";
import { campaignHistory, loadCrmBusiness, queueCampaign, runCampaign, smsTextFor, type CampaignRow } from "@/lib/crm/crmServer";
import { CRM_LIMITS, isCrmChannel, sanitizeSegment } from "@/lib/crm/core";
import { EMAIL_TEMPLATES, IMAGE_CHOICES, isAllowedButtonUrl, screenContent, type EmailImageChoice, type EmailTemplateId } from "@/lib/crm/content";
import { MAX_SMS_BODY_CHARS, MAX_SMS_SEGMENTS, isQuietHour, localHour, smsSegments } from "@/lib/crm/sms";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    return NextResponse.json({ campaigns: await campaignHistory(user.uid) });
  } catch (error) {
    return crmErrorResponse(error, t, "err.loadFailed");
  }
}

/**
 * Creates a campaign: validates the content, snapshots the audience,
 * RESERVES the whole cost up front (included emails first, then credits; all
 * or nothing) and either sends now or leaves it scheduled for the CRM cron.
 */
export async function POST(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isCrmChannel(body.channel)) throw new CrmError("err.badRequest", 400);
    const channel = body.channel;
    const locale = body.locale === "tr" ? "tr" : "en";
    const str = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);

    const subject = channel === "email" ? str(body.subject, CRM_LIMITS.subjectMax) : "";
    const message = str(body.body, channel === "email" ? CRM_LIMITS.emailBodyMax : MAX_SMS_BODY_CHARS);
    const buttonLabel = channel === "email" ? str(body.buttonLabel, CRM_LIMITS.buttonLabelMax) : "";
    const buttonUrl = channel === "email" ? str(body.buttonUrl, 500) : "";
    const template = (EMAIL_TEMPLATES.includes(body.template as EmailTemplateId) ? body.template : "classic") as EmailTemplateId;
    const image = (channel === "email" && IMAGE_CHOICES.includes(body.image as EmailImageChoice) ? body.image : "none") as EmailImageChoice;
    const name = str(body.name, CRM_LIMITS.nameMax) || subject || message.slice(0, 60) || "Campaign";

    if (channel === "email" && subject.length < 3) throw new CrmError("err.subjectRequired", 400);
    if (message.length < (channel === "email" ? 10 : 5)) throw new CrmError("err.bodyTooShort", 400);
    if (Boolean(buttonLabel) !== Boolean(buttonUrl)) throw new CrmError("err.buttonIncomplete", 400);
    if (buttonUrl && !isAllowedButtonUrl(buttonUrl)) throw new CrmError("err.badButtonUrl", 400);
    const problems = screenContent({ subject, body: message, buttonUrl }, channel);
    if (problems.length) throw new CrmError("err.contentBlocked", 400, undefined, { problems });

    const admin = getSupabaseAdmin();
    const business = await loadCrmBusiness(user.uid, admin);
    if (business.paused) throw new CrmError("err.paused", 403);

    let costUnits = 1;
    if (channel === "sms") {
      const info = smsSegments(smsTextFor(business, { body: message, locale }, "00000000-0000-4000-8000-000000000000"));
      if (info.segments > MAX_SMS_SEGMENTS) throw new CrmError("err.smsTooLong", 400, { max: MAX_SMS_SEGMENTS });
      costUnits = Math.max(1, info.segments);
    }

    // Schedule: now, or a future time within the window.
    const now = Date.now();
    let scheduledAt = now;
    if (body.sendAt) {
      const at = Date.parse(String(body.sendAt));
      if (!Number.isFinite(at)) throw new CrmError("err.badSchedule", 400);
      if (at > now + CRM_LIMITS.scheduleMaxDays * 86_400_000) throw new CrmError("err.scheduleTooFar", 400, { days: CRM_LIMITS.scheduleMaxDays });
      scheduledAt = Math.max(at, now);
    }
    if (channel === "sms" && isQuietHour(localHour(new Date(scheduledAt), business.timeZone))) throw new CrmError("err.quietHours", 400);

    // Abuse limits: campaigns per hour/day and messages per rolling 24 hours.
    await enforceDurableRateLimit(`crm-campaign-hour:${user.uid}`, CRM_LIMITS.campaignsPerHour, 60 * 60 * 1000).catch(() => {
      throw new CrmError("err.rateLimited", 429);
    });
    await enforceDurableRateLimit(`crm-campaign-day:${user.uid}`, CRM_LIMITS.campaignsPerDay, 24 * 60 * 60 * 1000).catch(() => {
      throw new CrmError("err.rateLimited", 429);
    });
    const volume = await admin.sql(
      `select count(*)::int as n from public.crm_messages where business_id = $1::uuid and channel = $2 and created_at > now() - interval '24 hours' and refunded_at is null`,
      [user.uid, channel]
    );

    const inserted = await admin.sql(
      `insert into public.crm_campaigns (business_id, channel, name, locale, segment, template, subject, body, button_label, button_url, image, status, scheduled_at, cost_units)
       values ($1::uuid, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, 'preparing', $12::timestamptz, $13)
       returning *`,
      [user.uid, channel, name, locale, JSON.stringify(sanitizeSegment(body.segment)), template, subject || null, message, buttonLabel || null, buttonUrl || null, image, new Date(scheduledAt).toISOString(), costUnits]
    );
    const campaign = inserted[0] as unknown as CampaignRow;
    const dropCampaign = () => admin.sql(`delete from public.crm_campaigns where id = $1::uuid`, [campaign.id]);

    const queued = await queueCampaign(campaign, business, admin).catch(async (error) => {
      // Nothing was funded (crm_fund raised or never ran): drop the half-made campaign.
      await dropCampaign();
      throw error;
    });
    if (!queued.ok) {
      await dropCampaign();
      if (queued.reason === "insufficient") {
        throw new CrmError(channel === "email" ? "err.notEnoughEmailCredits" : "err.notEnoughSmsCredits", 402, { needed: queued.needed ?? 0, balance: queued.balance ?? 0 }, { needed: queued.needed, balance: queued.balance });
      }
      if (queued.reason === "paused") throw new CrmError("err.paused", 403);
      throw new CrmError("err.noRecipients", 400);
    }
    if (Number(volume[0]?.n || 0) + queued.recipients > CRM_LIMITS.dailyVolume[channel]) {
      // Over the daily cap: hand everything back and refuse.
      await admin.sql(`update public.crm_messages set status = 'skipped', error = 'daily_cap' where campaign_id = $1::uuid and status = 'queued'`, [campaign.id]);
      await admin.rpc("crm_refund_messages", { p_campaign: campaign.id, p_message: null });
      await dropCampaign();
      throw new CrmError("err.dailyVolume", 429, { max: CRM_LIMITS.dailyVolume[channel] });
    }

    // Funded: only now does the cron (or the send below) get to see it. It was
    // 'preparing' until here, so a cron run in the meantime could not claim an
    // empty campaign and strand the messages funded a moment later (0039).
    await admin.sql(`update public.crm_campaigns set status = 'scheduled', updated_at = now() where id = $1::uuid and status = 'preparing'`, [campaign.id]);

    const sendNow = scheduledAt <= Date.now() + 1000;
    const result = sendNow ? await runCampaign(campaign.id, admin) : { status: "scheduled" };
    return NextResponse.json({ ok: true, campaignId: campaign.id, recipients: queued.recipients, allowance: queued.allowance, credits: queued.credits, ...result });
  } catch (error) {
    return crmErrorResponse(error, t, "err.campaignFailed");
  }
}
