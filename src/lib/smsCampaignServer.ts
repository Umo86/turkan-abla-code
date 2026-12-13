import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { hasSmsMarketingConsent } from "@/lib/marketingConsent";
import { withoutKeepConfirmPending } from "@/lib/keepConfirmGate";
import { normalizePhone } from "@/lib/crm/core";

/**
 * Audience for a business's SMS marketing campaign.
 *
 * PECR discipline: a recipient must BOTH
 *   1. be a real customer of this business (at least one non-cancelled
 *      booking they made under their own account - the same relationship test
 *      the booking-security work uses), AND
 *   2. hold a positive, recorded SMS marketing consent on their profile
 *      (hasSmsMarketingConsent - legacy pre-ticked rows are excluded), AND
 *   3. have a phone number on file.
 *
 * Clients the salon typed in by hand have no consent record and are therefore
 * never texted. Segments are computed from the business's own booking history
 * with the same thresholds the Clients tab shows (clientSegments.ts).
 */

export type SmsCampaignSegment = "all" | "new" | "loyal" | "lapsed" | "high_spender" | "birthday_soon";

export const SMS_SEGMENTS: SmsCampaignSegment[] = ["all", "new", "loyal", "lapsed", "high_spender", "birthday_soon"];

const LAPSED_DAYS = 60;
const LOYAL_VISITS = 5;
const HIGH_SPENDER_THRESHOLD_MINOR = 300 * 100;
const BIRTHDAY_WINDOW_DAYS = 30;

export interface SmsCampaignRecipient {
  customerId: string;
  phone: string;
  displayName: string;
}

interface CustomerStats {
  completed: number;
  lastCompletedMs: number;
  totalSpentMinor: number;
}

function isBirthdaySoon(day: number | null, month: number | null): boolean {
  if (!day || !month) return false;
  const now = new Date();
  const next = new Date(now.getFullYear(), month - 1, day);
  if (next < now) next.setFullYear(now.getFullYear() + 1);
  const daysUntil = Math.floor((next.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  return daysUntil <= BIRTHDAY_WINDOW_DAYS;
}

function matchesSegment(segment: SmsCampaignSegment, stats: CustomerStats, birthdaySoon: boolean): boolean {
  switch (segment) {
    case "all":
      return true;
    case "new":
      return stats.completed === 0;
    case "loyal":
      return stats.completed >= LOYAL_VISITS;
    case "lapsed":
      return stats.completed > 0 && Date.now() - stats.lastCompletedMs > LAPSED_DAYS * 24 * 60 * 60 * 1000;
    case "high_spender":
      return stats.totalSpentMinor >= HIGH_SPENDER_THRESHOLD_MINOR;
    case "birthday_soon":
      return birthdaySoon;
  }
}

export async function smsCampaignAudience(
  businessId: string,
  segment: SmsCampaignSegment
): Promise<SmsCampaignRecipient[]> {
  const admin = getSupabaseAdmin();

  // Self-made, non-cancelled bookings only: the relationship the customer
  // entered into themselves, not rows the business typed in.
  const { data: bookings, error } = await admin
    .from("bookings")
    .select("customer_id, created_by, status, start_ms, price_minor")
    .eq("business_id", businessId)
    .neq("status", "cancelled")
    .limit(5000);
  if (error) throw new Error(error.message);

  const statsByCustomer = new Map<string, CustomerStats>();
  for (const row of bookings ?? []) {
    const customerId = row.customer_id ? String(row.customer_id) : "";
    if (!customerId) continue;
    if (!row.created_by || String(row.created_by) !== customerId) continue;
    const stats = statsByCustomer.get(customerId) ?? { completed: 0, lastCompletedMs: 0, totalSpentMinor: 0 };
    if (String(row.status) === "completed") {
      stats.completed += 1;
      stats.lastCompletedMs = Math.max(stats.lastCompletedMs, Number(row.start_ms) || 0);
      stats.totalSpentMinor += Number(row.price_minor) || 0;
    }
    statsByCustomer.set(customerId, stats);
  }

  const customerIds = [...statsByCustomer.keys()];
  if (customerIds.length === 0) return [];

  const { data: profiles, error: profilesError } = await admin
    .from("profiles")
    .select("id, display_name, phone_number, birthday_day, birthday_month, extra")
    .in("id", customerIds);
  if (profilesError) throw new Error(profilesError.message);

  // A client who used the CRM opt-out link (/o/<token>) for THIS business, or
  // whose number is suppressed platform-wide, is never texted by this older
  // campaign path either - an opt-out must hold whichever tool sends.
  const suppressed = new Set(
    (
      await admin.sql(
        `select address from public.crm_suppressions where channel = 'sms' and (business_id = $1::uuid or business_id is null)`,
        [businessId]
      )
    ).map((r) => String(r.address))
  );

  const recipients: SmsCampaignRecipient[] = [];
  const seenPhones = new Set<string>();
  // "Is this you?" still unanswered: phone and consent may have been planted
  // by whoever pre-registered her address (keepConfirmGate).
  for (const profile of await withoutKeepConfirmPending(admin, profiles ?? [], (p) => p.id)) {
    const phone = String(profile.phone_number || "").trim();
    if (!phone) continue;
    if (suppressed.has(phone) || suppressed.has(normalizePhone(phone, "GB"))) continue;
    const extra = (profile.extra && typeof profile.extra === "object" ? profile.extra : {}) as Record<string, unknown>;
    if (!hasSmsMarketingConsent(extra)) continue;
    const stats = statsByCustomer.get(String(profile.id));
    if (!stats) continue;
    const birthdaySoon = isBirthdaySoon(Number(profile.birthday_day) || null, Number(profile.birthday_month) || null);
    if (!matchesSegment(segment, stats, birthdaySoon)) continue;
    if (seenPhones.has(phone)) continue;
    seenPhones.add(phone);
    recipients.push({
      customerId: String(profile.id),
      phone,
      displayName: String(profile.display_name || ""),
    });
  }
  return recipients;
}
