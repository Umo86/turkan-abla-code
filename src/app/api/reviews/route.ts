import { NextResponse } from "next/server";
import { recomputeBusinessRating } from "@/lib/reviewsServer";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { clientIp, enforceDurableRateLimit, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { publicErrorMessage } from "@/lib/publicError";
import { apiMessages } from "@/lib/i18n/messages/api";
import { publicReviewRow, publicReviewerName } from "@/lib/reviewerName";
import { isMissingReplySchema } from "@/lib/reviewReplies";

const PUBLIC_REVIEW_COLUMNS = "id, business_id, business_name, customer_name, rating, comment, created_at";

/**
 * The PUBLIC read of a business's reviews. The browser used to read the
 * reviews_public view directly, so a legacy row's full name ("Çağla
 * Öztürk-Şımşek") was in the response even though the page only showed
 * "Çağla Ö.". Here every name goes through publicReviewerName on the server,
 * whatever the row holds, and no account id leaves.
 */
export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const businessId = new URL(request.url).searchParams.get("businessId") || "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId)) {
      return NextResponse.json({ error: t("reviews.invalidRequest") }, { status: 400 });
    }
    // Anonymous and served with the service role: rationed per connection
    // like the other public reads (final check r28: it had no limit).
    await enforceDurableRateLimit(`public-reviews:${clientIp(request)}`, 300, 60 * 60 * 1000);
    const admin = getSupabaseAdmin();
    // Only a business whose page is public (the rule /api/businesses and the
    // logo route use): a draft, hidden, suspended or test business's reviews
    // are not published here. Its owner reads them through
    // fetchReviewsForBusinessOwner. Same empty answer as "no reviews", so the
    // answer says nothing about the id.
    const { data: business } = await admin
      .from("businesses")
      .select("id, business_name, company_name, slug, listing_status, trust_state, extra")
      .eq("id", businessId)
      .maybeSingle();
    if (!business || !isPublishedBusinessRow(business)) {
      return NextResponse.json({ reviews: [] }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=60" } });
    }
    // The business's reply (0068) comes with each review. Before 0068 is
    // applied the view has no reply columns: the reviews are read without
    // them, so the page keeps working and simply shows no replies.
    const readReviews = (columns: string) =>
      admin
        .from("reviews_public")
        .select(columns)
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(200);
    let { data, error } = await readReviews(`${PUBLIC_REVIEW_COLUMNS}, reply_text, reply_at`);
    if (error && isMissingReplySchema(error)) ({ data, error } = await readReviews(PUBLIC_REVIEW_COLUMNS));
    if (error) throw new Error(error.message);
    return NextResponse.json(
      { reviews: ((data ?? []) as unknown as Record<string, unknown>[]).map((row) => publicReviewRow(row)) },
      { headers: { "Cache-Control": "public, max-age=60, s-maxage=60" } }
    );
  } catch (error: unknown) {
    return NextResponse.json({ error: publicErrorMessage(error, t("reviews.loadFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(request, ["customer"]);
    await enforceDurableRateLimit(`review:${user.uid}`, 10, 60 * 60 * 1000);

    const body: unknown = await request.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: t("reviews.invalidRequest") }, { status: 400 });
    }
    const input = body as Record<string, unknown>;
    const businessId = typeof input.businessId === "string" ? input.businessId : "";
    const rating = typeof input.rating === "number" ? input.rating : 0;
    const comment = typeof input.comment === "string" ? input.comment.trim() : "";
    // Whole stars only (L5): 4.5 used to reach the smallint column and fail
    // there with a 500.
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json({ error: t("reviews.ratingWhole") }, { status: 400 });
    }
    if (!businessId || rating < 1 || rating > 5 || comment.length > 1000) {
      return NextResponse.json({ error: t("reviews.invalidDetails") }, { status: 400 });
    }

    const db = getSupabaseAdmin();

    // Only customers who completed an appointment here may review.
    const { data: completed } = await db
      .from("bookings")
      .select("id")
      .eq("business_id", businessId)
      .eq("customer_id", user.uid)
      .eq("status", "completed")
      // ...that has actually started: a completion recorded before the
      // appointment (possible before QA H3 was fixed) does not count.
      .lte("start_ms", Date.now())
      .limit(1)
      .maybeSingle();
    if (!completed) {
      return NextResponse.json(
        { error: t("reviews.afterAppointment") },
        { status: 403 }
      );
    }

    const { data: business } = await db
      .from("businesses")
      .select("id, business_name")
      .eq("id", businessId)
      .maybeSingle();
    if (!business) {
      return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });
    }

    // user.profile is the camelCase bridge (profileMapping) - snake_case reads
    // like display_name are always undefined and silently anonymise reviewers.
    // Published as nickname, or first name + last initial (QA M9).
    const customerName =
      publicReviewerName(user.profile.displayName, user.profile.nickname) || "Customer";

    // Preserve the original createdAt on edit.
    const { data: existing } = await db
      .from("reviews")
      .select("created_at")
      .eq("business_id", businessId)
      .eq("customer_id", user.uid)
      .maybeSingle();

    const { error: upsertErr } = await db.from("reviews").upsert(
      {
        business_id: businessId,
        business_name: (business.business_name as string) || "",
        customer_id: user.uid,
        customer_name: customerName,
        rating,
        comment,
        created_at: existing?.created_at ?? Date.now(),
      },
      { onConflict: "business_id,customer_id" }
    );
    if (upsertErr) throw new Error(upsertErr.message);

    // Recompute the rating aggregate from the source of truth so it can't drift.
    await recomputeBusinessRating(businessId);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("reviews.submitFailed"), locale) },
      { status: serverErrorStatus(error) }
    );
  }
}
