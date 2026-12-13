import { createClient } from "@/utils/supabase/client";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { publicReviewerName } from "@/lib/reviewerName";
import { publicReply } from "@/lib/reviewReplies";
import { getAppCheckHeader } from "@/lib/appCheck";

export interface Review {
  id: string;
  businessId: string;
  businessName?: string;
  /** "" on publicly read reviews - reviews_public deliberately omits account ids. */
  customerId: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: number;
  /** The business's public reply (migration 0068), or null. */
  reply: { text: string; at: number } | null;
}

function mapReview(row: Record<string, unknown>): Review {
  return {
    id: String(row.id),
    businessId: String(row.business_id),
    businessName: (row.business_name as string) ?? undefined,
    customerId: row.customer_id ? String(row.customer_id) : "",
    customerName: (row.customer_name as string) || "Customer",
    rating: Number(row.rating || 0),
    comment: (row.comment as string) || "",
    createdAt: Number(row.created_at || 0),
    reply: readReply(row),
  };
}

/** The API sends `reply: {text, at}`; a base-table row has reply_text/reply_at. */
function readReply(row: Record<string, unknown>): Review["reply"] {
  const sent = row.reply as { text?: unknown; at?: unknown } | null | undefined;
  if (sent && typeof sent === "object" && typeof sent.text === "string" && sent.text) {
    return { text: sent.text, at: Number(sent.at || 0) };
  }
  return publicReply(row);
}

/**
 * Submits the caller's review for a business. The server route verifies the
 * caller completed an appointment there and keeps the business rating aggregate
 * correct (recomputed from the reviews table, so it can't drift).
 */
export async function submitReview(params: {
  businessId: string;
  businessName?: string;
  customerId: string;
  customerName: string;
  rating: number;
  comment: string;
}): Promise<void> {
  const { businessId, rating, comment } = params;
  if (rating < 1 || rating > 5) throw new Error("Rating must be between 1 and 5.");
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Please sign in to submit a review.");
  const response = await fetch("/api/reviews", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ businessId, rating, comment }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Failed to submit review.");
}

export async function fetchReviewsForBusiness(businessId: string): Promise<Review[]> {
  // The PUBLIC read path, through our server (GET /api/reviews), which
  // shortens every reviewer name with publicReviewerName and sends no account
  // ids. Reading reviews_public from the browser put a legacy row's FULL name
  // in the response, whatever the page then rendered.
  const response = await fetch(`/api/reviews?businessId=${encodeURIComponent(businessId)}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : "Could not load reviews.");
  return (Array.isArray(data.reviews) ? data.reviews : []).map((row: Record<string, unknown>) => {
    const review = mapReview(row);
    return { ...review, customerId: "", customerName: publicReviewerName(review.customerName) || "Customer" };
  });
}

/**
 * The reviewed business reading its OWN reviews in full (customer_id included,
 * so the Clients drawer can link a review to a client record). Backed by the
 * "reviews business read" RLS policy - only rows where the caller owns the
 * business come back.
 */
export async function fetchReviewsForBusinessOwner(businessId: string): Promise<Review[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("reviews")
    .select("*")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapReview);
}

/**
 * The business panel's Reviews tab (r57): the owner's reviews, newest first,
 * the reviewer named as on the public page, with the reply. `repliesEnabled`
 * is false until migration 0068 is applied - the tab then hides the reply box.
 */
export async function fetchReviewsWithReplies(): Promise<{ reviews: Review[]; repliesEnabled: boolean }> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Please sign in again.");
  const response = await fetch("/api/business/reviews", { headers: { Authorization: `Bearer ${token}` } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : "Could not load reviews.");
  const rows = Array.isArray(data.reviews) ? data.reviews : [];
  return {
    reviews: rows.map((row: Record<string, unknown>) => ({ ...mapReview(row), customerId: "" })),
    repliesEnabled: data.repliesEnabled === true,
  };
}

/** Saves (PUT) or removes (DELETE) the owner's reply. Returns the saved reply. */
export async function saveReviewReply(reviewId: string, text: string | null): Promise<Review["reply"]> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("Please sign in again.");
  const appCheckHeaders = await getAppCheckHeader().catch(() => ({}));
  const response = await fetch("/api/business/reviews", {
    method: text === null ? "DELETE" : "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...appCheckHeaders },
    body: JSON.stringify(text === null ? { reviewId } : { reviewId, text }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : "Could not save the reply.");
  return readReply(data as Record<string, unknown>);
}

export async function fetchReviewsForCustomer(customerId: string): Promise<Review[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("reviews")
    .select("*")
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapReview);
}

export function ratingAverage(ratingSum?: number, ratingCount?: number): number | null {
  if (!ratingCount || ratingCount <= 0) return null;
  return Math.round(((ratingSum || 0) / ratingCount) * 10) / 10;
}
