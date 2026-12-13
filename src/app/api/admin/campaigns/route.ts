import { NextResponse } from "next/server";
import React from "react";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { campaignAudience, unsubscribeUrl } from "@/lib/marketingEmail";
import { sendSms } from "@/lib/infobip";
import { SMS_SEGMENTS, smsCampaignAudience, type SmsCampaignSegment } from "@/lib/smsCampaignServer";
import { CampaignEmail } from "@/emails/CampaignEmail";

/**
 * Moderation and dispatch for paid £50 email blasts.
 *
 * GET   - the review queue (newest first, filter by status)
 * POST  - { id, action: "approve" | "reject" | "send", reason? }
 *
 * "approve" and "send" are separate on purpose: approval is the human
 * judgement, sending is the irreversible fan-out. An admin can approve a
 * campaign and send it in one sitting, but a crash between the two leaves an
 * 'approved' campaign that can simply be sent again - never a half-recorded
 * blast.
 */

const BATCH_SIZE = 100;

/**
 * Atomically takes the right to send: flips the campaign out of
 * approved/pending_approval in one conditional UPDATE, so a double-click, two
 * admin tabs or a retry cannot fan the same blast out twice (or debit the SMS
 * credits twice). There is no 'sending' status in the table's CHECK, so the
 * claim parks it as 'failed' with a marker; the final update sets 'sent', and a
 * crash in between leaves 'failed' - safe, visible, never a repeat send.
 */
async function claimForSend(admin: ReturnType<typeof getSupabaseAdmin>, id: string): Promise<boolean> {
  const { data, error } = await admin
    .from("email_campaigns")
    .update({ status: "failed", extra: { sendingStartedAt: Date.now() } })
    .eq("id", id)
    .in("status", ["approved", "pending_approval"])
    .select("id");
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

/** Hands the claim back when nothing was sent (e.g. not enough SMS credits). */
async function releaseClaim(admin: ReturnType<typeof getSupabaseAdmin>, id: string, status: string): Promise<void> {
  await admin.from("email_campaigns").update({ status, extra: {} }).eq("id", id);
}

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "";
    const admin = getSupabaseAdmin();

    let query = admin
      .from("email_campaigns")
      .select("id, business_id, subject, body, status, channel, segment, audience_count, rejection_reason, sent_at, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw new Error(error.message);

    // Attach business names so the queue is reviewable at a glance.
    const businessIds = [...new Set((data ?? []).map((row) => String(row.business_id)))];
    const { data: businesses } = businessIds.length
      ? await admin.from("businesses").select("id, business_name, company_name").in("id", businessIds)
      : { data: [] };
    const names = new Map((businesses ?? []).map((row) => [String(row.id), String(row.business_name || row.company_name || "")]));

    return NextResponse.json({
      campaigns: (data ?? []).map((row) => ({ ...row, businessName: names.get(String(row.business_id)) || "" })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load campaigns.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const adminUser = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const action = typeof body.action === "string" ? body.action : "";
    if (!id || !["approve", "reject", "send"].includes(action)) {
      return NextResponse.json({ error: "Missing campaign id or action." }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const { data: campaign, error: readError } = await admin
      .from("email_campaigns")
      .select("id, business_id, subject, body, status, channel, segment")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!campaign) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });

    if (action === "reject") {
      if (!["pending_approval", "approved"].includes(campaign.status)) {
        return NextResponse.json({ error: `Cannot reject a campaign in status '${campaign.status}'.` }, { status: 400 });
      }
      const reason = sanitizeReason(body.reason);
      const { error } = await admin
        .from("email_campaigns")
        .update({ status: "rejected", rejection_reason: reason })
        .eq("id", id);
      if (error) throw new Error(error.message);
      await writeAdminAudit({ adminUid: adminUser.uid, adminEmail: adminUser.email, action: "campaigns.reject", targetPath: `email_campaigns/${id}`, diff: { reason } });
      return NextResponse.json({ success: true });
    }

    if (action === "approve") {
      if (campaign.status !== "pending_approval") {
        return NextResponse.json({ error: `Cannot approve a campaign in status '${campaign.status}'.` }, { status: 400 });
      }
      const { error } = await admin.from("email_campaigns").update({ status: "approved" }).eq("id", id);
      if (error) throw new Error(error.message);
      await writeAdminAudit({ adminUid: adminUser.uid, adminEmail: adminUser.email, action: "campaigns.approve", targetPath: `email_campaigns/${id}` });
      return NextResponse.json({ success: true });
    }

    // action === "send"
    if (!["approved", "pending_approval"].includes(campaign.status)) {
      return NextResponse.json({ error: `Cannot send a campaign in status '${campaign.status}'.` }, { status: 400 });
    }

    const { data: businessRow } = await admin
      .from("businesses")
      .select("business_name, company_name")
      .eq("id", campaign.business_id)
      .maybeSingle();
    const businessName = String(businessRow?.business_name || businessRow?.company_name || "A Turkan Abla business");

    // SMS campaigns go to the BUSINESS'S OWN consenting customers, paid in the
    // business's SMS credits: the whole audience is debited up front in one
    // atomic call (so a mid-send crash can never over-send past what was
    // paid), then every provider refusal is refunded at the end.
    if (String(campaign.channel) === "sms") {
      const audience = await smsCampaignAudience(
        String(campaign.business_id),
        (SMS_SEGMENTS.includes(campaign.segment as SmsCampaignSegment) ? campaign.segment : "all") as SmsCampaignSegment
      );
      if (audience.length === 0) {
        return NextResponse.json({ error: "No consenting SMS recipients - nothing to send to." }, { status: 400 });
      }

      if (!(await claimForSend(admin, id))) {
        return NextResponse.json({ error: "This campaign is already being sent or has been sent." }, { status: 409 });
      }
      const { data: debited, error: debitError } = await admin.rpc("consume_sms_credits_bulk", {
        p_business: campaign.business_id,
        p_quantity: audience.length,
        p_campaign: campaign.id,
      });
      if (debitError) {
        await releaseClaim(admin, id, String(campaign.status));
        throw new Error(debitError.message);
      }
      if (debited !== true) {
        await releaseClaim(admin, id, String(campaign.status));
        return NextResponse.json(
          { error: `The business does not have enough SMS credits (${audience.length} needed).` },
          { status: 402 }
        );
      }

      // PECR: every marketing text must identify the sender and point at the
      // opt-out. The suffix does both; the composer's counter already allows
      // for it.
      const smsBody = `${campaign.body} - ${businessName} via Turkan Abla. Opt out: account settings.`;
      let smsSent = 0;
      for (const recipient of audience) {
        try {
          const result = await sendSms(recipient.phone, smsBody, { context: "marketing" });
          if (result.sent) smsSent += 1;
        } catch (smsError) {
          console.warn("campaign SMS refused:", smsError);
        }
      }
      const unsent = audience.length - smsSent;
      let refundFailed = false;
      if (unsent > 0) {
        const { error: refundError } = await admin.rpc("refund_sms_credits_bulk", {
          p_business: campaign.business_id,
          p_quantity: unsent,
          p_campaign: campaign.id,
        });
        // Credits were taken for texts that never went: say so loudly (and in
        // the audit entry) so they can be credited back by hand.
        if (refundError) {
          refundFailed = true;
          console.error("campaign SMS credit refund failed:", campaign.id, unsent, refundError.message);
        }
      }

      const { error: smsDoneError } = await admin
        .from("email_campaigns")
        .update({
          status: smsSent > 0 ? "sent" : "failed",
          audience_count: smsSent,
          sent_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (smsDoneError) throw new Error(smsDoneError.message);

      await writeAdminAudit({
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: "campaigns.sendSms",
        targetPath: `email_campaigns/${id}`,
        diff: { audience: audience.length, sent: smsSent, refunded: refundFailed ? 0 : unsent, ...(refundFailed ? { refundFailed: unsent } : {}), businessId: campaign.business_id },
      });
      return NextResponse.json({ success: true, sent: smsSent, refunded: unsent });
    }

    // OWNER NOTE - who this reaches. Only people who explicitly ticked the
    // email-marketing box. Accounts from before the consent rework (whose box
    // was PRE-TICKED, which is not valid consent) are excluded by default.
    // The lawful ways to reach those older accounts are:
    //   (a) pass { includeLegacy: true } and rely on PECR's soft opt-in - only
    //       defensible for people who are genuinely existing customers, being
    //       told about similar services, with an opt-out in every message; or
    //   (b) run a one-off re-permission campaign asking them to tick the box.
    // Fresh consent (b) is the clean route.
    const audience = await campaignAudience();
    if (audience.length === 0) {
      return NextResponse.json({ error: "The mailing list is empty - nothing to send to." }, { status: 400 });
    }

    // Mailer set-up BEFORE the claim: a missing email key throws here, and
    // after the claim it would park a paid, never-sent campaign as 'failed'
    // with no way to send it again.
    const origin = request.headers.get("origin") || new URL(request.url).origin;
    const resend = getResend();
    const from = `${businessName} via Turkan Abla <${getEmailFrom()}>`;
    if (!(await claimForSend(admin, id))) {
      return NextResponse.json({ error: "This campaign is already being sent or has been sent." }, { status: 409 });
    }

    let sent = 0;
    try {
      for (let start = 0; start < audience.length; start += BATCH_SIZE) {
        const chunk = audience.slice(start, start + BATCH_SIZE);
        const { error: batchError } = await resend.batch.send(
          chunk.map((recipient) => ({
            from,
            to: [recipient.email],
            subject: campaign.subject,
            headers: {
              "List-Unsubscribe": `<${unsubscribeUrl(origin, recipient.id)}>`,
              // RFC 8058 one-click: mail clients POST to the URL above, which
              // is also what stops link-scanner GETs unsubscribing people.
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
            react: React.createElement(CampaignEmail, {
              subject: campaign.subject,
              body: campaign.body,
              businessName,
              businessId: String(campaign.business_id),
              greetingName: recipient.displayName.split(" ")[0] || "there",
              unsubscribeUrl: unsubscribeUrl(origin, recipient.id),
            }),
          }))
        );
        if (batchError) throw new Error(batchError.message);
        sent += chunk.length;
      }
    } catch (sendError) {
      // Partial sends are recorded as failed with the count, so the admin can
      // judge whether to retry; the status guard stops a duplicate full blast.
      await admin
        .from("email_campaigns")
        .update({ status: "failed", audience_count: sent, extra: { failedAt: Date.now(), sentBeforeFailure: sent } })
        .eq("id", id);
      throw sendError;
    }

    const { error: doneError } = await admin
      .from("email_campaigns")
      .update({ status: "sent", audience_count: sent, sent_at: new Date().toISOString() })
      .eq("id", id);
    if (doneError) throw new Error(doneError.message);

    await writeAdminAudit({
      adminUid: adminUser.uid,
      adminEmail: adminUser.email,
      action: "campaigns.send",
      targetPath: `email_campaigns/${id}`,
      diff: { audience: sent, businessId: campaign.business_id },
    });
    return NextResponse.json({ success: true, sent });
  } catch (error: unknown) {
    console.error("admin campaigns error:", error);
    const message = error instanceof Error ? error.message : "Could not process the campaign.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

function sanitizeReason(value: unknown): string {
  return String(value ?? "").trim().slice(0, 500);
}
