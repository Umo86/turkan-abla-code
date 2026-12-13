import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { makeT } from "@/lib/i18n/t";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { localeFromRequest } from "@/utils/locale";
import { CrmError, crmErrorResponse, crmT, requireCrmOwner } from "@/lib/crm/crmApi";
import { APP_ORIGIN, loadCrmBusiness, smsTextFor } from "@/lib/crm/crmServer";
import { CRM_LIMITS, isCrmChannel } from "@/lib/crm/core";
import { AUTOMATION_DEFAULT_DAYS, AUTOMATION_KINDS, isAutomationKind, type AutomationKind } from "@/lib/crm/automations";
import { isAllowedButtonUrl, screenContent } from "@/lib/crm/content";
import { MAX_SMS_BODY_CHARS, MAX_SMS_SEGMENTS, smsSegments } from "@/lib/crm/sms";

export const dynamic = "force-dynamic";

const DEFAULT_KEYS: Record<AutomationKind, { subject: "auto.birthday.defaultSubject" | "auto.winback.defaultSubject" | "auto.review.defaultSubject"; body: "auto.birthday.defaultBody" | "auto.winback.defaultBody" | "auto.review.defaultBody"; button: "auto.birthday.defaultButton" | "auto.winback.defaultButton" | "auto.review.defaultButton" }> = {
  birthday: { subject: "auto.birthday.defaultSubject", body: "auto.birthday.defaultBody", button: "auto.birthday.defaultButton" },
  winback: { subject: "auto.winback.defaultSubject", body: "auto.winback.defaultBody", button: "auto.winback.defaultButton" },
  review_request: { subject: "auto.review.defaultSubject", body: "auto.review.defaultBody", button: "auto.review.defaultButton" },
};

function defaults(kind: AutomationKind, locale: "en" | "tr", businessId: string) {
  const t = makeT(crmMessages, locale);
  return {
    kind,
    enabled: false,
    channel: "email" as const,
    subject: t(DEFAULT_KEYS[kind].subject),
    body: t(DEFAULT_KEYS[kind].body),
    buttonLabel: t(DEFAULT_KEYS[kind].button),
    buttonUrl: `${APP_ORIGIN}/business/${businessId}`,
    days: AUTOMATION_DEFAULT_DAYS[kind] || 1,
    locale,
    lastRunAt: null as string | null,
    pausedReason: null as string | null,
    saved: false,
  };
}

export async function GET(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    const locale = localeFromRequest(request) === "tr" ? "tr" : "en";
    const { data, error } = await getSupabaseAdmin().from("crm_automations").select("*").eq("business_id", user.uid);
    if (error) throw new Error(error.message);
    const stored = new Map(((data ?? []) as Record<string, unknown>[]).map((r) => [String(r.kind), r]));
    const automations = AUTOMATION_KINDS.map((kind) => {
      const row = stored.get(kind);
      if (!row) return defaults(kind, locale, user.uid);
      return {
        kind,
        enabled: row.enabled === true,
        channel: row.channel === "sms" ? "sms" : "email",
        subject: String(row.subject || ""),
        body: String(row.body || ""),
        buttonLabel: String(row.button_label || ""),
        buttonUrl: String(row.button_url || ""),
        days: Number(row.days) || 1,
        locale: row.locale === "tr" ? "tr" : "en",
        lastRunAt: (row.last_run_at as string | null) ?? null,
        pausedReason: (row.paused_reason as string | null) ?? null,
        saved: true,
      };
    });
    return NextResponse.json({ automations });
  } catch (error) {
    return crmErrorResponse(error, t, "err.loadFailed");
  }
}

export async function PUT(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    await enforceDurableRateLimit(`crm-automation:${user.uid}`, 120, 60 * 60 * 1000);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isAutomationKind(body.kind) || !isCrmChannel(body.channel)) throw new CrmError("err.badRequest", 400);
    const channel = body.channel;
    const str = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);
    const subject = channel === "email" ? str(body.subject, CRM_LIMITS.subjectMax) : "";
    const message = str(body.body, channel === "email" ? 2000 : MAX_SMS_BODY_CHARS);
    const buttonLabel = channel === "email" ? str(body.buttonLabel, CRM_LIMITS.buttonLabelMax) : "";
    const buttonUrl = channel === "email" ? str(body.buttonUrl, 500) : "";
    const enabled = body.enabled === true;
    const days = Math.min(365, Math.max(1, Math.floor(Number(body.days) || AUTOMATION_DEFAULT_DAYS[body.kind] || 1)));
    if (enabled) {
      if (channel === "email" && subject.length < 3) throw new CrmError("err.subjectRequired", 400);
      if (message.length < 5) throw new CrmError("err.bodyTooShort", 400);
    }
    if (Boolean(buttonLabel) !== Boolean(buttonUrl)) throw new CrmError("err.buttonIncomplete", 400);
    if (buttonUrl && !isAllowedButtonUrl(buttonUrl)) throw new CrmError("err.badButtonUrl", 400);
    const problems = screenContent({ subject, body: message, buttonUrl }, channel);
    if (problems.length) throw new CrmError("err.contentBlocked", 400, undefined, { problems });
    if (channel === "sms") {
      // Same cost guard as a campaign: an automation text (with the business
      // name and opt-out link appended) may not run past MAX_SMS_SEGMENTS, or
      // every birthday text would silently cost up to twice what one shows.
      const business = await loadCrmBusiness(user.uid);
      const info = smsSegments(smsTextFor(business, { body: message, locale: body.locale === "tr" ? "tr" : "en" }, "00000000-0000-4000-8000-000000000000"));
      if (info.segments > MAX_SMS_SEGMENTS) throw new CrmError("err.smsTooLong", 400, { max: MAX_SMS_SEGMENTS });
    }

    await getSupabaseAdmin().sql(
      `insert into public.crm_automations (business_id, kind, enabled, channel, subject, body, button_label, button_url, days, locale, paused_reason, updated_at)
       values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, null, now())
       on conflict (business_id, kind) do update set enabled = excluded.enabled, channel = excluded.channel, subject = excluded.subject,
         body = excluded.body, button_label = excluded.button_label, button_url = excluded.button_url, days = excluded.days,
         locale = excluded.locale, paused_reason = null, updated_at = now()`,
      [user.uid, body.kind, enabled, channel, subject || null, message, buttonLabel || null, buttonUrl || null, days, body.locale === "tr" ? "tr" : "en"]
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return crmErrorResponse(error, t, "err.saveFailed");
  }
}
