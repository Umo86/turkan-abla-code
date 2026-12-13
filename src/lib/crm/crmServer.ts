import "server-only";

import { clientSpendMinor } from "@/lib/money";
import { getSupabaseAdmin, type AdminClient } from "@/lib/supabaseAdmin";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { normalizeCountry } from "@/lib/markets";
import { emailAllowance, type PlanId } from "@/lib/plans";
import { Resend } from "resend";
import { getResend } from "@/lib/resendServer";
import { sendSms, isSmsConfigured, isSmsTestMode } from "@/lib/infobip";
import { makeT } from "@/lib/i18n/t";
import { crmMessages } from "@/lib/i18n/messages/crm";
import {
  channelAddress,
  marketability,
  matchesSegment,
  normalizeEmail,
  normalizePhone,
  type ClientStats,
  type ConsentByChannel,
  type ConsentSource,
  type CrmChannel,
  type NotMarketableReason,
  type SegmentFilter,
} from "./core.ts";
import { firstNameOf, sanitizeBranding, type CrmBranding, type EmailImageChoice, type EmailTemplateId } from "./content.ts";
import { renderCrmEmail } from "./emailTemplate.ts";
import { MAX_SMS_SEGMENTS, composeMarketingSms, isQuietHoursFor, smsExclusionReason, smsSegments, timeZoneForCountry } from "./sms.ts";
import { emailUnsubscribeUrl, smsOptOutUrl } from "./tokens.ts";
import {
  AUTOMATION_MAX_PER_RUN,
  birthdayDueYear,
  birthdayKey,
  localDateString,
  reviewDue,
  reviewKey,
  winbackDue,
  winbackKey,
  type AutomationKind,
} from "./automations.ts";

/**
 * Server side of the CRM: who a business may message, what it costs, and the
 * actual sending. Everything that touches money or consent goes through here
 * and the 0038 database functions - never through the browser.
 */

export const APP_ORIGIN = (process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com").replace(/\/+$/, "");

/**
 * Marketing email goes from a DEDICATED address (ideally its own subdomain,
 * e.g. hello@mail.turkanabla.com) so marketing complaints never hurt the
 * reputation of booking confirmations and sign-in codes. Not configured =
 * email campaigns fail safely (credits refunded), never fall back to the
 * transactional sender.
 */
export function marketingFromEmail(): string {
  const value = String(process.env.MARKETING_FROM_EMAIL || "").trim();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) ? value : "";
}

export function isMarketingEmailConfigured(): boolean {
  return Boolean(marketingFromEmail() && (process.env.MARKETING_RESEND_API_KEY || process.env.RESEND_API_KEY));
}

let marketingClient: Resend | null = null;

/** Optional separate Resend key for marketing (MARKETING_RESEND_API_KEY), else the shared one. */
function marketingResend(): Resend {
  const key = process.env.MARKETING_RESEND_API_KEY;
  if (!key) return getResend();
  marketingClient ??= new Resend(key);
  return marketingClient;
}

// ---------------------------------------------------------------------------
// Business context
// ---------------------------------------------------------------------------
export interface CrmBusiness {
  id: string;
  name: string;
  country: string;
  timeZone: string;
  /** Registered in Türkiye (IYS marketing rules, SMS limits). */
  turkey: boolean;
  plan: PlanId;
  emailAllowance: number;
  logoUrl: string;
  headerUrl: string;
  address: string;
  phone: string;
  ownerEmail: string;
  published: boolean;
  branding: CrmBranding;
  paused: boolean;
  pausedReason: string | null;
}

export async function loadCrmBusiness(businessId: string, admin: AdminClient = getSupabaseAdmin()): Promise<CrmBusiness> {
  const [{ data: row, error }, { data: settings }, { data: owner }, plan] = await Promise.all([
    admin
      .from("businesses")
      .select("id, business_name, company_name, business_phone, borough, logo, header_image, listing_status, matching_profile, extra")
      .eq("id", businessId)
      .maybeSingle(),
    admin.from("crm_settings").select("branding, sending_paused, paused_reason").eq("business_id", businessId).maybeSingle(),
    admin.from("profiles").select("email").eq("id", businessId).maybeSingle(),
    resolveBusinessPlan(businessId),
  ]);
  if (error) throw new Error(error.message);
  if (!row) throw new Error("Business not found.");
  const profile = (row.matching_profile && typeof row.matching_profile === "object" ? row.matching_profile : {}) as Record<string, unknown>;
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  const country = normalizeCountry(profile.country);
  // Turkish marketing rules (IYS) and SMS limits apply by COUNTRY.
  const turkey = country === "TR";
  const published = String(row.listing_status) === "published";
  const address = typeof extra.businessAddress === "string" ? extra.businessAddress : [row.borough, profile.city].filter(Boolean).join(", ");
  return {
    id: businessId,
    name: String(row.business_name || row.company_name || "").trim() || "Turkan Abla",
    country,
    timeZone: timeZoneForCountry(country),
    turkey,
    plan,
    emailAllowance: emailAllowance(plan),
    logoUrl: row.logo ? `${APP_ORIGIN}/api/businesses/${businessId}/logo` : "",
    headerUrl: row.header_image ? `${APP_ORIGIN}/api/businesses/${businessId}/logo?kind=header` : "",
    address: String(address || "").slice(0, 200),
    phone: String(row.business_phone || ""),
    ownerEmail: String(owner?.email || ""),
    published,
    branding: sanitizeBranding(settings?.branding),
    paused: settings?.sending_paused === true,
    pausedReason: (settings?.paused_reason as string | null) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Clients, stats, consent, suppressions
// ---------------------------------------------------------------------------
export interface CrmClient {
  id: string;
  name: string;
  email: string;
  phone: string;
  stats: ClientStats;
  hasUpcoming: boolean;
  /** Completed visits (booking id + end time) for review requests. */
  completed: { bookingId: string; endMs: number }[];
}

function dataOf(row: Record<string, unknown>): Record<string, unknown> {
  return (row.data && typeof row.data === "object" ? row.data : {}) as Record<string, unknown>;
}

export async function loadCrmClients(businessId: string, country: string, admin: AdminClient = getSupabaseAdmin()): Promise<CrmClient[]> {
  const [{ data: clients, error }, { data: bookings, error: bookingsError }, { data: services }] = await Promise.all([
    admin
      .from("clients")
      // "*" so total_spent_minor (0060) is read when it exists without
      // breaking on a database that does not have it yet.
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: true })
      .limit(20000),
    admin
      .from("bookings")
      .select("id, customer_email, customer_phone, status, start_ms, end_ms, price_minor, service_id, service_name")
      .eq("business_id", businessId)
      .neq("status", "cancelled")
      .limit(50000),
    admin.from("services").select("id, category").eq("business_id", businessId).limit(2000),
  ]);
  if (error) throw new Error(error.message);
  if (bookingsError) throw new Error(bookingsError.message);
  const categoryOf = new Map<string, string>();
  for (const s of (services ?? []) as Record<string, unknown>[]) categoryOf.set(String(s.id), String(s.category || ""));

  type Agg = { visits: number; last: number | null; spend: number; services: Set<string>; upcoming: boolean; completed: { bookingId: string; endMs: number }[] };
  const byEmail = new Map<string, Agg>();
  const byPhone = new Map<string, Agg>();
  const now = Date.now();
  const aggFor = (map: Map<string, Agg>, key: string) => {
    let agg = map.get(key);
    if (!agg) {
      agg = { visits: 0, last: null, spend: 0, services: new Set(), upcoming: false, completed: [] };
      map.set(key, agg);
    }
    return agg;
  };
  for (const b of (bookings ?? []) as Record<string, unknown>[]) {
    const email = normalizeEmail(b.customer_email);
    const phone = normalizePhone(b.customer_phone, country);
    const targets: Agg[] = [];
    if (email) targets.push(aggFor(byEmail, email));
    else if (phone) targets.push(aggFor(byPhone, phone));
    for (const agg of targets) {
      const status = String(b.status);
      const start = Number(b.start_ms) || 0;
      const end = Number(b.end_ms) || start;
      if (b.service_name) agg.services.add(String(b.service_name));
      const category = b.service_id ? categoryOf.get(String(b.service_id)) : "";
      if (category) agg.services.add(category);
      if (status === "completed") {
        agg.visits += 1;
        agg.last = Math.max(agg.last ?? 0, start);
        agg.spend += Number(b.price_minor) || 0;
        agg.completed.push({ bookingId: String(b.id), endMs: end });
      } else if ((status === "booked" || status === "confirmed") && start > now) {
        agg.upcoming = true;
      }
    }
  }

  return ((clients ?? []) as Record<string, unknown>[]).map((row) => {
    const data = dataOf(row);
    const email = normalizeEmail(row.email);
    const phone = normalizePhone(row.phone, country);
    const agg = (email && byEmail.get(email)) || (phone && byPhone.get(phone)) || null;
    const counterVisits = Math.max(0, Number(row.visit_count) || 0);
    const lastVisitText = String(row.last_visit || "");
    const counterLast = /^\d{4}-\d{2}-\d{2}/.test(lastVisitText) ? Date.parse(`${lastVisitText.slice(0, 10)}T12:00:00Z`) : NaN;
    const tags = Array.isArray(data.tags) ? (data.tags as unknown[]).map(String).filter(Boolean) : [];
    const birthday = typeof data.birthday === "string" && data.birthday ? data.birthday : null;
    return {
      id: String(row.id),
      name: String(row.name || ""),
      email,
      phone,
      hasUpcoming: agg?.upcoming ?? false,
      completed: agg?.completed ?? [],
      stats: {
        // Bookings are the truth; the stored counters cover clients whose
        // history predates online bookings (walk-ins marked by the owner).
        visits: Math.max(agg?.visits ?? 0, counterVisits),
        lastVisitMs: agg?.last ?? (Number.isFinite(counterLast) ? counterLast : null),
        // Exact to the penny (QA C4): see src/lib/clientSpend.ts.
        totalSpendMinor: clientSpendMinor({
          storedMinor: row.total_spent_minor as number | null | undefined,
          storedMajor: Number(row.total_spent) || 0,
          bookingsMinor: agg?.spend ?? 0,
          bookingsCount: agg?.visits ?? 0,
        }),
        birthday,
        tags,
        services: agg ? [...agg.services] : [],
      },
    };
  });
}

export async function loadConsents(businessId: string, admin: AdminClient = getSupabaseAdmin()): Promise<Map<string, ConsentByChannel>> {
  const { data, error } = await admin
    .from("crm_consents")
    .select("client_id, channel, status, source, granted_at, withdrawn_at")
    .eq("business_id", businessId)
    .limit(50000);
  if (error) throw new Error(error.message);
  const map = new Map<string, ConsentByChannel>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const id = String(row.client_id);
    const entry = map.get(id) ?? {};
    entry[row.channel as CrmChannel] = {
      status: row.status === "granted" ? "granted" : "withdrawn",
      source: row.source as ConsentSource,
      grantedAt: (row.granted_at as string | null) ?? null,
      withdrawnAt: (row.withdrawn_at as string | null) ?? null,
    };
    map.set(id, entry);
  }
  return map;
}

/** "channel:address" for every suppression that applies to this business. */
export async function loadSuppressions(businessId: string, admin: AdminClient = getSupabaseAdmin()): Promise<Set<string>> {
  const rows = await admin.sql(
    `select channel, address from public.crm_suppressions where business_id = $1::uuid or business_id is null`,
    [businessId]
  );
  return new Set(rows.map((r) => `${r.channel}:${r.address}`));
}

export async function isSuppressed(businessId: string, channel: CrmChannel, address: string, admin: AdminClient = getSupabaseAdmin()): Promise<boolean> {
  const rows = await admin.sql(
    `select 1 from public.crm_suppressions where (business_id = $1::uuid or business_id is null) and channel = $2 and address = $3 limit 1`,
    [businessId, channel, address]
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Audience
// ---------------------------------------------------------------------------
export interface Recipient {
  clientId: string;
  address: string;
  firstName: string;
}

export interface AudienceCounts {
  matched: number;
  marketable: number;
  excluded: Record<NotMarketableReason | "turkey", number>;
}

export function computeAudience(
  clients: CrmClient[],
  consents: Map<string, ConsentByChannel>,
  suppressions: Set<string>,
  channel: CrmChannel,
  filter: SegmentFilter,
  now: Date,
  timeZone: string,
  country: string
): { recipients: Recipient[]; counts: AudienceCounts } {
  const nowMonth = Number(localDateString(now, timeZone).slice(5, 7));
  const excluded: AudienceCounts["excluded"] = { no_address: 0, no_consent: 0, withdrawn: 0, suppressed: 0, sms_destination: 0, turkey: 0 };
  const recipients: Recipient[] = [];
  const seen = new Set<string>();
  let matched = 0;
  for (const client of clients) {
    if (!matchesSegment(client.stats, filter, now.getTime(), nowMonth)) continue;
    matched += 1;
    const address = channelAddress(channel, client, country);
    const verdict = marketability({
      channel,
      address,
      consent: consents.get(client.id)?.[channel],
      suppressed: address ? suppressions.has(`${channel}:${address}`) : false,
    });
    if (!verdict.ok) {
      if (verdict.reason === "sms_destination" && smsExclusionReason(address) === "turkey") excluded.turkey += 1;
      else excluded[verdict.reason] += 1;
      continue;
    }
    if (seen.has(address)) continue;
    seen.add(address);
    recipients.push({ clientId: client.id, address, firstName: firstNameOf(client.name) });
  }
  return { recipients, counts: { matched, marketable: recipients.length, excluded } };
}

export async function buildAudience(business: CrmBusiness, channel: CrmChannel, filter: SegmentFilter, admin: AdminClient = getSupabaseAdmin()) {
  const [clients, consents, suppressions] = await Promise.all([
    loadCrmClients(business.id, business.country, admin),
    loadConsents(business.id, admin),
    loadSuppressions(business.id, admin),
  ]);
  return computeAudience(clients, consents, suppressions, channel, filter, new Date(), business.timeZone, business.country);
}

// ---------------------------------------------------------------------------
// Consent writes (always with an audit event)
// ---------------------------------------------------------------------------
export async function recordConsent(
  params: {
    businessId: string;
    clientId: string;
    channel: CrmChannel;
    granted: boolean;
    source: ConsentSource;
    address: string;
    actor: string;
    detail?: Record<string, unknown>;
  },
  admin: AdminClient = getSupabaseAdmin()
): Promise<void> {
  const now = new Date().toISOString();
  await admin.sql(
    `insert into public.crm_consents (client_id, channel, business_id, status, source, granted_at, withdrawn_at, updated_at)
     values ($1::uuid, $2, $3::uuid, $4, $5, case when $4 = 'granted' then $6::timestamptz end, case when $4 = 'withdrawn' then $6::timestamptz end, $6::timestamptz)
     on conflict (client_id, channel) do update set
       status = excluded.status,
       source = excluded.source,
       granted_at = case when excluded.status = 'granted' then excluded.granted_at else public.crm_consents.granted_at end,
       withdrawn_at = case when excluded.status = 'withdrawn' then excluded.withdrawn_at else null end,
       updated_at = excluded.updated_at`,
    [params.clientId, params.channel, params.businessId, params.granted ? "granted" : "withdrawn", params.source, now]
  );
  await admin.sql(
    `insert into public.crm_consent_events (business_id, client_id, channel, action, source, address, actor, detail)
     values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      params.businessId,
      params.clientId,
      params.channel,
      params.granted ? "granted" : params.source === "unsubscribe_link" || params.source === "sms_optout" ? "unsubscribed" : "withdrawn",
      params.source,
      params.address || null,
      params.actor,
      JSON.stringify(params.detail ?? {}),
    ]
  );
}

export async function addSuppression(
  businessId: string | null,
  channel: CrmChannel,
  address: string,
  reason: "unsubscribe" | "sms_optout" | "hard_bounce" | "complaint",
  admin: AdminClient = getSupabaseAdmin()
): Promise<void> {
  if (!address) return;
  await admin.sql(
    `insert into public.crm_suppressions (business_id, channel, address, reason) values ($1::uuid, $2, $3, $4) on conflict do nothing`,
    [businessId, channel, address, reason]
  );
}

/**
 * A client opting out (email link, SMS link, complaint). Honoured at once:
 * consent withdrawn, address suppressed for this business, and every message
 * still waiting to go to them is skipped and refunded.
 */
export async function optOutClient(
  clientId: string,
  channel: CrmChannel,
  source: "unsubscribe_link" | "sms_optout" | "complaint",
  admin: AdminClient = getSupabaseAdmin()
): Promise<{ businessName: string } | null> {
  const { data: client } = await admin.from("clients").select("id, business_id, email, phone").eq("id", clientId).maybeSingle();
  if (!client) return null;
  const businessId = String(client.business_id);
  const business = await loadCrmBusiness(businessId, admin).catch(() => null);
  const address = channel === "email" ? normalizeEmail(client.email) : normalizePhone(client.phone, business?.country || "GB");
  await recordConsent({ businessId, clientId, channel, granted: false, source, address, actor: source }, admin);
  await addSuppression(businessId, channel, address, channel === "sms" ? "sms_optout" : source === "complaint" ? "complaint" : "unsubscribe", admin);
  // Anything queued for this address that has not gone yet: skip + refund.
  const skipped = await admin.sql(
    `update public.crm_messages set status = 'skipped', error = 'opted_out'
      where business_id = $1::uuid and channel = $2 and address = $3 and status in ('pending', 'queued')
      returning id`,
    [businessId, channel, address]
  );
  for (const row of skipped) await admin.rpc("crm_refund_messages", { p_campaign: null, p_message: String(row.id) });
  return { businessName: business?.name || "" };
}

// ---------------------------------------------------------------------------
// Balances
// ---------------------------------------------------------------------------
export interface CrmBalances {
  emailCredits: number;
  smsCredits: number;
  emailAllowance: number;
  emailAllowanceUsed: number;
  emailAllowanceLeft: number;
}

export async function loadBalances(business: CrmBusiness, admin: AdminClient = getSupabaseAdmin()): Promise<CrmBalances> {
  const [email, sms, used] = await Promise.all([
    admin.from("email_credit_balances").select("balance").eq("business_id", business.id).maybeSingle(),
    admin.from("sms_credit_balances").select("balance").eq("business_id", business.id).maybeSingle(),
    admin.rpc("email_allowance_used", { p_business: business.id }),
  ]);
  const usedNumber = Number(used.data ?? 0) || 0;
  return {
    emailCredits: Number(email.data?.balance ?? 0) || 0,
    smsCredits: Number(sms.data?.balance ?? 0) || 0,
    emailAllowance: business.emailAllowance,
    emailAllowanceUsed: usedNumber,
    emailAllowanceLeft: Math.max(0, business.emailAllowance - usedNumber),
  };
}

export async function addNotice(
  businessId: string,
  kind: "credits_exhausted" | "campaign_failed" | "sending_paused",
  channel: CrmChannel | null,
  detail: Record<string, unknown>,
  admin: AdminClient = getSupabaseAdmin()
): Promise<void> {
  await admin.sql(
    `insert into public.crm_notices (business_id, kind, channel, detail) values ($1::uuid, $2, $3, $4::jsonb) on conflict do nothing`,
    [businessId, kind, channel, JSON.stringify(detail)]
  );
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------
export interface MessageContent {
  channel: CrmChannel;
  locale: "en" | "tr";
  template: EmailTemplateId;
  subject: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
  image: EmailImageChoice;
}

export function imageUrlFor(business: CrmBusiness, image: EmailImageChoice): string {
  if (!business.published) return "";
  if (image === "header") return business.headerUrl;
  if (image === "logo") return business.logoUrl;
  return "";
}

export function renderEmailFor(business: CrmBusiness, content: MessageContent, recipient: { clientId: string; firstName: string }, origin = APP_ORIGIN) {
  const t = makeT(crmMessages, content.locale);
  return renderCrmEmail({
    template: content.template,
    locale: content.locale,
    subject: content.subject,
    body: content.body,
    buttonLabel: content.buttonLabel,
    buttonUrl: content.buttonUrl,
    imageUrl: imageUrlFor(business, content.image),
    branding: business.branding,
    business: {
      name: business.name,
      logoUrl: business.published ? business.logoUrl : "",
      address: business.address,
      email: business.branding.replyTo || business.ownerEmail,
      phone: business.phone,
    },
    recipient: { firstName: recipient.firstName },
    unsubscribeUrl: emailUnsubscribeUrl(origin, recipient.clientId),
    copy: {
      sentVia: t("email.footer.sentVia", { business: business.name }),
      reason: t("email.footer.reason", { business: business.name }),
      unsubscribe: t("email.footer.unsubscribe"),
      fallbackName: t("email.footer.fallbackName"),
      greeting: t("email.footer.greeting"),
    },
  });
}

export function smsTextFor(business: CrmBusiness, content: { body: string; locale: "en" | "tr" }, clientId: string, origin = APP_ORIGIN): string {
  return composeMarketingSms(content.body, business.name, smsOptOutUrl(origin, clientId), content.locale);
}

type MessageRow = { id: string; client_id: string | null; address: string; channel: CrmChannel; payload: Record<string, unknown> };

/** Takes queued messages for sending, atomically (two workers never take the same one). */
async function claimMessages(admin: AdminClient, where: { campaignId?: string; messageId?: string }, limit: number): Promise<MessageRow[]> {
  const rows = await admin.sql(
    `update public.crm_messages set status = 'sending'
      where id in (
        select id from public.crm_messages
         where status = 'queued' and ${where.campaignId ? "campaign_id = $1::uuid" : "id = $1::uuid"}
         order by created_at, id
         limit $2
         for update skip locked)
      returning id, client_id, address, channel, payload`,
    [where.campaignId || where.messageId, limit]
  );
  return rows.map((r) => ({
    id: String(r.id),
    client_id: r.client_id ? String(r.client_id) : null,
    address: String(r.address),
    channel: r.channel as CrmChannel,
    payload: (r.payload && typeof r.payload === "object" ? r.payload : {}) as Record<string, unknown>,
  }));
}

async function markMessages(admin: AdminClient, ids: string[], status: "sent" | "failed" | "skipped", error: string | null, providerIds?: (string | undefined)[]) {
  if (ids.length === 0) return;
  if (providerIds && providerIds.some(Boolean)) {
    for (let i = 0; i < ids.length; i++) {
      await admin.sql(
        `update public.crm_messages set status = $2, error = $3, provider_message_id = $4, sent_at = case when $2 = 'sent' then now() else sent_at end where id = $1::uuid`,
        [ids[i], status, error, providerIds[i] ?? null]
      );
    }
    return;
  }
  await admin.sql(
    `update public.crm_messages set status = $2, error = $3, sent_at = case when $2 = 'sent' then now() else sent_at end where id = any($1::uuid[])`,
    [ids, status, error]
  );
}

const EMAIL_BATCH = 100;
const SMS_CONCURRENCY = 8;

/**
 * Sends claimed messages for one business. Re-checks suppression just before
 * each send (an opt-out that arrived after the campaign was queued wins).
 * Never throws for a provider problem: the message is marked failed/skipped
 * and refunded by the caller.
 */
export async function deliverMessages(business: CrmBusiness, content: MessageContent, messages: MessageRow[], admin: AdminClient = getSupabaseAdmin()) {
  const [suppressions, consents] = await Promise.all([loadSuppressions(business.id, admin), loadConsents(business.id, admin)]);
  // Consent and suppression are checked AGAIN at the moment of sending: an
  // opt-out or a withdrawn consent that arrived after queueing always wins.
  const live = messages.filter(
    (m) => m.client_id && !suppressions.has(`${m.channel}:${m.address}`) && consents.get(m.client_id)?.[m.channel]?.status === "granted"
  );
  const blocked = messages.filter((m) => !live.includes(m));
  await markMessages(admin, blocked.map((m) => m.id), "skipped", "no_longer_marketable");

  if (content.channel === "email") {
    if (!isMarketingEmailConfigured()) {
      await markMessages(admin, live.map((m) => m.id), "failed", "email_not_configured");
      return;
    }
    // Quoted display name: a comma, colon or semicolon in a business name
    // ("Hair, Nails & Co") would otherwise split the From header into
    // several addresses and the whole batch is refused.
    const displayName = `${business.name.replace(/["\\<>\r\n]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) || "Turkan Abla"} via Turkan Abla`;
    const from = `"${displayName}" <${marketingFromEmail()}>`;
    const replyTo = business.branding.replyTo || business.ownerEmail || undefined;
    let resend;
    try {
      resend = marketingResend();
    } catch {
      await markMessages(admin, live.map((m) => m.id), "failed", "email_not_configured");
      return;
    }
    for (let start = 0; start < live.length; start += EMAIL_BATCH) {
      const chunk = live.slice(start, start + EMAIL_BATCH);
      const emails = chunk.map((m) => {
        const firstName = String(m.payload.firstName || "");
        const rendered = renderEmailFor(business, content, { clientId: m.client_id as string, firstName });
        const unsubscribe = emailUnsubscribeUrl(APP_ORIGIN, m.client_id as string);
        return {
          from,
          to: [m.address],
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          ...(replyTo ? { replyTo } : {}),
          headers: {
            "List-Unsubscribe": `<${unsubscribe}>`,
            // RFC 8058: mail clients POST here; GET only shows a confirm page.
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
          tags: [{ name: "crm_message", value: m.id }],
        };
      });
      try {
        const { data, error } = await resend.batch.send(emails);
        if (error) throw new Error(error.message);
        const ids = (data?.data ?? []).map((d: { id: string }) => d.id);
        await markMessages(admin, chunk.map((m) => m.id), "sent", null, chunk.map((_, i) => ids[i]));
      } catch (sendError) {
        const reason = sendError instanceof Error ? sendError.message.slice(0, 200) : "send_failed";
        console.warn("[crm] email batch failed:", reason);
        await markMessages(admin, chunk.map((m) => m.id), "failed", reason);
      }
    }
    return;
  }

  // SMS
  if (!isSmsConfigured()) {
    await markMessages(admin, live.map((m) => m.id), "failed", "sms_not_configured");
    return;
  }
  const notifyToken = process.env.INFOBIP_WEBHOOK_SECRET;
  const notifyUrl = notifyToken ? `${APP_ORIGIN}/api/webhooks/infobip?token=${encodeURIComponent(notifyToken)}` : undefined;
  const now = new Date();
  let cursor = 0;
  const worker = async () => {
    while (cursor < live.length) {
      const m = live[cursor++];
      if (isQuietHoursFor(now, m.address, business.country)) {
        // Back to the queue: the next run outside quiet hours sends it.
        await admin.sql(`update public.crm_messages set status = 'queued' where id = $1::uuid`, [m.id]);
        continue;
      }
      try {
        const text = smsTextFor(business, content, m.client_id as string);
        const result = await sendSms(m.address, text, { context: "marketing", notifyUrl });
        if (!result.sent) await markMessages(admin, [m.id], "failed", result.skipped || "not_sent");
        else if (result.testMode) await markMessages(admin, [m.id], "skipped", "sms_test_mode");
        else await markMessages(admin, [m.id], "sent", null, [result.messageId]);
      } catch (smsError) {
        await markMessages(admin, [m.id], "failed", smsError instanceof Error ? smsError.message.slice(0, 200) : "send_failed");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SMS_CONCURRENCY, live.length) }, worker));
}

export function smsTestModeActive(): boolean {
  return isSmsTestMode();
}

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------
export interface CampaignRow {
  id: string;
  business_id: string;
  channel: CrmChannel;
  name: string;
  locale: string;
  segment: SegmentFilter;
  template: EmailTemplateId;
  subject: string | null;
  body: string;
  button_label: string | null;
  button_url: string | null;
  image: EmailImageChoice;
  status: string;
  scheduled_at: string;
  cost_units: number;
}

export function contentOf(campaign: Pick<CampaignRow, "channel" | "locale" | "template" | "subject" | "body" | "button_label" | "button_url" | "image">): MessageContent {
  return {
    channel: campaign.channel,
    locale: campaign.locale === "tr" ? "tr" : "en",
    template: campaign.template,
    subject: campaign.subject || "",
    body: campaign.body,
    buttonLabel: campaign.button_label || "",
    buttonUrl: campaign.button_url || "",
    image: campaign.image,
  };
}

export type QueueResult =
  | { ok: true; recipients: number; allowance: number; credits: number }
  | { ok: false; reason: string; needed?: number; balance?: number };

/**
 * Snapshot the audience and RESERVE its cost up front (all or nothing, in one
 * database function). Called once, when the campaign is created - for "send
 * now" and for scheduled campaigns alike - so a scheduled campaign can never
 * find the money gone at send time. Whatever does not go out (opt-outs before
 * the send, provider failures, bounces) is refunded per message.
 */
export async function queueCampaign(campaign: CampaignRow, business: CrmBusiness, admin: AdminClient = getSupabaseAdmin()): Promise<QueueResult> {
  if (business.paused) return { ok: false, reason: "paused" };
  const { recipients } = await buildAudience(business, campaign.channel, campaign.segment || {}, admin);
  if (recipients.length === 0) return { ok: false, reason: "no_recipients" };
  const list = recipients.slice(0, campaign.channel === "email" ? 5000 : 2000);
  // The unique (campaign, address) index makes a retried insert harmless.
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500);
    await admin.sql(
      `insert into public.crm_messages (business_id, campaign_id, client_id, channel, address, cost_units, payload)
       select $1::uuid, $2::uuid, r.client_id, $3, r.address, $4, jsonb_build_object('firstName', r.first_name)
         from jsonb_to_recordset($5::jsonb) as r(client_id uuid, address text, first_name text)
       on conflict do nothing`,
      [business.id, campaign.id, campaign.channel, campaign.cost_units, JSON.stringify(chunk.map((r) => ({ client_id: r.clientId, address: r.address, first_name: r.firstName })))]
    );
  }
  const { data: funding, error: fundError } = await admin.rpc("crm_fund", {
    p_business: business.id,
    p_channel: campaign.channel,
    p_allowance: campaign.channel === "email" ? business.emailAllowance : 0,
    p_campaign: campaign.id,
    p_message: null,
  });
  if (fundError) throw new Error(fundError.message);
  const result = (funding ?? {}) as Record<string, unknown>;
  if (result.ok !== true) {
    await admin.sql(`delete from public.crm_messages where campaign_id = $1::uuid and status = 'pending'`, [campaign.id]);
    return { ok: false, reason: String(result.reason || "not_funded"), needed: Number(result.needed) || undefined, balance: Number(result.balance) || 0 };
  }
  return { ok: true, recipients: Number(result.messages) || list.length, allowance: Number(result.allowance) || 0, credits: Number(result.credits) || 0 };
}

/**
 * Delivers a funded campaign once it is due. Safe to call twice: the claim
 * flips 'scheduled' -> 'sending' in one conditional UPDATE, and messages are
 * claimed with FOR UPDATE SKIP LOCKED, so no message can go out twice.
 */
export async function runCampaign(campaignId: string, admin: AdminClient = getSupabaseAdmin()): Promise<{ status: string; sent?: number; failed?: number; reason?: string }> {
  const claimed = await admin.sql(
    `update public.crm_campaigns set status = 'sending', started_at = coalesce(started_at, now())
      where id = $1::uuid and status = 'scheduled' and scheduled_at <= now()
      returning *`,
    [campaignId]
  );
  let campaign = claimed[0] as unknown as CampaignRow | undefined;
  if (!campaign) {
    const resumed = await admin.sql(`select * from public.crm_campaigns where id = $1::uuid and status = 'sending'`, [campaignId]);
    campaign = resumed[0] as unknown as CampaignRow | undefined;
    if (!campaign) return { status: "not_due" };
  }
  const business = await loadCrmBusiness(campaign.business_id, admin);
  if (business.paused) {
    await admin.sql(`update public.crm_messages set status = 'skipped', error = 'paused' where campaign_id = $1::uuid and status = 'queued'`, [campaign.id]);
    await addNotice(business.id, "sending_paused", campaign.channel, { campaignId: campaign.id }, admin);
    await admin.sql(`update public.crm_campaigns set error = 'paused' where id = $1::uuid`, [campaign.id]);
    return finalizeCampaign(campaign.id, admin);
  }

  const content = contentOf(campaign);
  for (;;) {
    const batch = await claimMessages(admin, { campaignId: campaign.id }, 200);
    if (batch.length === 0) break;
    await deliverMessages(business, content, batch, admin);
    // SMS in quiet hours go back to 'queued'; stop instead of spinning - the
    // next cron run outside 21:00-08:00 carries on.
    if (content.channel === "sms" && batch.every((m) => isQuietHoursFor(new Date(), m.address, business.country))) break;
  }
  return finalizeCampaign(campaign.id, admin);
}

/** Cancels a scheduled campaign and gives back everything it reserved. */
export async function cancelCampaign(campaignId: string, businessId: string, admin: AdminClient = getSupabaseAdmin()): Promise<boolean> {
  const rows = await admin.sql(
    `update public.crm_campaigns set status = 'cancelled', finished_at = now()
      where id = $1::uuid and business_id = $2::uuid and status = 'scheduled' returning id`,
    [campaignId, businessId]
  );
  if (rows.length === 0) return false;
  await admin.sql(`update public.crm_messages set status = 'skipped', error = 'cancelled' where campaign_id = $1::uuid and status in ('pending','queued')`, [campaignId]);
  await admin.rpc("crm_refund_messages", { p_campaign: campaignId, p_message: null });
  return true;
}

/** Refunds what did not go, and closes the campaign once nothing is waiting. */
export async function finalizeCampaign(id: string, admin: AdminClient = getSupabaseAdmin()) {
  await admin.rpc("crm_refund_messages", { p_campaign: id, p_message: null });
  const rows = await admin.sql(
    `select count(*) filter (where status in ('queued','sending','pending'))::int as waiting,
            count(*) filter (where status in ('sent','delivered'))::int as sent,
            count(*) filter (where status in ('failed','bounced','skipped','complained'))::int as failed
       from public.crm_messages where campaign_id = $1::uuid`,
    [id]
  );
  const waiting = Number(rows[0]?.waiting) || 0;
  const sent = Number(rows[0]?.sent) || 0;
  const failed = Number(rows[0]?.failed) || 0;
  if (waiting > 0) return { status: "sending", sent, failed };
  const status = sent > 0 ? "sent" : "failed";
  await admin.sql(
    `update public.crm_campaigns set status = $2, finished_at = now(), error = case when $2 = 'failed' then coalesce(error, 'nothing_delivered') else error end
      where id = $1::uuid and status = 'sending'`,
    [id, status]
  );
  return { status, sent, failed };
}

/** Called by the cron: due scheduled campaigns, and 'sending' ones left by a crash or quiet hours. */
export async function runDueCampaigns(admin: AdminClient = getSupabaseAdmin(), limit = 20) {
  // A campaign left 'preparing' by a request that died mid-way: if its
  // messages were funded it goes ahead (the money is reserved), otherwise it
  // is removed. Fresh ones are left alone - their request is still working.
  await admin.sql(
    `update public.crm_campaigns c set status = 'scheduled', updated_at = now()
      where c.status = 'preparing' and c.created_at < now() - interval '15 minutes'
        and exists (select 1 from public.crm_messages m where m.campaign_id = c.id and m.status = 'queued')`,
    []
  );
  await admin.sql(
    `delete from public.crm_campaigns c
      where c.status = 'preparing' and c.created_at < now() - interval '15 minutes'
        and not exists (select 1 from public.crm_messages m where m.campaign_id = c.id and (m.funded_credits > 0 or m.funded_allowance > 0))`,
    []
  );
  const due = await admin.sql(
    `select id from public.crm_campaigns
      where (status = 'scheduled' and scheduled_at <= now())
         or (status = 'sending' and started_at < now() - interval '10 minutes')
      order by scheduled_at limit $1`,
    [limit]
  );
  const results: Record<string, unknown>[] = [];
  for (const row of due) {
    // A stuck 'sending' message (crash mid-send) goes back to the queue.
    await admin.sql(`update public.crm_messages set status = 'queued' where campaign_id = $1::uuid and status = 'sending'`, [String(row.id)]);
    try {
      results.push({ id: row.id, ...(await runCampaign(String(row.id), admin)) });
    } catch (error) {
      console.error("[crm] campaign run failed:", row.id, error);
      results.push({ id: row.id, status: "error" });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Automations
// ---------------------------------------------------------------------------
export interface AutomationRow {
  business_id: string;
  kind: AutomationKind;
  enabled: boolean;
  channel: CrmChannel;
  subject: string | null;
  body: string;
  button_label: string | null;
  button_url: string | null;
  days: number;
  locale: string;
}

/**
 * Runs one business's enabled automations once. Each due person gets ONE
 * message row with a unique idempotency key (a second run inserts nothing),
 * funded on its own; when funding fails the automation stops for the day and
 * the owner gets a dashboard notice.
 */
export async function runAutomationsFor(businessId: string, admin: AdminClient = getSupabaseAdmin(), now = new Date()) {
  const { data: rows } = await admin.from("crm_automations").select("*").eq("business_id", businessId).eq("enabled", true);
  const automations = (rows ?? []) as AutomationRow[];
  if (automations.length === 0) return { sent: 0 };
  const business = await loadCrmBusiness(businessId, admin);
  if (business.paused) return { sent: 0, paused: true };
  const [clients, consents, suppressions] = await Promise.all([
    loadCrmClients(businessId, business.country, admin),
    loadConsents(businessId, admin),
    loadSuppressions(businessId, admin),
  ]);
  const today = localDateString(now, business.timeZone);
  let sent = 0;

  for (const automation of automations) {
    const channel = automation.channel;
    const content: MessageContent = {
      channel,
      locale: automation.locale === "tr" ? "tr" : "en",
      template: "classic",
      subject: automation.subject || "",
      body: automation.body,
      buttonLabel: automation.button_label || "",
      buttonUrl: automation.button_url || "",
      image: "none",
    };
    if (!content.body.trim() || (channel === "email" && !content.subject.trim())) continue;
    const costUnits = channel === "sms" ? Math.max(1, smsSegments(smsTextFor(business, content, "00000000-0000-4000-8000-000000000000")).segments) : 1;
    if (costUnits > MAX_SMS_SEGMENTS) continue; // saved before the cap, or the business name grew: never overspend silently
    let count = 0;
    let stopped = false;

    for (const client of clients) {
      if (count >= AUTOMATION_MAX_PER_RUN || stopped) break;
      let key: string | null = null;
      if (automation.kind === "birthday") {
        const year = birthdayDueYear(client.stats.birthday, today);
        if (year) key = birthdayKey(client.id, year);
      } else if (automation.kind === "winback") {
        if (client.stats.lastVisitMs !== null && winbackDue(client.stats.lastVisitMs, client.hasUpcoming, automation.days, now.getTime())) {
          key = winbackKey(client.id, client.stats.lastVisitMs);
        }
      } else if (automation.kind === "review_request") {
        const visit = client.completed.filter((v) => reviewDue(v.endMs, automation.days, now.getTime())).sort((a, b) => b.endMs - a.endMs)[0];
        if (visit) key = reviewKey(visit.bookingId);
      }
      if (!key) continue;

      const address = channelAddress(channel, client, business.country);
      const verdict = marketability({ channel, address, consent: consents.get(client.id)?.[channel], suppressed: address ? suppressions.has(`${channel}:${address}`) : false });
      if (!verdict.ok) continue;
      if (channel === "sms" && isQuietHoursFor(now, address, business.country)) continue;

      const inserted = await admin.sql(
        `insert into public.crm_messages (business_id, automation_kind, idempotency_key, client_id, channel, address, cost_units, payload)
         values ($1::uuid, $2, $3, $4::uuid, $5, $6, $7, jsonb_build_object('firstName', $8::text))
         on conflict (business_id, idempotency_key) where idempotency_key is not null do nothing
         returning id`,
        [businessId, automation.kind, key, client.id, channel, address, costUnits, firstNameOf(client.name)]
      );
      if (inserted.length === 0) continue; // already sent (or being sent) for this occasion
      const messageId = String(inserted[0].id);
      const { data: funding } = await admin.rpc("crm_fund", {
        p_business: businessId,
        p_channel: channel,
        p_allowance: channel === "email" ? business.emailAllowance : 0,
        p_campaign: null,
        p_message: messageId,
      });
      const result = (funding ?? {}) as Record<string, unknown>;
      if (result.ok !== true) {
        // Not funded: release the key so tomorrow's run (after a top-up) can try again.
        await admin.sql(`delete from public.crm_messages where id = $1::uuid and status = 'pending'`, [messageId]);
        await addNotice(businessId, "credits_exhausted", channel, { automation: automation.kind }, admin);
        await admin.sql(`update public.crm_automations set paused_reason = 'no_credits', last_run_at = now() where business_id = $1::uuid and kind = $2`, [businessId, automation.kind]);
        stopped = true;
        break;
      }
      const claimed = await claimMessages(admin, { messageId }, 1);
      if (claimed.length) await deliverMessages(business, content, claimed, admin);
      await admin.rpc("crm_refund_messages", { p_campaign: null, p_message: messageId });
      count += 1;
    }
    sent += count;
    if (!stopped) {
      await admin.sql(`update public.crm_automations set paused_reason = null, last_run_at = now() where business_id = $1::uuid and kind = $2`, [businessId, automation.kind]);
    }
  }
  return { sent };
}

export async function runAllAutomations(admin: AdminClient = getSupabaseAdmin()) {
  const rows = await admin.sql(`select distinct business_id from public.crm_automations where enabled limit 2000`, []);
  const results: Record<string, unknown>[] = [];
  for (const row of rows) {
    try {
      results.push({ businessId: row.business_id, ...(await runAutomationsFor(String(row.business_id), admin)) });
    } catch (error) {
      console.error("[crm] automations failed:", row.business_id, error);
      results.push({ businessId: row.business_id, error: true });
    }
  }
  return results;
}

/** Owner-visible campaign history with the counts the provider reported. */
export async function campaignHistory(businessId: string, admin: AdminClient = getSupabaseAdmin()) {
  return admin.sql(
    `select c.id, c.channel, c.name, c.subject, c.status, c.scheduled_at, c.started_at, c.finished_at, c.error, c.cost_units, c.created_at,
            count(m.id)::int as recipients,
            count(m.id) filter (where m.status in ('sent','delivered'))::int as sent,
            count(m.id) filter (where m.status = 'delivered')::int as delivered,
            count(m.id) filter (where m.opened_at is not null)::int as opened,
            count(m.id) filter (where m.clicked_at is not null)::int as clicked,
            count(m.id) filter (where m.status in ('failed','bounced','skipped','complained'))::int as failed,
            coalesce(sum(m.funded_credits) filter (where m.refunded_at is null), 0)::int as credits_spent,
            coalesce(sum(m.funded_allowance) filter (where m.refunded_at is null), 0)::int as allowance_spent
       from public.crm_campaigns c
       left join public.crm_messages m on m.campaign_id = c.id
      where c.business_id = $1::uuid and c.status <> 'preparing'
      group by c.id
      order by c.created_at desc
      limit 50`,
    [businessId]
  );
}
