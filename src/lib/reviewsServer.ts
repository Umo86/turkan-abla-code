import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * Recomputes a business's rating aggregate from the reviews table, the source
 * of truth, so it can never drift - after a review is written AND after
 * reviews disappear (a customer erasing their account cascades their reviews
 * away, which otherwise left the old average standing).
 */
export async function recomputeBusinessRating(businessId: string): Promise<void> {
  if (!businessId) return;
  const db = getSupabaseAdmin();
  const { data: allRatings, error } = await db.from("reviews").select("rating").eq("business_id", businessId);
  if (error) throw new Error(error.message);
  const ratingCount = allRatings?.length ?? 0;
  const ratingSum = (allRatings ?? []).reduce((sum, r) => sum + Number(r.rating || 0), 0);
  const { error: updateError } = await db
    .from("businesses")
    .update({ rating_sum: ratingSum, rating_count: ratingCount })
    .eq("id", businessId);
  if (updateError) throw new Error(updateError.message);
}
