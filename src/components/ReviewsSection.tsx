"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { getSupabaseUser } from "@/lib/supabaseAuth";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { fetchBookingsForCustomer } from "@/lib/bookings";
import { useConfirmEmailGate } from "@/components/verify/useConfirmEmailGate";
import { fetchReviewsForBusiness, fetchReviewsForCustomer, submitReview, Review } from "@/lib/reviews";
import { assertSafe, MAX_LENGTHS } from "@/lib/validation";
import { publicReviewerName } from "@/lib/reviewerName";
import { useLocale, useT } from "@/context/LocaleContext";
import { formatShortDate } from "@/lib/i18n/format";
import { useDelight } from "@/context/DelightContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { bookingMessages } from "@/lib/i18n/messages/booking";

// Same pair the host page (/business/[id]) merges, so a key resolves to the
// same string whether it is read here or one level up.
const messages = mergeMessages(commonMessages, bookingMessages);

function StarRow({ value, size = 16 }: { value: number; size?: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} className={n <= Math.round(value) ? "text-yellow-400 fill-current" : "text-gray-200"} />
      ))}
    </div>
  );
}

interface ReviewsSectionProps {
  businessId: string;
  businessName?: string;
}

export default function ReviewsSection({ businessId, businessName }: ReviewsSectionProps) {
  // The same on the server and in the browser (window.location was not, once
  // this section started rendering on the server - r34).
  const pathname = usePathname();
  const t = useT(messages);
  const { locale } = useLocale();
  const { celebrate } = useDelight();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [customer, setCustomer] = useState<{ uid: string; name: string } | null>(null);

  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      setReviews(await fetchReviewsForBusiness(businessId));
    } catch (err) {
      console.error("Error loading reviews:", err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const user = await getSupabaseUser();
      if (cancelled) return;
      if (user) {
        const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
        const name = [meta.firstName, meta.lastName].filter(Boolean).join(" ") || String(meta.displayName || "") || "Customer";
        setCustomer({ uid: user.id, name });
      } else {
        setCustomer(null);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Public reviews no longer carry customer_id (reviews_public omits it), so
  // "have I already reviewed this place?" is answered by the author's own
  // base-table read, which the "reviews author read" RLS policy allows.
  const [myReview, setMyReview] = useState<Review | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    if (!customer) {
      setMyReview(undefined);
      return;
    }
    fetchReviewsForCustomer(customer.uid)
      .then((rows) => {
        if (!cancelled) setMyReview(rows.find((r) => r.businessId === businessId));
      })
      .catch(() => {
        if (!cancelled) setMyReview(undefined);
      });
    return () => { cancelled = true; };
  }, [customer, businessId, reviews]);

  // Only a customer with a completed appointment here may review; the API
  // enforces the same rule, this just avoids offering a form that would 403.
  // null = still checking.
  const [hasCompleted, setHasCompleted] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!customer) {
      setHasCompleted(null);
      return;
    }
    fetchBookingsForCustomer(customer.uid)
      .then((rows) => {
        if (!cancelled) setHasCompleted(rows.some((b) => b.businessId === businessId && b.status === "completed"));
      })
      .catch(() => {
        if (!cancelled) setHasCompleted(false);
      });
    return () => { cancelled = true; };
  }, [customer, businessId]);

  useEffect(() => {
    if (myReview) {
      setRating(myReview.rating);
      setComment(myReview.comment);
    }
  }, [myReview?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Verify later: a review needs a confirmed email - asked for in place.
  const emailGate = useConfirmEmailGate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    setMsg(null);

    // Stored as typed (">" and "<" included) and escaped when shown: React
    // renders it as text. Stripping characters silently changed what the
    // customer wrote (QA M9).
    const cleanComment = comment.trim().slice(0, MAX_LENGTHS.reviewComment);
    if (rating < 1) {
      setMsg({ text: t("reviews.error.noRating"), type: "error" });
      return;
    }
    if (!assertSafe(comment)) {
      setMsg({ text: t("reviews.error.disallowed"), type: "error" });
      return;
    }

    if (!(await emailGate.ensureVerified())) return;
    setSubmitting(true);
    try {
      await submitReview({
        businessId,
        businessName,
        customerId: customer.uid,
        customerName: customer.name,
        rating,
        comment: cleanComment,
      });
      setMsg({ text: myReview ? t("reviews.success.updated") : t("reviews.success.created"), type: "success" });
      // A one- or two-star review is a complaint: thanked plainly by the
      // message above, never with a sparkle.
      if (rating >= 3) celebrate("review_submitted");
      await load();
    } catch (err) {
      console.error("Error submitting review:", err);
      setMsg({ text: t("reviews.error.failed"), type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  // The name the reply is labelled with: the page's own business name, else
  // the name stored on the review row.
  const replyName = businessName || reviews.find((r) => r.businessName)?.businessName || "";

  const avg = reviews.length > 0 ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;

  return (
    <div>
      {emailGate.dialog}
      <div className="flex items-center justify-between border-b pb-4 mb-6">
        <h2 className="text-3xl font-playfair font-bold">{t("reviews.title")}</h2>
        {reviews.length > 0 && (
          <div className="flex items-center gap-2">
            <StarRow value={avg} size={18} />
            <span className="font-bold text-gray-800">{avg.toFixed(1)}</span>
            <span className="text-sm text-gray-500">({reviews.length})</span>
          </div>
        )}
      </div>

      {!customer ? (
        <p className="mb-8 rounded-2xl border border-gray-100 bg-gray-50 p-4 text-sm text-gray-600">
          {t("reviews.gate.signIn")}{" "}
          <Link href={`/customer?redirect=${encodeURIComponent(pathname || "/")}`} className="py-3 font-bold text-rose underline underline-offset-2">{t("reviews.gate.signInCta")}</Link>
        </p>
      ) : hasCompleted === false ? (
        <p className="mb-8 rounded-2xl border border-gray-100 bg-gray-50 p-4 text-sm text-gray-600">{t("reviews.gate.needBooking")}</p>
      ) : hasCompleted && myReview ? (
        <p className="mb-8 rounded-2xl border border-gray-100 bg-gray-50 p-4 text-sm text-gray-600">{msg?.type === "success" ? msg.text : t("reviews.gate.done")}</p>
      ) : null}

      {customer && hasCompleted && !myReview && (
        <form onSubmit={handleSubmit} className="bg-gray-50 border border-gray-100 rounded-2xl p-6 mb-8 space-y-4">
          <h3 className="font-bold text-gray-900">{myReview ? t("reviews.form.editTitle") : t("reviews.form.newTitle")}</h3>
          <div className="flex gap-1" role="radiogroup" aria-label={t("reviews.form.ratingLabel")} onMouseLeave={() => setHoverRating(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                type="button"
                key={n}
                onClick={() => setRating(n)}
                onMouseEnter={() => setHoverRating(n)}
                role="radio"
                aria-checked={rating === n}
                aria-label={t("reviews.form.starLabel", { count: n })}
                className="p-0.5"
              >
                <Star
                  size={28}
                  className={(hoverRating || rating) >= n ? "text-yellow-400 fill-current" : "text-gray-300"}
                />
              </button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={MAX_LENGTHS.reviewComment}
            rows={3}
            aria-label={t("reviews.form.placeholder")}
            placeholder={t("reviews.form.placeholder")}
            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-accent outline-none resize-none"
          />
          {msg && (
            <p className={`text-sm ${msg.type === "success" ? "text-green-700" : "text-red-600"}`}>{msg.text}</p>
          )}
          <button
            type="submit"
            disabled={submitting || rating < 1}
            className="px-6 py-3 bg-accent text-black rounded-xl font-bold transition disabled:opacity-50 btn-hover-gold"
          >
            {submitting ? t("reviews.form.saving") : myReview ? t("reviews.form.update") : t("reviews.form.submit")}
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">{t("reviews.loading")}</p>
      ) : loadFailed ? (
        <p className="text-sm text-red-600">
          {t("reviews.error.load")}{" "}
          <button type="button" onClick={() => void load()} className="font-bold underline underline-offset-2">{t("action.retry")}</button>
        </p>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-gray-500">{t("reviews.empty")}</p>
      ) : (
        <div className="space-y-6">
          {reviews.map((r) => (
            <div key={r.id} className="border-b border-gray-100 pb-6">
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold text-gray-900">
                  {r.customerName === "Customer" ? t("reviews.anonymousAuthor") : publicReviewerName(r.customerName)}
                </span>
                <StarRow value={r.rating} />
              </div>
              {r.comment && <p className="text-gray-600 text-sm leading-relaxed">{r.comment}</p>}
              {/* r57: the business's reply, plain text (React escapes it). */}
              {r.reply && (
                <div className="mt-3 border-l-2 border-accent pl-4">
                  <p className="text-sm font-semibold text-gray-900">{t("reviews.replyFrom", { name: replyName })}</p>
                  {r.reply.at > 0 && (
                    <p className="text-xs text-gray-500">{t("reviews.replyDate", { date: formatShortDate(locale, new Date(r.reply.at)) })}</p>
                  )}
                  <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-gray-600">{r.reply.text}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
