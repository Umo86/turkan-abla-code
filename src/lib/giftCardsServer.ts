import "server-only";

import React from "react";
import { createHash, randomBytes } from "node:crypto";
import { LifecycleEmail } from "@/emails/LifecycleEmail";
import { giftCardEmailContent } from "@/emails/giftCardEmail";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { isUuid, rowToGiftCard } from "@/lib/commerceRows";
import { currencyForCountry } from "@/lib/markets";
import { businessPath } from "@/lib/businessPath";
import { DEFAULT_LOCALE, toLocale, type Locale } from "@/lib/i18n/config";
import {
  GIFT_CARD_VALID_DAYS,
  spendableMinor,
  formatGiftCardCode,
  giftCardVerdict,
  maskGiftCardCode,
  normalizeGiftCardCode,
  type GiftCardRefusal,
} from "@/lib/giftCards";

/**
 * Gift cards a BUSINESS issues by hand, in-person redemption, and the emails
 * that carry a code. The pure rules are in giftCards.ts.
 *
 * Every balance change is ONE conditional UPDATE (no read-then-write), so two
 * tills taking the same card at the same moment can never both spend it: the
 * second UPDATE finds the balance too low and changes nothing.
 */

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com";
const DAY_MS = 24 * 60 * 60 * 1000;

export function mintGiftCardCode(): { code: string; codeHash: string; maskedCode: string } {
  const code = randomBytes(8).toString("hex").toUpperCase();
  return { code, codeHash: hashGiftCardCode(code), maskedCode: maskGiftCardCode(code) };
}

export function hashGiftCardCode(code: string): string {
  return createHash("sha256").update(normalizeGiftCardCode(code)).digest("hex");
}

type BusinessInfo = { id: string; name: string; slug: string | null; currency: string; locale: Locale };

async function loadBusiness(businessId: string): Promise<BusinessInfo | null> {
  if (!isUuid(businessId)) return null;
  const { data } = await getSupabaseAdmin()
    .from("businesses")
    .select("id, business_name, company_name, slug, matching_profile, settings")
    .eq("id", businessId)
    .maybeSingle();
  if (!data) return null;
  const matching = (data.matching_profile && typeof data.matching_profile === "object" ? data.matching_profile : {}) as Record<string, unknown>;
  const settings = (data.settings && typeof data.settings === "object" ? data.settings : {}) as Record<string, unknown>;
  return {
    id: String(data.id),
    name: String(data.business_name || data.company_name || "Turkan Abla"),
    slug: (data.slug as string | null) ?? null,
    currency: currencyForCountry(matching.country),
    locale: toLocale(settings.locale),
  };
}

async function localeForEmail(email: string, fallback: Locale): Promise<Locale> {
  if (!email) return fallback;
  try {
    const { data } = await getSupabaseAdmin().from("profiles").select("extra").eq("email", email.toLowerCase()).maybeSingle();
    const extra = (data?.extra && typeof data.extra === "object" ? data.extra : null) as Record<string, unknown> | null;
    return extra?.locale ? toLocale(extra.locale) : fallback;
  } catch {
    return fallback;
  }
}

/** Sends one gift-card code. Best effort: returns false instead of throwing. */
export async function sendGiftCardEmail(input: {
  to: string;
  recipientName?: string;
  businessId: string;
  code: string;
  amountMinor: number;
  currency: string;
  expiresAt: number | null;
  kind: "issued" | "bought" | "gift";
  fromName?: string;
  message?: string;
  locale?: Locale;
  deliveryKey?: string;
}): Promise<boolean> {
  if (!input.to || isLocalContactVerificationBypassEnabled()) return false;
  try {
    const business = await loadBusiness(input.businessId);
    const businessName = business?.name || "Turkan Abla";
    const locale = await localeForEmail(input.to, input.locale ?? business?.locale ?? DEFAULT_LOCALE);
    const url = business ? `${APP_URL}${businessPath(business)}` : APP_URL;
    const email = giftCardEmailContent({
      locale,
      businessName,
      businessUrl: url,
      code: input.code,
      amountMinor: input.amountMinor,
      currency: input.currency,
      expiresAt: input.expiresAt,
      kind: input.kind,
      recipientName: input.recipientName,
      fromName: input.fromName,
      message: input.message,
    });
    const result = await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [input.to],
      subject: email.subject,
      react: React.createElement(LifecycleEmail, { ...email.props, seller: await (await import("./shopReceipt")).sellerIdentity(input.businessId, businessName) }),
    }, input.deliveryKey ? { idempotencyKey: input.deliveryKey } : undefined);
    return !result.error && Boolean(result.data?.id);
  } catch {
    // Never log the code itself: the card id is enough for support.
    console.error("[gift-card] delivery failed");
    return false;
  }
}

export class GiftCardIssueError extends Error {
  constructor(public readonly code: "client_not_found" | "business_not_found") {
    super(code);
    this.name = "GiftCardIssueError";
  }
}

/**
 * Issues a real gift card for a business: a random code, only its hash and
 * masked form stored. When a client is named it must be one of THIS
 * business's clients; the code is emailed to them and, if they have a
 * customer account with that address, the card shows in their account.
 */
export async function issueBusinessGiftCard(input: {
  businessId: string;
  amountMinor: number;
  clientId?: string | null;
  issuedBy: string;
}) {
  const admin = getSupabaseAdmin();
  const business = await loadBusiness(input.businessId);
  if (!business) throw new GiftCardIssueError("business_not_found");

  let recipientName = "";
  let recipientEmail = "";
  let ownerId: string | null = null;
  if (input.clientId) {
    if (!isUuid(input.clientId)) throw new GiftCardIssueError("client_not_found");
    const { data: client } = await admin
      .from("clients")
      .select("id, name, email")
      .eq("id", input.clientId)
      .eq("business_id", input.businessId)
      .maybeSingle();
    if (!client) throw new GiftCardIssueError("client_not_found");
    recipientName = String(client.name || "").slice(0, 120);
    recipientEmail = String(client.email || "").trim().toLowerCase().slice(0, 160);
    if (recipientEmail) {
      // Security S4: only an account that has PROVED this address gets the
      // card attached. An unverified (verify-later) profile may have been
      // registered with someone else's email; it would take the card, and the
      // committed card would then block the real owner's claim and clean-up.
      // Unattached, the card still reaches the client by its emailed code.
      const { data: profile } = await admin
        .from("profiles")
        .select("id, role, email_verified")
        .eq("email", recipientEmail)
        .eq("email_verified", true)
        .maybeSingle();
      if (profile && profile.role === "customer" && profile.email_verified === true) ownerId = String(profile.id);
    }
  }

  const { code, codeHash, maskedCode } = mintGiftCardCode();
  const now = Date.now();
  const expiresAt = now + GIFT_CARD_VALID_DAYS * DAY_MS;
  const { data: created, error } = await admin
    .from("gift_cards")
    .insert({
      business_id: input.businessId,
      currency: business.currency,
      code_hash: codeHash,
      masked_code: maskedCode,
      initial_balance_minor: input.amountMinor,
      balance_minor: input.amountMinor,
      reserved_minor: 0,
      status: "active",
      purchaser_id: null,
      owner_id: ownerId,
      recipient_name: recipientName,
      recipient_email: recipientEmail,
      message: "",
      order_id: null,
      expires_at: expiresAt,
      history: [{ type: "issued", amountMinor: input.amountMinor, at: now, byUserId: input.issuedBy }],
      extra: { schemaVersion: 1, issuedByBusiness: input.issuedBy, clientId: input.clientId || null },
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  const card = rowToGiftCard(created as Record<string, unknown>);

  const emailed = recipientEmail
    ? await sendGiftCardEmail({
        to: recipientEmail,
        recipientName,
        businessId: input.businessId,
        code,
        amountMinor: input.amountMinor,
        currency: business.currency,
        expiresAt,
        kind: "issued",
      })
    : false;

  return { card, code: formatGiftCardCode(code), emailed, recipientEmail };
}

export type RedeemResult =
  | { ok: true; card: ReturnType<typeof rowToGiftCard>; spentMinor: number }
  | { ok: false; reason: GiftCardRefusal; balanceMinor?: number; currency?: string };

async function explain(codeHash: string, businessId: string, amountMinor: number): Promise<RedeemResult> {
  const { data } = await getSupabaseAdmin().from("gift_cards").select("*").eq("code_hash", codeHash).maybeSingle();
  const card = data ? rowToGiftCard(data as Record<string, unknown>) : null;
  const verdict = giftCardVerdict(card, businessId, amountMinor);
  // A card of another business is "not found": never confirm it exists.
  if (!card || card.businessId !== businessId) return { ok: false, reason: "not_found" };
  return {
    ok: false,
    reason: verdict.ok ? "insufficient" : verdict.reason,
    balanceMinor: spendableMinor(card),
    currency: card.currency,
  };
}

/** Balance check at the till. Changes nothing. */
export async function checkGiftCard(businessId: string, rawCode: string): Promise<RedeemResult> {
  const codeHash = hashGiftCardCode(rawCode);
  const { data } = await getSupabaseAdmin().from("gift_cards").select("*").eq("code_hash", codeHash).maybeSingle();
  const card = data ? rowToGiftCard(data as Record<string, unknown>) : null;
  const verdict = giftCardVerdict(card, businessId, 0);
  if (!card || card.businessId !== businessId) return { ok: false, reason: "not_found" };
  if (!verdict.ok) return { ok: false, reason: verdict.reason, balanceMinor: card.balanceMinor, currency: card.currency };
  return { ok: true, card, spentMinor: 0 };
}

/**
 * Takes `amountMinor` off a card at the business, in person. One statement:
 * it only changes the row when the card is this business's, active, not
 * expired and has at least that much spendable (balance minus online holds).
 * The history entry is written in the same UPDATE, so the ledger trigger
 * (0015) sees a changed history and does not add a second entry.
 */
export async function redeemGiftCardInPerson(input: {
  businessId: string;
  code: string;
  amountMinor: number;
  actorId: string;
  requestId: string;
}): Promise<RedeemResult> {
  const codeHash = hashGiftCardCode(input.code);
  const now = Date.now();
  const rows = await getSupabaseAdmin().sql(
    `update public.gift_cards
        set balance_minor = balance_minor - $3::int,
            status = case when balance_minor - $3::int > 0 then 'active' else 'redeemed' end,
            history = coalesce(history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
              'type', 'redeemed_in_person',
              'amountMinor', $3::int,
              'balanceAfterMinor', balance_minor - $3::int,
              'byUserId', $4::text, 'requestId', $6::text,
              'at', $5::bigint))
      where code_hash = $1
        and business_id = $2::uuid
        and status = 'active'
        and (expires_at is null or expires_at > $5::bigint)
        and $3::int > 0
        and balance_minor - reserved_minor >= $3::int
        and not exists (
          select 1 from jsonb_array_elements(coalesce(history, '[]'::jsonb)) entry
          where entry->>'reason' in ('order_refund_hold', 'order_refunded', 'order_disputed')
        )
        and not (coalesce(history, '[]'::jsonb) @>
          jsonb_build_array(jsonb_build_object('requestId', $6::text)))
      returning *`,
    [codeHash, input.businessId, input.amountMinor, input.actorId, now, input.requestId],
  );
  if (rows[0]) return { ok: true, card: rowToGiftCard(rows[0]), spentMinor: input.amountMinor };
  // Return the current balance on a retry, even if the first debit used it all.
  const [prior] = await getSupabaseAdmin().sql(
    `select * from public.gift_cards where code_hash = $1 and business_id = $2::uuid
      and history @> jsonb_build_array(jsonb_build_object(
        'type', 'redeemed_in_person', 'amountMinor', $3::int,
        'byUserId', $4::text, 'requestId', $5::text))`,
    [codeHash, input.businessId, input.amountMinor, input.actorId, input.requestId],
  );
  if (prior) return { ok: true, card: rowToGiftCard(prior), spentMinor: input.amountMinor };
  return explain(codeHash, input.businessId, input.amountMinor);
}

/**
 * Emails the codes of gift cards bought in a shop order: to the recipient
 * named at checkout, otherwise to the buyer. Sent ONCE per order: the
 * claim is a conditional UPDATE on orders.extra, so the webhook and the
 * success page arriving together cannot both send.
 */
export async function emailOrderGiftCards(orderId: string, codes: string[]): Promise<void> {
  if (!isUuid(orderId) || codes.length === 0) return;
  const admin = getSupabaseAdmin();
  const claimedAt = Date.now();
  const claimed = await admin.sql(
    `update public.orders
        set extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('giftCardEmailClaimedAt', $2::bigint)
      where id = $1::uuid
        and order_status <> 'cancelled' and reservation_status = 'fulfilled'
        and (not (coalesce(extra, '{}'::jsonb) ? 'giftCardEmailClaimedAt')
          or (not (extra ? 'giftCardEmailsSent') and (extra->>'giftCardEmailClaimedAt')::bigint < $2::bigint - 600000))
      returning id, business_id, customer_id, quote, fulfillment, extra`,
    [orderId, claimedAt],
  );
  const order = claimed[0];
  if (!order) return;

  const fulfillment = (order.fulfillment && typeof order.fulfillment === "object" ? order.fulfillment : {}) as Record<string, unknown>;
  const recipient = (fulfillment.recipient && typeof fulfillment.recipient === "object" ? fulfillment.recipient : {}) as Record<string, unknown>;
  const { data: buyer } = order.customer_id
    ? await admin.from("profiles").select("display_name, email").eq("id", String(order.customer_id)).maybeSingle()
    : { data: null };
  const recipientEmail = String(recipient.email || "").trim();
  const to = recipientEmail || String(buyer?.email || "");
  const quote = (order.quote && typeof order.quote === "object" ? order.quote : {}) as Record<string, unknown>;
  const currency = String(quote.currency || "GBP");

  const { data: cards } = await admin
    .from("gift_cards")
    .select("code_hash, initial_balance_minor, expires_at, status")
    .eq("order_id", orderId);
  const byHash = new Map((cards ?? []).map((card) => [String(card.code_hash || ""), card]));

  // Persist delivery progress separately for each unit. Only the stored
  // order's codes are passed here, in stable issuance order.
  const prior = (order.extra as Record<string, unknown>)?.giftCardDelivered;
  const delivered = new Set<number>(Array.isArray(prior) ? prior : []);
  for (const [index, code] of codes.entries()) {
    if (delivered.has(index)) continue;
    const card = byHash.get(hashGiftCardCode(code));
    if (!card || card.status !== "active" || (card.expires_at != null && Number(card.expires_at) <= Date.now())) continue;
    const ok = await sendGiftCardEmail({
      deliveryKey: `gift-${orderId}-${index}`,
      to,
      recipientName: recipientEmail ? String(recipient.name || "") : String(buyer?.display_name || ""),
      businessId: String(order.business_id),
      code,
      amountMinor: Number(card?.initial_balance_minor || 0),
      currency,
      expiresAt: card?.expires_at ? Number(card.expires_at) : null,
      kind: recipientEmail ? "gift" : "bought",
      fromName: recipientEmail ? String(buyer?.display_name || "") : undefined,
      message: recipientEmail ? String(recipient.message || "") : undefined,
    });
    if (ok) {
      delivered.add(index);
      await admin.sql(
        `update public.orders set extra = extra || jsonb_build_object('giftCardDelivered', $2::jsonb)
          where id = $1::uuid and extra->>'giftCardEmailClaimedAt' = $3::text`,
        [orderId, JSON.stringify([...delivered]), String(claimedAt)],
      );
    }
  }
  await admin.sql(
    `update public.orders
        set extra = case when $2::int = $5::int
          then extra || jsonb_build_object('giftCardEmailsSent', $2::int, 'giftCardEmailedTo', $3::text)
          else extra - 'giftCardEmailClaimedAt' end
      where id = $1::uuid and extra->>'giftCardEmailClaimedAt' = $4::text`,
    [orderId, delivered.size, recipientEmail ? "recipient" : "buyer", String(claimedAt), codes.length],
  );
}
