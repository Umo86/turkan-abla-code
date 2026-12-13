import "server-only";

import type Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getStripe } from "@/lib/stripeClient";
import { placementSlotCap, type PlacementKind } from "@/lib/platformPricing";

/**
 * The paid homepage/category placement slots, backed by `public.placement_slots`
 * (migration 0020) - the same table /api/businesses reads for the public
 * listing and /gs reads for the admin view, so a paid slot appears everywhere
 * at once.
 *
 * Every write goes through the service role. There is deliberately no client
 * write path: the table has no insert/update/delete policies, so a business
 * cannot promote itself for free from the browser.
 *
 * THE CAPS ARE ENFORCED IN `claim_placement_slot`, NEVER IN TYPESCRIPT. The
 * numbers themselves (6 homepage, 4 per category) live in platformPricing.ts
 * and travel into SQL as p_cap; the advisory lock inside the function is what
 * makes two simultaneous payments for the last slot impossible to both honour.
 * Any TypeScript-side count is advisory display only.
 */

export type PlacementOutcome = "granted" | "extended" | "duplicate" | "sold_out";

/** A business's live holdings: newest expiry per surface, epoch millis. */
export interface ListingPlacement {
  homepage?: number;
  category?: { name: string; until: number };
}

/**
 * Grants (or extends) the slot a Checkout session paid for. Idempotent on the
 * session id - the webhook and the same-session confirm fallback both call it
 * and only the first takes effect. Returns "sold_out" when the hard check
 * lost the race, in which case the caller must refund via refundSoldOutSlot.
 */
export async function grantPlacementSlot(params: {
  sessionId: string;
  businessId: string;
  kind: PlacementKind;
  category?: string;
  days: number;
  amountMinor: number;
  currency: string;
}): Promise<PlacementOutcome> {
  const { data, error } = await getSupabaseAdmin().rpc("claim_placement_slot", {
    p_business: params.businessId,
    p_kind: params.kind,
    p_category: params.kind === "category" ? params.category ?? null : null,
    p_cap: placementSlotCap(params.kind),
    p_days: params.days,
    p_session: params.sessionId,
    p_amount: params.amountMinor,
    p_currency: params.currency,
  });
  if (error) throw new Error(error.message);
  const outcome = String(data);
  if (outcome !== "granted" && outcome !== "extended" && outcome !== "duplicate" && outcome !== "sold_out") {
    throw new Error(`Unexpected claim_placement_slot outcome: ${outcome}`);
  }
  return outcome;
}

/**
 * Returns the money for a payment whose slot sold out between checkout and
 * grant. The caller only reaches this on a FRESH "sold_out": the marker row
 * claim_placement_slot writes makes every retry a "duplicate", so this refund
 * cannot double-fire no matter how the webhook and confirm race.
 */
export async function refundSoldOutSlot(session: Stripe.Checkout.Session): Promise<void> {
  const paymentIntent =
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntent) {
    console.error("[placement] sold out but session has no payment_intent to refund:", session.id);
    return;
  }
  await getStripe().refunds.create({ payment_intent: paymentIntent });
  console.warn("[placement] slot sold out, refunded:", session.id);
}

/**
 * Distinct businesses currently holding the surface. Advisory display only
 * (scarcity lines, the soft sold-out check) - the authoritative count happens
 * inside claim_placement_slot, under its lock.
 */
export async function placementSlotsTaken(kind: PlacementKind, category?: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("placement_slots_taken", {
    p_kind: kind,
    p_category: kind === "category" ? category ?? null : null,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/**
 * Every business's live placements in one query, reduced to the latest expiry
 * per surface - the shape /api/businesses folds into each public listing.
 */
export async function activePlacementsForListing(): Promise<Map<string, ListingPlacement>> {
  const { data, error } = await getSupabaseAdmin()
    .from("placement_slots")
    .select("business_id, kind, category, ends_at")
    .eq("status", "active")
    .gt("ends_at", new Date().toISOString());
  if (error) throw new Error(error.message);

  const map = new Map<string, ListingPlacement>();
  for (const row of data ?? []) {
    const businessId = String(row.business_id);
    const until = Date.parse(String(row.ends_at));
    if (!Number.isFinite(until)) continue;
    const entry = map.get(businessId) ?? {};
    if (row.kind === "homepage") {
      entry.homepage = Math.max(entry.homepage ?? 0, until);
    } else if (typeof row.category === "string" && row.category) {
      if (!entry.category || until > entry.category.until) {
        entry.category = { name: row.category, until };
      }
    }
    map.set(businessId, entry);
  }
  return map;
}

/** An active slot row as the /gs admin view lists it. */
export interface ActivePlacementRow {
  businessId: string;
  businessName: string;
  kind: PlacementKind;
  category: string;
  startsAt: string;
  endsAt: string;
  amountMinor: number | null;
  currency: string;
}

/** The admin view: every live purchase with its business name, soonest-ending first. */
export async function listActivePlacements(): Promise<ActivePlacementRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("placement_slots")
    .select("business_id, kind, category, starts_at, ends_at, amount_minor, currency, businesses(business_name)")
    .eq("status", "active")
    .gt("ends_at", new Date().toISOString())
    .order("ends_at", { ascending: true });
  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => {
    const business = row.businesses as { business_name?: string | null } | { business_name?: string | null }[] | null;
    const name = Array.isArray(business) ? business[0]?.business_name : business?.business_name;
    return {
      businessId: String(row.business_id),
      businessName: String(name || ""),
      kind: row.kind === "homepage" ? "homepage" : "category",
      category: String(row.category || ""),
      startsAt: String(row.starts_at),
      endsAt: String(row.ends_at),
      amountMinor: typeof row.amount_minor === "number" ? row.amount_minor : null,
      currency: String(row.currency || "gbp"),
    };
  });
}
