import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * Server-side granting of the paid SEARCH subscription, stored on
 * `public.businesses.extra` (`searchBoost` key) - the same record
 * /api/boost/placement reads for the dashboard panel and /api/businesses reads
 * for the public listing, so a paid boost appears everywhere at once.
 *
 * Every write goes through the service role. There is deliberately no client
 * write path: 0003 dropped the businesses owner-write policy, so a business
 * cannot promote itself for free from the browser.
 *
 * (Offer boosts live in offersServer.ts. The homepage/category placement
 * SLOTS moved to `public.placement_slots` + placementSlotsServer.ts in 0020 -
 * the old `extra.placements` blob is dead, backfilled into that table.)
 */

interface SearchBoostState {
  active?: boolean;
  interval?: "week" | "month";
  subscriptionId?: string;
  currentPeriodEnd?: number;
  startedAt?: number;
}

async function readBusinessExtra(businessId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select("extra")
    .eq("id", businessId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return (data.extra && typeof data.extra === "object" ? data.extra : {}) as Record<string, unknown>;
}

async function writeBusinessExtra(businessId: string, extra: Record<string, unknown>): Promise<void> {
  const { error } = await getSupabaseAdmin().from("businesses").update({ extra }).eq("id", businessId);
  if (error) throw new Error(error.message);
}

/** Activates or renews a business's paid search placement. */
export async function activateSearchBoost(params: {
  businessId: string;
  interval: "week" | "month";
  subscriptionId: string;
  currentPeriodEnd: number;
}): Promise<void> {
  const extra = await readBusinessExtra(params.businessId);
  if (extra === null) throw new Error("Business no longer exists.");
  await writeBusinessExtra(params.businessId, {
    ...extra,
    searchBoost: {
      active: true,
      interval: params.interval,
      subscriptionId: params.subscriptionId,
      currentPeriodEnd: params.currentPeriodEnd,
      startedAt: Date.now(),
    },
  });
}

/** The business row currently holding the given search subscription, if any. */
async function findBySearchSubscription(subscriptionId: string): Promise<{ id: string; extra: Record<string, unknown> } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("businesses")
    .select("id, extra")
    .eq("extra->searchBoost->>subscriptionId", subscriptionId)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return { id: data.id as string, extra: (data.extra && typeof data.extra === "object" ? data.extra : {}) as Record<string, unknown> };
}

/** Extends the paid period after a successful renewal invoice. */
export async function renewSearchBoost(subscriptionId: string, currentPeriodEnd: number): Promise<void> {
  const match = await findBySearchSubscription(subscriptionId);
  if (!match) return;
  const boost = (match.extra.searchBoost ?? {}) as SearchBoostState;
  await writeBusinessExtra(match.id, {
    ...match.extra,
    searchBoost: { ...boost, active: true, currentPeriodEnd },
  });
}

/** Ends paid placement when the subscription is cancelled or payment fails. */
export async function deactivateSearchBoost(subscriptionId: string): Promise<void> {
  const match = await findBySearchSubscription(subscriptionId);
  if (!match) return;
  const boost = (match.extra.searchBoost ?? {}) as SearchBoostState;
  await writeBusinessExtra(match.id, {
    ...match.extra,
    searchBoost: { ...boost, active: false },
  });
}

/** True when a business's `extra` currently holds paid search placement. */
export function hasActiveSearchBoost(extra: Record<string, unknown> | null | undefined): boolean {
  const boost = extra?.searchBoost as SearchBoostState | undefined;
  return boost?.active === true && Number(boost.currentPeriodEnd || 0) > Date.now();
}
