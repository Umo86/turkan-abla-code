import "server-only";
import type { SupportedCurrency } from "@/lib/markets";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid } from "@/lib/commerceRows";
import { OFFER_BOOST_DAYS } from "@/lib/platformPricing";
import { PLANS, canCreateOffers, clampOfferDays, isOverOfferQuota, offerQuota, type PlanId } from "@/lib/plans";
import { londonSlotMillis } from "@/lib/londonTime";
import { OFFER_MIN_PRICE, isOwnOfferImageUrl, offerUsesThisMonth, renewedExpiryMs, roundMoney } from "@/lib/offerRules";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import type { Locale } from "@/lib/i18n/config";

/**
 * All writes to public.special_offers live here, behind the service role.
 *
 * Migration 0011 removed the owner write policy on purpose, and it still
 * matters: the offer ALLOWANCE is a plan entitlement, so a client-side
 * `update({ status: 'active' })` would let a Free business publish offers it
 * does not have. The lifecycle is now:
 *
 *   createOffer()  -> refused outright on Free, or once the month's quota is
 *                     used up on Small; otherwise status 'active' immediately,
 *                     expires_at = now + the PLAN's offerMaxDays
 *   publishOffer() -> republish/extend an ended (or legacy unpaid) offer, again
 *                     for the plan's own number of days, stacked on any time
 *                     already left
 *
 * There is NO payment step: the £7 seven-day listing fee is gone, because the
 * plans already sell offers (Small: 5 a month x 7 days, Big: unlimited x 30).
 * That is also why the duration comes from the plan and not from a constant -
 * a Big business genuinely gets its 30 days.
 *
 * The £5 "Feature" boost is a DIFFERENT product and is untouched: it pins an
 * already-live offer above everybody else's.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

/** The camelCase offer shape the dashboard components already use. */
export interface OfferDto {
  id: string;
  businessId: string;
  businessName: string;
  title: string;
  description: string;
  originalPrice: number;
  discountedPrice: number;
  expiresAt: string;
  quantity: number | null;
  sold: number;
  offerType: "services" | "giftcard" | "package";
  services: { name: string; price: number }[];
  giftCardValue: number | null;
  isFlashSale: boolean;
  sessionCount: number | null;
  imageUrl: string;
  status: "pending_payment" | "active" | "archived" | "expired";
  boostedAt: number;
  boostedUntil: number;
}

export interface OfferRow {
  id: string;
  business_id: string;
  title: string;
  description: string | null;
  original_price: number;
  discounted_price: number;
  currency: string;
  offer_type: string;
  services: unknown;
  quantity: number | null;
  sold: number;
  is_flash_sale: boolean;
  session_count: number | null;
  image_url: string | null;
  status: string;
  expires_at: string | null;
  boosted_at: number | null;
  extra: Record<string, unknown> | null;
  created_at?: string;
}

const OFFER_COLUMNS =
  "id, business_id, title, description, original_price, discounted_price, currency, offer_type, services, quantity, sold, is_flash_sale, session_count, image_url, status, expires_at, boosted_at, extra, created_at";

export function rowToOffer(row: OfferRow, businessName = ""): OfferDto {
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  const services = Array.isArray(row.services)
    ? (row.services as Record<string, unknown>[]).map((s) => ({ name: String(s.name ?? ""), price: Number(s.price) || 0 }))
    : [];
  return {
    id: row.id,
    businessId: row.business_id,
    businessName: businessName || String(extra.businessName ?? ""),
    title: row.title,
    description: row.description ?? "",
    originalPrice: Number(row.original_price) || 0,
    discountedPrice: Number(row.discounted_price) || 0,
    expiresAt: row.expires_at ?? "",
    quantity: row.quantity,
    sold: row.sold ?? 0,
    offerType: row.offer_type === "giftcard" || row.offer_type === "package" ? row.offer_type : "services",
    services,
    giftCardValue: typeof extra.giftCardValue === "number" ? extra.giftCardValue : null,
    isFlashSale: row.is_flash_sale === true,
    sessionCount: row.session_count,
    imageUrl: row.image_url ?? "",
    status: (["pending_payment", "active", "archived", "expired"].includes(row.status) ? row.status : "active") as OfferDto["status"],
    boostedAt: Number(row.boosted_at) || 0,
    boostedUntil: Number(extra.boostedUntil) || 0,
  };
}

/** True when an offer row is currently within a paid boost window. */
export function isOfferBoosted(row: Pick<OfferRow, "extra">): boolean {
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  return Number(extra.boostedUntil || 0) > Date.now();
}

export interface OfferInput {
  title: string;
  description: string;
  discountedPrice: number;
  quantity: number | null;
  offerType: "services" | "giftcard" | "package";
  originalPrice: number;
  services: { name: string; price: number }[];
  giftCardValue: number | null;
  sessionCount: number | null;
  isFlashSale: boolean;
  imageUrl: string;
  /**
   * Requested run length in days. NaN when the client did not ask for one,
   * which clampOfferDays reads as "give me the plan's maximum" - the plan is
   * always the ceiling either way.
   */
  days: number;
}

/** Clamps and re-derives everything a client could lie about. */
export function sanitizeOfferInput(
  raw: Record<string, unknown>,
  locale: Locale = "en",
  businessId?: string,
  /** The business's ACTIVE services, name -> price (major units). When given,
   * every service line must be one of them and its price comes from here (N2). */
  catalogue?: Map<string, number>
): OfferInput | { error: string } {
  // The same wording the offer form shows (catalogue.ts offers.error.*).
  const t = makeT(catalogueMessages, locale);
  const title = String(raw.title ?? "").trim().slice(0, 120);
  const description = String(raw.description ?? "").trim().slice(0, 2000);
  if (!title) return { error: t("offers.error.title") };
  if (!description) return { error: t("offers.error.description") };

  const offerType = raw.offerType === "giftcard" || raw.offerType === "package" ? raw.offerType : "services";
  const services = (Array.isArray(raw.services) ? raw.services : [])
    .slice(0, 20)
    .map((s) => {
      const item = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
      return { name: String(item.name ?? "").trim().slice(0, 100), price: Math.max(0, Number(item.price) || 0) };
    })
    .filter((s) => s.name);
  if (catalogue && offerType !== "giftcard") {
    // N2: the "was" price is the business's own price for that service, never
    // a number from the request (sending 9999 used to store a fake 99% off).
    for (const line of services) {
      const price = catalogue.get(line.name);
      if (price === undefined) return { error: t("offers.error.unknownService", { service: line.name }) };
      line.price = price;
    }
  }

  const giftCardValue = offerType === "giftcard" ? Math.max(0, Number(raw.giftCardValue) || 0) : null;
  const sessionCount = offerType === "package" ? Math.min(100, Math.max(2, Math.round(Number(raw.sessionCount) || 0))) : null;

  // The real cost is always derived server-side from what is being sold.
  const originalPrice =
    offerType === "giftcard"
      ? giftCardValue ?? 0
      : offerType === "package"
        ? (services[0]?.price ?? 0) * (sessionCount ?? 0)
        : services.reduce((sum, s) => sum + s.price, 0);
  // Rounded FIRST, then checked (M7): 0.004 used to pass "above zero" and be
  // stored as 0, shown as 100% off. What is checked is what is stored.
  const discountedPrice = Math.max(0, roundMoney(raw.discountedPrice));
  const roundedOriginal = roundMoney(originalPrice);
  if (roundedOriginal <= 0) return { error: offerType === "giftcard" ? t("offers.error.giftValue") : t("offers.error.services") };
  if (discountedPrice <= 0) return { error: t("offers.error.discountedPrice") };
  if (discountedPrice < OFFER_MIN_PRICE) {
    return { error: t("offers.error.minPrice", { min: new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-GB", { minimumFractionDigits: 2 }).format(OFFER_MIN_PRICE) }) };
  }
  if (discountedPrice >= roundedOriginal) return { error: t("offers.priceTooHigh") };

  // Only a photo this business uploaded here (M6) - never a link elsewhere.
  const imageUrl = String(raw.imageUrl ?? "").trim().slice(0, 1000);
  if (imageUrl && businessId && !isOwnOfferImageUrl(imageUrl, businessId)) return { error: t("offers.error.imageUpload") };

  // Empty / omitted = no limit. Anything else must be a whole number of 1 or
  // more: 0 or -5 used to be stored as "unlimited" (round-2 L3).
  const quantityBlank = raw.quantity === undefined || raw.quantity === null || String(raw.quantity).trim() === "";
  const quantityRaw = Number(raw.quantity);
  if (!quantityBlank && (!Number.isInteger(quantityRaw) || quantityRaw < 1 || quantityRaw > 100_000)) return { error: t("offers.error.quantity") };
  const quantity = quantityBlank ? null : quantityRaw;

  return {
    title,
    description,
    discountedPrice,
    quantity,
    offerType,
    originalPrice: roundedOriginal,
    services,
    giftCardValue,
    sessionCount,
    isFlashSale: raw.isFlashSale === true,
    imageUrl,
    days: Number(raw.days),
  };
}

async function readOwnedOffer(offerId: string, businessId: string): Promise<OfferRow | null> {
  if (!isUuid(offerId)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("special_offers")
    .select(OFFER_COLUMNS)
    .eq("id", offerId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as OfferRow | null) ?? null;
}

function inputToColumns(input: OfferInput, currency: SupportedCurrency) {
  return {
    title: input.title,
    description: input.description,
    original_price: input.originalPrice,
    discounted_price: input.discountedPrice,
    currency,
    offer_type: input.offerType,
    services: input.services,
    quantity: input.quantity,
    is_flash_sale: input.isFlashSale,
    session_count: input.sessionCount,
    image_url: input.imageUrl || null,
  };
}

/** Start of the current calendar month in London, as an ISO timestamp. */
function monthStartIso(): string {
  const now = new Date();
  const start = londonSlotMillis(
    `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`,
    "00:00"
  );
  return new Date(start).toISOString();
}

/**
 * Uses of the monthly allowance since the 1st: offers created AND renewals
 * (M2 - a renewal used to be free and uncounted). Same count as the
 * database's offers_used_this_month (0066).
 */
export async function offersThisMonth(businessId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from("special_offers")
    .select("created_at, extra")
    .eq("business_id", businessId)
    .limit(2000);
  if (error) throw new Error(error.message);
  return offerUsesThisMonth((data ?? []) as Array<{ created_at?: unknown; extra?: unknown }>, Date.parse(monthStartIso()));
}

/** The business's active services, name -> price in major units (N2). */
export async function offerServiceCatalogue(businessId: string): Promise<Map<string, number>> {
  const { data, error } = await getSupabaseAdmin()
    .from("services")
    .select("name, price_minor, active")
    .eq("business_id", businessId)
    .limit(500);
  if (error) throw new Error(error.message);
  const catalogue = new Map<string, number>();
  for (const row of data ?? []) {
    if (row.active === false) continue;
    const name = String(row.name ?? "").trim().slice(0, 100);
    if (name && !catalogue.has(name)) catalogue.set(name, Number(row.price_minor || 0) / 100);
  }
  return catalogue;
}

/** True when a 0066 function is not on this database yet (PostgREST code). */
function missingFunction(error: { code?: string } | null): boolean {
  return error?.code === "PGRST202";
}

/** A refusal the route can hand straight back, already in the user's language. */
export interface OfferRefusal {
  error: string;
  status: number;
  /** Lets the dashboard show its upgrade prompt instead of a bare error. */
  planLimitReached: true;
}

export type CreateOfferResult = { offer: OfferDto } | OfferRefusal;

/**
 * Creates an offer, LIVE, if the plan allows one.
 *
 * The two rules the tiers promised and nothing enforced:
 *   - Free may not run offers at all (offersPerMonth: 0);
 *   - Small gets five per calendar month.
 * They are checked here rather than in the route because this is the only
 * function that can insert into special_offers - a check in the UI, or even in
 * one route handler, is not enforcement.
 *
 * The run length is the PLAN's (7 days on Small, 30 on Big), so a Big business
 * gets what it pays for instead of everyone getting the same week.
 */
export async function createOffer(
  businessId: string,
  input: OfferInput,
  currency: SupportedCurrency,
  plan: PlanId,
  locale: Locale
): Promise<CreateOfferResult> {
  const t = makeT(apiMessages, locale);

  if (!canCreateOffers(plan)) {
    return { error: t("offers.notOnThisPlan", { smallOffers: PLANS.small.offersPerMonth ?? 0 }), status: 403, planLimitReached: true };
  }

  const quota = offerQuota(plan);
  if (quota !== null) {
    const used = await offersThisMonth(businessId);
    if (isOverOfferQuota(plan, used)) {
      return {
        error: t("offers.monthlyQuotaReached", { limit: quota }),
        status: 409,
        planLimitReached: true,
      };
    }
  }

  const days = clampOfferDays(plan, input.days);
  const admin = getSupabaseAdmin();
  const columns = {
    ...inputToColumns(input, currency),
    expires_at: new Date(Date.now() + days * DAY_MS).toISOString(),
    extra: { ...(input.giftCardValue !== null ? { giftCardValue: input.giftCardValue } : {}) },
  };
  // Counted and created under one per-business lock (L2), so parallel
  // creates cannot pass the same "4 of 5" check.
  if (quota !== null) {
    const { data: created, error: quotaError } = await admin.rpc("create_offer_within_quota", {
      p_business: businessId,
      p_offer: columns,
      p_quota: quota,
      p_month_start_ms: Date.parse(monthStartIso()),
    });
    if (!quotaError) return { offer: rowToOffer(created as OfferRow) };
    if (/offer_quota_reached/.test(quotaError.message)) {
      return { error: t("offers.monthlyQuotaReached", { limit: quota }), status: 409, planLimitReached: true };
    }
    if (!missingFunction(quotaError)) throw new Error(quotaError.message);
  }
  const { data, error } = await admin
    .from("special_offers")
    .insert({
      business_id: businessId,
      ...inputToColumns(input, currency),
      sold: 0,
      status: "active",
      expires_at: new Date(Date.now() + days * DAY_MS).toISOString(),
      extra: { ...(input.giftCardValue !== null ? { giftCardValue: input.giftCardValue } : {}) },
    })
    .select(OFFER_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return { offer: rowToOffer(data as OfferRow) };
}

/** Edits leave the run window and the boost state alone - only content moves. */
export class OfferImageError extends Error {}
/** Not this business's offer (or gone): the route answers 404, never 500/200. */
export class OfferNotFoundError extends Error {}

export async function updateOffer(offerId: string, businessId: string, input: OfferInput, currency: SupportedCurrency): Promise<OfferDto> {
  const admin = getSupabaseAdmin();
  const existing = await readOwnedOffer(offerId, businessId);
  if (!existing) throw new OfferNotFoundError("offer_not_found");
  // M6: a NEW photo must be this business's own upload. An older offer whose
  // stored link points elsewhere can still be edited without re-uploading
  // (public pages do not show that link - see safeOfferImageUrl).
  if (input.imageUrl && input.imageUrl !== (existing.image_url ?? "") && !isOwnOfferImageUrl(input.imageUrl, businessId)) {
    throw new OfferImageError("offer_image_not_own");
  }
  const extra = (existing.extra && typeof existing.extra === "object" ? existing.extra : {}) as Record<string, unknown>;
  const { data, error } = await admin
    .from("special_offers")
    .update({
      ...inputToColumns(input, currency),
      extra: { ...extra, ...(input.giftCardValue !== null ? { giftCardValue: input.giftCardValue } : { giftCardValue: null }) },
    })
    .eq("id", offerId)
    .eq("business_id", businessId)
    .select(OFFER_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return rowToOffer(data as OfferRow);
}

export async function deleteOffer(offerId: string, businessId: string): Promise<void> {
  if (!isUuid(offerId)) throw new OfferNotFoundError("offer_not_found");
  const { data, error } = await getSupabaseAdmin().from("special_offers").delete().eq("id", offerId).eq("business_id", businessId).select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new OfferNotFoundError("offer_not_found");
}

export async function listBusinessOffers(businessId: string): Promise<OfferDto[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("special_offers")
    .select(OFFER_COLUMNS)
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as OfferRow[]).map((row) => rowToOffer(row));
}

export type PublishOfferResult = { offer: OfferDto } | OfferRefusal;

/**
 * Puts an existing offer (back) on the offers page for the plan's own number of
 * days. No charge - this is what the £7 relist/renew checkout used to do.
 *
 * Also the migration path for offers left stranded in 'pending_payment' by the
 * abolished fee: they publish from the same button, at no charge.
 *
 * Time already live is never truncated: a renewal STACKS from the current
 * expiry. The plan gate is re-checked because a business can drop to Free after
 * creating an offer, and Free runs none.
 */
export async function publishOffer(params: {
  offerId: string;
  businessId: string;
  plan: PlanId;
  locale: Locale;
  /** Optional requested length; the plan is still the ceiling. */
  days?: number;
}): Promise<PublishOfferResult> {
  const t = makeT(apiMessages, params.locale);
  if (!canCreateOffers(params.plan)) {
    return { error: t("offers.notOnThisPlan", { smallOffers: PLANS.small.offersPerMonth ?? 0 }), status: 403, planLimitReached: true };
  }

  const admin = getSupabaseAdmin();
  const offer = await readOwnedOffer(params.offerId, params.businessId);
  if (!offer) throw new Error("Offer no longer exists.");

  const days = clampOfferDays(params.plan, params.days ?? Number.NaN);
  const now = Date.now();
  const currentEnd = offer.status === "active" && offer.expires_at ? new Date(offer.expires_at).getTime() || 0 : 0;
  // M2: a live offer is topped up to at most now + the plan's days (it used
  // to stack without limit), and every renewal counts as one use of the
  // monthly allowance, like creating an offer.
  const nextEnd = renewedExpiryMs({ live: currentEnd > now, expiresAtMs: currentEnd }, days, now);
  if (nextEnd === null) return { error: t("offers.alreadyAtMax", { days }), status: 409, planLimitReached: true };
  const expiresAt = new Date(nextEnd).toISOString();
  const quota = offerQuota(params.plan);
  const monthStartMs = Date.parse(monthStartIso());

  const { data: renewed, error: renewError } = await admin.rpc("renew_offer_within_quota", {
    p_offer: params.offerId,
    p_business: params.businessId,
    p_expires_at: expiresAt,
    p_quota: quota,
    p_month_start_ms: monthStartMs,
  });
  if (!renewError) return { offer: rowToOffer(renewed as OfferRow) };
  if (/offer_quota_reached/.test(renewError.message)) {
    return { error: t("offers.monthlyQuotaReached", { limit: quota ?? 0 }), status: 409, planLimitReached: true };
  }
  if (!missingFunction(renewError)) throw new Error(renewError.message);

  // Before 0066: the same rules, not under a lock.
  if (quota !== null && isOverOfferQuota(params.plan, await offersThisMonth(params.businessId))) {
    return { error: t("offers.monthlyQuotaReached", { limit: quota }), status: 409, planLimitReached: true };
  }
  const priorExtra = (offer.extra && typeof offer.extra === "object" ? offer.extra : {}) as Record<string, unknown>;
  const renewedAtMs = [...(Array.isArray(priorExtra.renewedAtMs) ? priorExtra.renewedAtMs : []), now];
  const { data, error } = await admin
    .from("special_offers")
    .update({
      status: "active",
      expires_at: expiresAt,
      extra: { ...priorExtra, renewedAtMs },
    })
    .eq("id", params.offerId)
    .eq("business_id", params.businessId)
    .select(OFFER_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return { offer: rowToOffer(data as OfferRow) };
}

/**
 * Records a paid £5 offer boost and pins the offer to the top for
 * OFFER_BOOST_DAYS. Port of the Firestore grantOfferBoost: the unique index on
 * offer_boosts((extra->>'sessionId')) replaces the session-id-as-doc-id
 * idempotency. Returns true when this call performed the grant.
 */
export async function grantOfferBoost(params: {
  sessionId: string;
  offerId: string;
  businessId: string;
  amountMinor: number;
  currency: string;
}): Promise<boolean> {
  const admin = getSupabaseAdmin();
  const offer = await readOwnedOffer(params.offerId, params.businessId);
  if (!offer) throw new Error("Offer does not belong to the paying business.");

  const now = Date.now();
  const { error: boostError } = await admin.from("offer_boosts").insert({
    offer_id: params.offerId,
    business_id: params.businessId,
    status: "active",
    starts_at: now,
    ends_at: now + OFFER_BOOST_DAYS * DAY_MS,
    extra: { sessionId: params.sessionId, amountMinor: params.amountMinor, currency: params.currency, days: OFFER_BOOST_DAYS },
  });
  if (boostError) {
    // 23505 = the unique session index fired: a replayed webhook. Not an error.
    if ((boostError as { code?: string }).code === "23505") return false;
    throw new Error(boostError.message);
  }

  // Stack onto any remaining boost rather than truncating time already paid for.
  const extra = (offer.extra && typeof offer.extra === "object" ? offer.extra : {}) as Record<string, unknown>;
  const currentUntil = Number(extra.boostedUntil || 0);
  const from = currentUntil > now ? currentUntil : now;
  const { error } = await admin
    .from("special_offers")
    .update({
      boosted_at: now,
      extra: { ...extra, boostedUntil: from + OFFER_BOOST_DAYS * DAY_MS, boostSessionId: params.sessionId },
    })
    .eq("id", params.offerId);
  if (error) throw new Error(error.message);
  return true;
}
