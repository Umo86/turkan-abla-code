import "server-only";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { canUseStore } from "@/lib/plans";
import { cardChargesEnabledForRow } from "@/lib/paymentMethods";
import { withOwnCardStateFor } from "@/lib/businessStripeKeysServer";
import { readMarketingConsent } from "@/lib/marketingConsent";
import { isPublishedBusinessRow, publicHiddenReason } from "@/lib/publicDataSafety.mjs";
import { describeChecklist, type ChecklistInput, type ChecklistItem } from "@/lib/setupChecklist";

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export const SETUP_BUSINESS_COLUMNS =
  "id, business_name, company_name, slug, logo, header_image, hours, matching_profile, extra, settings, listing_status, trust_state, stripe_connect_charges_enabled, payment_methods";

export interface SetupSnapshot {
  row: Record<string, unknown>;
  input: Omit<ChecklistInput, "staffCount" | "discountCount" | "giftCardCount">;
  dismissed: string[];
}

/**
 * Everything the checklist needs about a business, read with the service
 * role. Used by GET /api/account/business-setup (the dashboard card) and by
 * POST /api/account/go-live (which re-checks every item before publishing).
 */
export async function loadSetupSnapshot(businessId: string): Promise<SetupSnapshot | null> {
  const admin = getSupabaseAdmin();
  const [{ data: baseRow, error }, { data: services }, { data: profile }] = await Promise.all([
    admin.from("businesses").select(SETUP_BUSINESS_COLUMNS).eq("id", businessId).maybeSingle(),
    admin.from("services").select("category, price_minor, active, extra").eq("business_id", businessId).eq("active", true),
    admin.from("profiles").select("extra").eq("id", businessId).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  if (!baseRow) return null;
  // Own keys from the USABLE saved keys, never the stored column (G1/G3).
  const row = await withOwnCardStateFor(businessId, baseRow);
  const extra = record(row.extra);
  const matching = record(row.matching_profile);
  const plan = await resolveBusinessPlan(businessId);
  const profileExtra = record(profile?.extra);
  return {
    row: row as Record<string, unknown>,
    dismissed: Array.isArray(record(row.settings).dismissedSetupSteps) ? (record(row.settings).dismissedSetupSteps as unknown[]).map(String) : [],
    input: {
      matching,
      extra,
      settings: record(row.settings),
      hours: row.hours,
      logo: row.logo,
      headerImage: row.header_image,
      // Only what the checklist reads (this list is sent to the owner's
      // browser): `free` is the "This service is free" flag.
      services: ((services ?? []) as { category?: unknown; price_minor?: unknown; active?: unknown; extra?: unknown }[]).map((service) => ({
        category: service.category,
        price_minor: service.price_minor,
        active: service.active,
        free: (service.extra as Record<string, unknown> | null)?.free === true,
      })),
      payoutsReady: cardChargesEnabledForRow(row),
      paymentMethods: row.payment_methods,
      storeIncluded: canUseStore(plan),
      paidPlan: plan !== "free",
      marketingAnswered: readMarketingConsent(profileExtra) !== null || Boolean(extra.marketingAnsweredAt),
    },
  };
}

/** The server's own checklist (team/discounts/gift cards count as not done here; none is needed to go live). */
export function serverChecklist(snapshot: SetupSnapshot): ChecklistItem[] {
  return describeChecklist({ ...snapshot.input, staffCount: 0, discountCount: 0, giftCardCount: 0 }, snapshot.dismissed);
}

/**
 * Is the page actually visible to the public? The SAME rule the public API
 * uses (isPublishedBusinessRow), so "your page is live" is never said of a
 * page the public site hides.
 */
export function publiclyVisible(row: Record<string, unknown>): boolean {
  return isPublishedBusinessRow(row);
}

/**
 * Why the public site hides the page, by the public API's own rule
 * (publicHiddenReason): "test" = the test-listing rule (an explicit test flag,
 * or a name starting with TEST / E2E / QA), "draft" = not live (not gone live
 * yet, or suspended), null = visible.
 */
export function hiddenReason(row: Record<string, unknown>): "test" | "draft" | null {
  const reason = publicHiddenReason(row);
  return reason === "test" ? "test" : reason ? "draft" : null;
}
