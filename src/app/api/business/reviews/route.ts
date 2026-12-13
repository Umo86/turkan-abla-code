import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus, type AuthenticatedServerUser } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT, type TFunction } from "@/lib/i18n/t";
import type { Locale } from "@/lib/i18n/config";
import { apiMessages } from "@/lib/i18n/messages/api";
import { publicReviewerName } from "@/lib/reviewerName";
import { canReplyToReview, isMissingReplySchema, isReviewId, publicReply, validateReplyText } from "@/lib/reviewReplies";

/**
 * /api/business/reviews - the business panel's Reviews tab (r57, E10).
 *
 *   GET     the owner's reviews, newest first: rating, the reviewer named as
 *           on the public page (publicReviewerName), date, text and reply.
 *           No account ids. `repliesEnabled: false` until migration 0068 is
 *           applied (the tab then hides the reply box).
 *   PUT     { reviewId, text }  write or edit the one reply on a review.
 *   DELETE  { reviewId }        remove it.
 *
 * Only the business OWNER (role "business"; its user id is the business id).
 * There is no staff permission that fits (staff have their own dashboard
 * with no reviews), so staff are refused (403, "only the business owner"). A review of
 * another business, or a missing one, is the same 404. Plain text only
 * (src/lib/reviewReplies.ts), rendered as React text. Writes go through the
 * service role; RLS on public.reviews (0068) allows only the owning business.
 * Before 0068 is applied, writes answer 503 with a plain message.
 */
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

const BASE_COLUMNS = "id, business_id, customer_name, rating, comment, created_at";

type Admin = ReturnType<typeof getSupabaseAdmin>;
type T = TFunction<(typeof apiMessages)["en"]>;

class OwnerOnlyError extends Error {}

/** The business owner, or OwnerOnlyError (staff, customers, admins). */
async function requireOwner(request: Request): Promise<AuthenticatedServerUser> {
  const user = await requireServerUser(request);
  if (user.role !== "business") throw new OwnerOnlyError("owner only");
  return user;
}

function failure(error: unknown, t: T, fallback: string, locale: Locale) {
  if (error instanceof OwnerOnlyError) return json({ error: t("reviews.replyOwnerOnly") }, 403);
  return json({ error: publicErrorMessage(error, fallback, locale) }, serverErrorStatus(error));
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

function ownerRow(row: Record<string, unknown>) {
  return {
    id: String(row.id ?? ""),
    business_id: String(row.business_id ?? ""),
    customer_name: publicReviewerName(row.customer_name) || "Customer",
    rating: Number(row.rating || 0),
    comment: typeof row.comment === "string" ? row.comment : "",
    created_at: Number(row.created_at || 0),
    reply: publicReply(row),
  };
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireOwner(request);
    await enforceDurableRateLimit(`business-reviews-read:${user.uid}`, 300, 60 * 60 * 1000);
    const admin = getSupabaseAdmin();
    const read = (columns: string) =>
      admin.from("reviews").select(columns).eq("business_id", user.uid).order("created_at", { ascending: false }).limit(500);
    let repliesEnabled = true;
    let { data, error } = await read(`${BASE_COLUMNS}, reply_text, reply_at`);
    if (error && isMissingReplySchema(error)) {
      repliesEnabled = false;
      ({ data, error } = await read(BASE_COLUMNS));
    }
    if (error) throw new Error(error.message);
    const reviews = ((data ?? []) as unknown as Record<string, unknown>[]).map(ownerRow);
    return json({ reviews, repliesEnabled });
  } catch (error: unknown) {
    return failure(error, t, t("reviews.loadFailed"), locale);
  }
}

/** The review, if it belongs to this owner; otherwise null (one 404 for both). */
async function ownedReview(admin: Admin, uid: string, reviewId: string): Promise<{ id: string; businessId: string } | null> {
  const { data, error } = await admin.from("reviews").select("id, business_id").eq("id", reviewId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const review = { id: String(data.id), businessId: String(data.business_id) };
  return canReplyToReview({ role: "business", uid }, review) ? review : null;
}

async function writeReply(request: Request, t: T, mode: "save" | "delete") {
  await requireAppCheck(request);
  const user = await requireOwner(request);
  await enforceDurableRateLimit(`review-reply:${user.uid}`, 60, 60 * 60 * 1000);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || !isReviewId(body.reviewId)) {
    return json({ error: t("reviews.invalidRequest") }, 400);
  }
  let text: string | null = null;
  if (mode === "save") {
    const checked = validateReplyText(body.text);
    if (!checked.ok) {
      const key = checked.reason === "tooLong" ? "reviews.replyTooLong"
        : checked.reason === "unsafe" ? "reviews.replyUnsafe"
        : checked.reason === "empty" ? "reviews.replyEmpty"
        : "reviews.invalidRequest";
      return json({ error: t(key) }, 400);
    }
    text = checked.text;
  }

  const admin = getSupabaseAdmin();
  const review = await ownedReview(admin, user.uid, body.reviewId);
  if (!review) return json({ error: t("reviews.replyNotFound") }, 404);

  const replyAt = text === null ? null : Date.now();
  const { error } = await admin
    .from("reviews")
    .update({ reply_text: text, reply_at: replyAt, reply_by: text === null ? null : user.uid })
    .eq("id", review.id)
    .eq("business_id", user.uid);
  if (error) {
    if (isMissingReplySchema(error)) return json({ error: t("reviews.replyUnavailable") }, 503);
    throw new Error(error.message);
  }
  return json({ success: true, reply: text === null || replyAt === null ? null : { text, at: replyAt } });
}

export async function PUT(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    return await writeReply(request, t, "save");
  } catch (error: unknown) {
    return failure(error, t, t("reviews.replySaveFailed"), locale);
  }
}

export async function DELETE(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    return await writeReply(request, t, "delete");
  } catch (error: unknown) {
    return failure(error, t, t("reviews.replyDeleteFailed"), locale);
  }
}
