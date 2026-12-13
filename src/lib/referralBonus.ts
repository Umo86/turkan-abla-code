/**
 * One-time referral bonus, paid when a referred customer's booking is marked
 * completed. Import-free so node --test can run it against a fake client.
 *
 * S5 (r55): the bonus is CLAIMED on the customer's row first (a conditional
 * update that flips extra.referralRewardClaimed from false to true); only the
 * request whose update gets a row back pays. That alone guarantees "paid at
 * most once", however many completions run at the same moment.
 *
 * R8 (r56): the old extra gate "exactly one completed booking" (count === 1)
 * is gone. When two of the customer's bookings were completed at the same
 * moment, both requests counted 2 and neither paid, and no later completion
 * could pay either. Now any completion while the flag is still false may try
 * the claim, and exactly one wins.
 */

export const REFERRAL_BONUS_POINTS = 500;

type Result<T = unknown> = { data?: T; error?: { message: string } | null; count?: number | null };
// The few query-builder calls used here (Supabase-style client).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { from: (table: string) => any; rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<Result> };

export async function awardReferralBonusOnCompletion(
  admin: Client,
  booking: { business_id: unknown; customer_id: unknown },
): Promise<"paid" | "not_referred" | "already_claimed" | "no_referrer" | "lost_claim"> {
  const customerId = booking.customer_id;
  const { data: customerRow } = (await admin
    .from("profiles")
    .select("referred_by_code, extra")
    .eq("id", customerId)
    .maybeSingle()) as Result<{ referred_by_code?: string | null; extra?: Record<string, unknown> | null } | null>;
  const customerExtra = (customerRow?.extra || {}) as Record<string, unknown>;
  if (!customerRow?.referred_by_code) return "not_referred";
  if (customerExtra.referralRewardClaimed !== false) return "already_claimed";

  // The booking being completed is itself counted, so there is at least one.
  const { count } = (await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("customer_id", customerId)
    .eq("status", "completed")) as Result;
  if (!count || count < 1) return "already_claimed";

  const { data: referrers } = (await admin
    .from("profiles")
    .select("id")
    .eq("extra->>referralCode", customerRow.referred_by_code)
    // Verify later: an unconfirmed account earns no referral reward.
    .eq("email_verified", true)
    .limit(1)) as Result<Array<{ id: string }>>;
  const referrerId = referrers?.[0]?.id;
  // Never one's own code: that would pay the same account twice.
  if (!referrerId || String(referrerId) === String(customerId)) return "no_referrer";

  // Claim FIRST. Fresh read of extra so the stamp does not overwrite newer data.
  const { data: freshCustomer } = (await admin.from("profiles").select("extra").eq("id", customerId).maybeSingle()) as Result<{ extra?: Record<string, unknown> | null } | null>;
  const freshExtra = ((freshCustomer?.extra as Record<string, unknown> | null) || {});
  const { data: claim, error: claimError } = (await admin
    .from("profiles")
    .update({ extra: { ...freshExtra, referralRewardClaimed: true } })
    .eq("id", customerId)
    .eq("extra->>referralRewardClaimed", "false")
    .select("id")) as Result<unknown[]>;
  if (claimError) throw new Error(claimError.message);
  if (!Array.isArray(claim) || claim.length === 0) return "lost_claim";

  const results = await Promise.all([
    admin.rpc("award_loyalty_points", { p_business: booking.business_id, p_customer: referrerId, p_points: REFERRAL_BONUS_POINTS, p_currency: "GBP" }),
    admin.rpc("award_loyalty_points", { p_business: booking.business_id, p_customer: customerId, p_points: REFERRAL_BONUS_POINTS, p_currency: "GBP" }),
  ]);
  const awardError = results.find((result) => result.error)?.error;
  if (awardError) {
    // Neither side paid: release the claim so a later completion can still
    // award it. (One side paid: keep it claimed - paying twice is worse.)
    if (results.every((result) => result.error)) {
      await admin
        .from("profiles")
        .update({ extra: { ...freshExtra, referralRewardClaimed: false } })
        .eq("id", customerId)
        .eq("extra->>referralRewardClaimed", "true");
    }
    throw new Error(awardError.message);
  }
  return "paid";
}
