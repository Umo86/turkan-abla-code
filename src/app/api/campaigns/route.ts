import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getStripe } from "@/lib/stripeClient";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { getPlatformPricing } from "@/lib/platformPricing";
import { sanitizeText } from "@/lib/validation";
import { smsCreditBalance } from "@/lib/entitlements";
import { SMS_SEGMENTS, smsCampaignAudience, type SmsCampaignSegment } from "@/lib/smsCampaignServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Business marketing campaigns.
 *
 * EMAIL - the £50 blast to the Turkan Abla mailing list.
 * Lifecycle: composed here as 'pending_payment' -> £50 Stripe Checkout ->
 * webhook flips to 'pending_approval' -> a platform admin approves and sends
 * (or rejects with a reason). £50 buys a send, not a bypass of moderation -
 * the list's health is worth more than any single campaign.
 *
 * SMS - a text to the business's OWN consenting customers, paid in SMS
 * credits (1 per recipient, debited at send time). No Stripe step: the
 * composed campaign goes straight to 'pending_approval' and the same admin
 * moderation sends it. The audience is computed server-side from real
 * bookings + recorded SMS consent (smsCampaignServer.ts) - the business
 * never supplies phone numbers.
 *
 * One open campaign per business, enforced by a partial unique index - the
 * friendly 409 here beats a raw constraint error.
 */

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const { data, error } = await getSupabaseAdmin()
      .from("email_campaigns")
      .select("id, subject, body, status, channel, segment, audience_count, rejection_reason, sent_at, created_at")
      .eq("business_id", user.uid)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return NextResponse.json({ campaigns: data ?? [] });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("campaigns.loadFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`campaigns:${user.uid}`, 10, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const channel = body.channel === "sms" ? "sms" : "email";
    const admin = getSupabaseAdmin();

    if (channel === "sms") {
      const message = String(body.body ?? "").trim().slice(0, 450);
      if (message.length < 10) return NextResponse.json({ error: t("campaigns.messageTooShort") }, { status: 400 });
      const segment: SmsCampaignSegment = SMS_SEGMENTS.includes(body.segment as SmsCampaignSegment)
        ? (body.segment as SmsCampaignSegment)
        : "all";

      const audience = await smsCampaignAudience(user.uid, segment);
      if (audience.length === 0) {
        return NextResponse.json({ error: t("campaigns.smsNoAudience") }, { status: 400 });
      }
      const balance = await smsCreditBalance(user.uid);
      if (balance < audience.length) {
        return NextResponse.json(
          { error: t("campaigns.smsNotEnoughCredits", { needed: audience.length, balance }), needed: audience.length, balance },
          { status: 402 }
        );
      }

      const { data: campaign, error } = await admin
        .from("email_campaigns")
        .insert({
          business_id: user.uid,
          channel: "sms",
          segment,
          subject: `SMS: ${sanitizeText(message, 80)}`,
          body: message,
          // Credits are the payment, so there is no Stripe step - straight to
          // the moderation queue. Debit happens at send time for the audience
          // as it stands then.
          status: "pending_approval",
          audience_count: audience.length,
        })
        .select("id")
        .single();
      if (error) {
        if ((error as { code?: string }).code === "23505") {
          return NextResponse.json({ error: t("campaigns.alreadyInProgress") }, { status: 409 });
        }
        throw new Error(error.message);
      }
      return NextResponse.json({ campaignId: campaign.id, audience: audience.length, pendingApproval: true });
    }

    const subject = sanitizeText(String(body.subject ?? ""), 120).trim();
    const message = String(body.body ?? "").trim().slice(0, 5000);
    if (subject.length < 3) return NextResponse.json({ error: t("campaigns.subjectRequired") }, { status: 400 });
    if (message.length < 20) return NextResponse.json({ error: t("campaigns.messageTooShort") }, { status: 400 });

    const { data: campaign, error } = await admin
      .from("email_campaigns")
      .insert({ business_id: user.uid, subject, body: message, status: "pending_payment" })
      .select("id")
      .single();
    if (error) {
      // 23505 = the one-open-campaign partial unique index.
      if ((error as { code?: string }).code === "23505") {
        return NextResponse.json(
          { error: t("campaigns.alreadyInProgress") },
          { status: 409 }
        );
      }
      throw new Error(error.message);
    }

    const pricing = await getPlatformPricing();
    const origin = request.headers.get("origin") || new URL(request.url).origin;
    const session = await getStripe().checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "gbp",
            product_data: {
              name: "Email blast to the Turkan Abla mailing list",
              description: `Sends "${subject}" to every opted-in Turkan Abla member after review.`,
            },
            unit_amount: pricing.emailBlastMinor,
          },
          quantity: 1,
        },
      ],
      customer_email: user.email || undefined,
      success_url: `${origin}/dashboard?tab=growth&campaign=paid`,
      cancel_url: `${origin}/dashboard?tab=growth&campaign=cancelled`,
      metadata: { purpose: "email_blast", campaignId: campaign.id, businessId: user.uid },
    });
    if (!session.url) throw new Error(t("common.noCheckoutUrl"));

    return NextResponse.json({ campaignId: campaign.id, url: session.url });
  } catch (error: unknown) {
    console.error("campaigns POST error:", error);
    const message = publicErrorMessage(error, t("campaigns.createFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
