// No top-level runtime imports on purpose: the pure evaluate*/mapping helpers
// are imported by tests/promotions.test.mjs under node --test, which can
// resolve neither the "@/" alias nor extensionless relative TS imports. The
// Supabase client is loaded lazily inside the data functions (never executed
// by the tests), and the two tiny pure helpers are local.
const getAdmin = async () => (await import("@/lib/supabaseAdmin")).getSupabaseAdmin();

/** Same shape the promotion codes have always used (see lib/checkout.ts):
 * percentage value = 0-100, fixed value = minor units. */
function discountFor(promotion: { type: "percentage" | "fixed"; value: number }, subtotalMinor: number): number {
  return promotion.type === "percentage"
    ? Math.floor((subtotalMinor * Math.min(100, Math.max(0, promotion.value))) / 100)
    : Math.max(0, Math.floor(promotion.value));
}

/**
 * Discount codes, backed by `public.promotions` + `public.promotion_redemptions`
 * (tables from 0001, scoping columns + counter RPCs from 0012).
 *
 * Ported from Firestore `users/{uid}/promotions`. Scoping model (owner
 * decisions 2026-07-29):
 *   - eligibleProductIds : empty = every product     (existed, had no UI)
 *   - eligibleServiceIds : empty = every service     (new - bookings)
 *   - excludedStaffIds   : EXCLUDE list - the code works with every staff
 *     member except these, so one stylist can opt out of discounts.
 *
 * `value` semantics are unchanged from the Firestore era: percentage codes
 * store 0-100, fixed codes store MINOR units (pence). The UI converts for
 * display exactly once - see DiscountsManager.
 *
 * Counter changes (reserve/release/redeem) go through the SECURITY DEFINER
 * RPCs from 0012, which lock the promotion row - two concurrent checkouts can
 * never oversell a maximum_uses code. This module is imported by API routes
 * only (service role); the pure evaluate* helpers are also used by tests.
 */

export interface PromotionRow {
  id: string;
  business_id: string;
  code: string;
  type: string;
  value: number;
  minimum_spend_minor: number;
  expires_at: number | null;
  maximum_uses: number | null;
  per_customer_limit: number | null;
  status: string;
  eligible_product_ids: unknown;
  eligible_service_ids?: unknown;
  excluded_staff_ids?: unknown;
  used_count: number;
  reserved_count: number;
  extra: Record<string, unknown> | null;
  created_at?: string;
}

export interface PromotionDto {
  id: string;
  businessId: string;
  code: string;
  type: "percentage" | "fixed";
  /** Percent (0-100) for percentage codes, MINOR units for fixed codes. */
  value: number;
  minimumSpendMinor: number;
  expiresAt: number | null;
  maximumUses: number | null;
  perCustomerLimit: number | null;
  status: "active" | "paused" | "expired";
  eligibleProductIds: string[];
  eligibleServiceIds: string[];
  excludedStaffIds: string[];
  usedCount: number;
  reservedCount: number;
}

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 200) : [];

export function rowToPromotion(row: PromotionRow): PromotionDto {
  return {
    id: row.id,
    businessId: row.business_id,
    code: row.code,
    type: row.type === "fixed" ? "fixed" : "percentage",
    value: Math.max(0, Math.floor(Number(row.value) || 0)),
    minimumSpendMinor: Math.max(0, Math.floor(Number(row.minimum_spend_minor) || 0)),
    expiresAt: row.expires_at ? Number(row.expires_at) : null,
    maximumUses: row.maximum_uses ? Number(row.maximum_uses) : null,
    perCustomerLimit: row.per_customer_limit ? Number(row.per_customer_limit) : null,
    status: (["active", "paused", "expired"].includes(row.status) ? row.status : "active") as PromotionDto["status"],
    eligibleProductIds: ids(row.eligible_product_ids),
    eligibleServiceIds: ids(row.eligible_service_ids),
    excludedStaffIds: ids(row.excluded_staff_ids),
    usedCount: Number(row.used_count) || 0,
    reservedCount: Number(row.reserved_count) || 0,
  };
}

/** Validates and clamps a client payload into an insert/update row. */
export function promotionInputToRow(body: Record<string, unknown>, businessId: string) {
  const code = String(body.code || "").trim().slice(0, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  return {
    business_id: businessId,
    code,
    type: body.type === "fixed" ? "fixed" : "percentage",
    value: Math.max(0, Math.floor(Number(body.value) || 0)),
    minimum_spend_minor: Math.max(0, Math.floor(Number(body.minimumSpendMinor) || 0)),
    expires_at: body.expiresAt ? Number(body.expiresAt) : null,
    maximum_uses: body.maximumUses ? Math.max(1, Math.floor(Number(body.maximumUses))) : null,
    per_customer_limit: body.perCustomerLimit ? Math.max(1, Math.floor(Number(body.perCustomerLimit))) : null,
    status: ["active", "paused", "expired"].includes(String(body.status)) ? String(body.status) : "active",
    eligible_product_ids: ids(body.eligibleProductIds),
    eligible_service_ids: ids(body.eligibleServiceIds),
    excluded_staff_ids: ids(body.excludedStaffIds),
  };
}

// ---------------------------------------------------------------------------
// Pure evaluation - shared by product checkout and bookings, unit-tested.
// ---------------------------------------------------------------------------

/**
 * `code` says why in a way a screen can translate (r54 E13: the booking
 * dialog previews a code in the reader's language); `reason` stays the
 * English sentence older callers return.
 */
export type PromotionRefusal = "unavailable" | "service" | "staff" | "minimum" | "scope";
/** The api.ts message key for a refusal (translated for the reader). */
export function promotionRefusalKey(code: PromotionRefusal):
  "bookings.promotionUnavailable" | "bookings.promotionService" | "bookings.promotionStaff" | "bookings.promotionMinimum" | "bookings.promotionInvalid" {
  switch (code) {
    case "unavailable": return "bookings.promotionUnavailable";
    case "service": return "bookings.promotionService";
    case "staff": return "bookings.promotionStaff";
    case "minimum": return "bookings.promotionMinimum";
    default: return "bookings.promotionInvalid";
  }
}

export type PromotionVerdict = { ok: true; discountMinor: number } | { ok: false; reason: string; code: PromotionRefusal };

/** Availability checks that apply everywhere (not context-specific). */
export function promotionUnavailableReason(promotion: PromotionDto, now = Date.now()): string | null {
  if (promotion.status !== "active") return "This promotion is expired, paused, or fully used.";
  if (promotion.expiresAt && promotion.expiresAt <= now) return "This promotion is expired, paused, or fully used.";
  if (promotion.maximumUses && promotion.usedCount + promotion.reservedCount >= promotion.maximumUses) {
    return "This promotion is expired, paused, or fully used.";
  }
  return null;
}

export function evaluatePromotionForBasket(
  promotion: PromotionDto,
  items: Array<{ productId: string; kind?: string; totalMinor: number }>,
  now = Date.now()
): PromotionVerdict {
  const unavailable = promotionUnavailableReason(promotion, now);
  if (unavailable) return { ok: false, reason: unavailable, code: "unavailable" };

  // Gift-card lines can never be discounted - that would mint money.
  const discountable = items.filter((item) => item.kind !== "gift_card");
  const eligibleSubtotal = discountable.reduce((sum, item) => sum + item.totalMinor, 0);
  if (eligibleSubtotal < promotion.minimumSpendMinor) {
    return { ok: false, reason: "This basket does not meet the promotion minimum spend.", code: "minimum" };
  }
  const scoped = promotion.eligibleProductIds.length
    ? discountable.filter((item) => promotion.eligibleProductIds.includes(item.productId))
    : discountable;
  const promotionSubtotal = scoped.reduce((sum, item) => sum + item.totalMinor, 0);
  if (promotion.eligibleProductIds.length && promotionSubtotal === 0) {
    return { ok: false, reason: "This code doesn't apply to anything in your basket.", code: "scope" };
  }
  return { ok: true, discountMinor: discountFor(promotion, promotionSubtotal) };
}

export function evaluatePromotionForBooking(
  promotion: PromotionDto,
  booking: { serviceId: string; staffId?: string | null; priceMinor: number },
  now = Date.now()
): PromotionVerdict {
  const unavailable = promotionUnavailableReason(promotion, now);
  if (unavailable) return { ok: false, reason: unavailable, code: "unavailable" };

  if (promotion.eligibleServiceIds.length && !promotion.eligibleServiceIds.includes(booking.serviceId)) {
    return { ok: false, reason: "This code doesn't apply to that service.", code: "service" };
  }
  // Exclude list: the code works with everyone EXCEPT these staff members.
  if (booking.staffId && promotion.excludedStaffIds.includes(booking.staffId)) {
    return { ok: false, reason: "This code can't be used with that team member.", code: "staff" };
  }
  if (booking.priceMinor < promotion.minimumSpendMinor) {
    return { ok: false, reason: "This booking does not meet the promotion minimum spend.", code: "minimum" };
  }
  const discountMinor = Math.min(booking.priceMinor, discountFor(promotion, booking.priceMinor));
  return { ok: true, discountMinor };
}

// ---------------------------------------------------------------------------
// Service-role data access.
// ---------------------------------------------------------------------------

export async function listPromotions(businessId: string): Promise<PromotionDto[]> {
  const { data, error } = await (await getAdmin())
    .from("promotions")
    .select("*")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as PromotionRow[]).map(rowToPromotion);
}

export async function findPromotionByCode(businessId: string, rawCode: string): Promise<PromotionDto | null> {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return null;
  const { data, error } = await (await getAdmin())
    .from("promotions")
    .select("*")
    .eq("business_id", businessId)
    .eq("code", code)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToPromotion(data as PromotionRow) : null;
}

/** Throws when the customer has exhausted their personal allowance. */
export async function assertPerCustomerLimit(promotion: PromotionDto, customerId: string): Promise<void> {
  if (!promotion.perCustomerLimit) return;
  const { count, error } = await (await getAdmin())
    .from("promotion_redemptions")
    .select("id", { count: "exact", head: true })
    .eq("promotion_id", promotion.id)
    .eq("customer_id", customerId);
  if (error) throw new Error(error.message);
  if ((count ?? 0) >= promotion.perCustomerLimit) {
    throw new Error("You have already used this promotion the maximum number of times.");
  }
}

/** Atomic capacity hold; false when the code just ran out. */
export async function reservePromotion(promotionId: string): Promise<boolean> {
  const { data, error } = await (await getAdmin()).rpc("reserve_promotion", { p_promotion: promotionId });
  if (error) throw new Error(error.message);
  return data === true;
}

export async function releasePromotion(promotionId: string): Promise<void> {
  const { error } = await (await getAdmin()).rpc("release_promotion", { p_promotion: promotionId });
  if (error) console.error("release_promotion failed:", error.message);
}

/** Burns a use and records the redemption. false = raced out of capacity. */
export async function redeemPromotion(params: {
  promotionId: string;
  customerId?: string | null;
  orderId?: string | null;
  bookingId?: string | null;
  fromReservation?: boolean;
}): Promise<boolean> {
  const { data, error } = await (await getAdmin()).rpc("redeem_promotion", {
    p_promotion: params.promotionId,
    p_customer: params.customerId ?? null,
    p_order: params.orderId ?? null,
    p_booking: params.bookingId ?? null,
    p_from_reservation: params.fromReservation === true,
  });
  if (error) throw new Error(error.message);
  return data === true;
}

export type PromotionHoldResult = "ok" | "unavailable" | "customer_limit";

/**
 * Capacity hold PLUS the per-customer limit, decided under the promotion's
 * row lock (reserve_promotion_for_customer, migration 0066 - M1). The hold
 * is keyed on `ref` (the booking or order id), so parallel unpaid bookings
 * or checkouts with a one-per-customer code cannot all pass.
 *
 * Before 0066 the function does not exist: falls back to the old
 * count-then-reserve (not atomic, but the same rule).
 */
export async function reservePromotionForCustomer(
  promotion: PromotionDto,
  customerId: string,
  ref: string
): Promise<PromotionHoldResult> {
  const admin = await getAdmin();
  const { data, error } = await admin.rpc("reserve_promotion_for_customer", {
    p_promotion: promotion.id,
    p_customer: customerId,
    p_ref: ref,
  });
  if (!error) return data === "ok" || data === "customer_limit" ? data : "unavailable";
  if (error.code !== "PGRST202") throw new Error(error.message);
  try {
    await assertPerCustomerLimit(promotion, customerId);
  } catch {
    return "customer_limit";
  }
  return (await reservePromotion(promotion.id)) ? "ok" : "unavailable";
}

/** Gives back a hold taken by reservePromotionForCustomer (the booking was not made). */
export async function releasePromotionHold(promotionId: string, ref: string): Promise<void> {
  const { error } = await (await getAdmin()).rpc("release_promotion_hold", { p_promotion: promotionId, p_ref: ref });
  if (!error) return;
  if (error.code === "PGRST202") return releasePromotion(promotionId);
  console.error("release_promotion_hold failed:", error.message);
}
