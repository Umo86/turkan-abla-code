/**
 * Refer-a-salon: credit the referring business ONCE for a referred business.
 *
 * Sign-up credits the referrer when the five steps are first completed
 * (businessOnboardingServer.ts). A code typed later, in the dashboard
 * checklist's "How did you hear about us", was saved with
 * `referralRewardClaimed: false` but nothing ever credited it. This is the
 * one place that does, and it is idempotent:
 *
 *  1. the referred profile's claim is taken FIRST with a conditional update
 *     (only while extra.referralRewardClaimed is still false), so a second
 *     save or a concurrent request finds nothing to claim and credits nobody;
 *  2. then the referrer's referralsCount goes up by one;
 *  3. if no referrer has that code (or the write fails), the claim is put
 *     back to false so a later, correct code can still be credited.
 *
 * The admin client is passed in (no server-only import) so node --test can
 * drive it with a fake.
 */

type Row = { id: string; extra?: unknown };
type Result<T> = { data: T | null; error: { message: string } | null };

/** The small part of the Supabase client this uses. */
export interface ReferralAdmin {
  from(table: "profiles"): {
    select(columns: string): {
      eq(column: string, value: string): { maybeSingle(): PromiseLike<Result<Row>> };
      filter(column: string, op: "eq", value: string): { limit(n: number): PromiseLike<Result<Row[]>> };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: string): {
        filter(column: string, op: "eq", value: string): { select(columns: string): PromiseLike<Result<Row[]>> };
      } & PromiseLike<Result<unknown>>;
    };
  };
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export async function creditReferrerOnce(admin: ReferralAdmin, userId: string, referredByCode: string): Promise<boolean> {
  const code = String(referredByCode || "").trim().toUpperCase();
  if (!code) return false;
  const { data: me, error: readError } = await admin.from("profiles").select("id, extra").eq("id", userId).maybeSingle();
  if (readError || !me) return false;
  const myExtra = record(me.extra);
  if (myExtra.referralRewardClaimed !== false) return false;
  if (String(myExtra.referralCode || "").toUpperCase() === code) return false;

  // 1. Claim (conditional: only while still unclaimed).
  const { data: claimed, error: claimError } = await admin
    .from("profiles")
    .update({ extra: { ...myExtra, referralRewardClaimed: true } })
    .eq("id", userId)
    .filter("extra->>referralRewardClaimed", "eq", "false")
    .select("id");
  if (claimError || !claimed || claimed.length === 0) return false;

  const release = async () => {
    await admin.from("profiles").update({ extra: { ...myExtra, referralRewardClaimed: false } }).eq("id", userId);
  };

  // 2. Credit the referrer.
  try {
    const { data: referrers } = await admin.from("profiles").select("id, extra").filter("extra->>referralCode", "eq", code).limit(1);
    const referrer = referrers?.[0];
    if (!referrer || referrer.id === userId) { await release(); return false; }
    const refExtra = record(referrer.extra);
    const { error } = await admin.from("profiles").update({ extra: { ...refExtra, referralsCount: (Number(refExtra.referralsCount) || 0) + 1 } }).eq("id", referrer.id);
    if (error) { await release(); return false; }
    return true;
  } catch {
    await release().catch(() => undefined);
    return false;
  }
}
