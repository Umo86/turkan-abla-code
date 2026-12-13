"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageSquareReply, Star } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { fetchReviewsWithReplies, saveReviewReply, type Review } from "@/lib/reviews";
import { REVIEW_REPLY_MAX, replyLength, validateReplyText } from "@/lib/reviewReplies";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { formatShortDate } from "@/lib/i18n/format";
import { commonMessages } from "@/lib/i18n/messages/common";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";

const messages = mergeMessages(commonMessages, dashboardMessages);

/**
 * The business panel's Reviews tab (r57, finding E10).
 *
 * Every review of this business, newest first: stars, the reviewer named as
 * on the public page, the date and the text. Under each, the owner writes,
 * edits or deletes ONE public reply. Owner only - this page is the owner's
 * dashboard and the API refuses everyone else. Text is plain: it is shown as
 * React text (escaped), never as HTML.
 *
 * Until migration 0068 is applied the API says `repliesEnabled: false` and
 * the reply controls are hidden behind a short note.
 *
 * Phones: one column, every control at least 44px tall.
 */

function Stars({ value, label }: { value: number; label: string }) {
  return (
    <span className="flex items-center gap-0.5" role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={16} aria-hidden="true" className={n <= Math.round(value) ? "fill-current text-accent" : "text-gray-200"} />
      ))}
    </span>
  );
}

export default function ReviewsManager() {
  const t = useT(messages);
  const { locale } = useLocale();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [repliesEnabled, setRepliesEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  // The one review whose reply box is open, and its draft.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; text: string; type: "success" | "error" } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Review | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const result = await fetchReviewsWithReplies();
      setReviews(result.reviews);
      setRepliesEnabled(result.repliesEnabled);
    } catch (error) {
      setLoadError(error instanceof Error && error.message ? error.message : t("bizReviews.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const showDate = (ms: number) => (ms > 0 ? formatShortDate(locale, new Date(ms)) : "");
  const reviewerName = (review: Review) => (review.customerName === "Customer" ? t("bizReviews.anonymous") : review.customerName);

  const openEditor = (review: Review) => {
    setEditingId(review.id);
    setDraft(review.reply?.text ?? "");
    setFeedback(null);
  };

  const closeEditor = () => {
    setEditingId(null);
    setDraft("");
  };

  const replaceReply = (id: string, reply: Review["reply"]) => {
    setReviews((rows) => rows.map((row) => (row.id === id ? { ...row, reply } : row)));
  };

  const save = async (review: Review) => {
    const checked = validateReplyText(draft);
    if (!checked.ok) {
      const text =
        checked.reason === "tooLong" ? t("bizReviews.tooLong", { max: REVIEW_REPLY_MAX })
        : checked.reason === "unsafe" ? t("bizReviews.unsafe")
        : t("bizReviews.empty.reply");
      setFeedback({ id: review.id, text, type: "error" });
      return;
    }
    setBusyId(review.id);
    setFeedback(null);
    try {
      const reply = await saveReviewReply(review.id, checked.text);
      replaceReply(review.id, reply ?? { text: checked.text, at: Date.now() });
      closeEditor();
      setFeedback({ id: review.id, text: t("bizReviews.saved"), type: "success" });
    } catch (error) {
      setFeedback({ id: review.id, text: error instanceof Error ? error.message : t("bizReviews.loadFailed"), type: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async () => {
    const review = deleteTarget;
    if (!review) return;
    setBusyId(review.id);
    setFeedback(null);
    try {
      await saveReviewReply(review.id, null);
      replaceReply(review.id, null);
      if (editingId === review.id) closeEditor();
      setFeedback({ id: review.id, text: t("bizReviews.deleted"), type: "success" });
    } catch (error) {
      setFeedback({ id: review.id, text: error instanceof Error ? error.message : t("bizReviews.loadFailed"), type: "error" });
    } finally {
      setBusyId(null);
      setDeleteTarget(null);
    }
  };

  if (loading) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-gray-600">
        <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> {t("bizReviews.loading")}
      </p>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="card-soft p-5 text-sm text-red-700">
        <p>{loadError}</p>
        <button type="button" onClick={() => void load()} className="btn-link mt-2 text-ink">{t("bizReviews.retry")}</button>
      </div>
    );
  }

  const average = reviews.length > 0 ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;

  return (
    <div className="space-y-5">
      <p className="max-w-2xl text-sm text-gray-600">{t("bizReviews.intro")}</p>
      {reviews.length > 0 && (
        <p className="text-sm font-semibold text-gray-900">
          {t("bizReviews.summary", { count: reviews.length, average: average.toFixed(1) })}
        </p>
      )}
      {reviews.length > 0 && !repliesEnabled && (
        <p className="card-soft p-4 text-sm text-gray-600">{t("bizReviews.repliesUnavailable")}</p>
      )}

      {reviews.length === 0 ? (
        <div className="card-soft p-6 text-sm text-gray-600">{t("bizReviews.empty")}</div>
      ) : (
        <ul className="space-y-4">
          {reviews.map((review) => {
            const editing = editingId === review.id;
            const busy = busyId === review.id;
            const name = reviewerName(review);
            const note = feedback?.id === review.id ? feedback : null;
            const fieldId = `review-reply-${review.id}`;
            return (
              <li key={review.id} className="card-soft p-5 md:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-gray-900">{name}</span>
                  <Stars value={review.rating} label={t("bizReviews.stars", { count: review.rating })} />
                </div>
                {review.createdAt > 0 && <p className="mt-1 text-xs text-gray-500">{showDate(review.createdAt)}</p>}
                {review.comment ? (
                  <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-gray-700">{review.comment}</p>
                ) : (
                  <p className="mt-3 text-sm italic text-gray-500">{t("bizReviews.noComment")}</p>
                )}

                {repliesEnabled && review.reply && !editing && (
                  <div className="mt-4 border-l-2 border-accent pl-4">
                    <p className="text-sm font-semibold text-gray-900">{t("bizReviews.yourReply")}</p>
                    <p className="text-xs text-gray-500">{t("bizReviews.repliedOn", { date: showDate(review.reply.at) })}</p>
                    <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-gray-700">{review.reply.text}</p>
                    <div className="mt-2 flex flex-wrap gap-x-5">
                      <button type="button" disabled={busy} onClick={() => openEditor(review)} className="btn-link text-sm text-ink disabled:opacity-50">
                        {t("bizReviews.edit")}
                      </button>
                      <button type="button" disabled={busy} onClick={() => setDeleteTarget(review)} className="btn-link text-sm text-red-700 disabled:opacity-50">
                        {t("bizReviews.delete")}
                      </button>
                    </div>
                  </div>
                )}

                {repliesEnabled && !review.reply && !editing && (
                  <button type="button" onClick={() => openEditor(review)} className="btn-outline mt-4 w-full sm:w-auto">
                    <MessageSquareReply size={16} aria-hidden="true" /> {t("bizReviews.reply")}
                  </button>
                )}

                {repliesEnabled && editing && (
                  <form
                    className="mt-4 space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void save(review);
                    }}
                  >
                    <label htmlFor={fieldId} className="block text-sm font-semibold text-gray-900">
                      {t("bizReviews.replyLabel", { name })}
                    </label>
                    <textarea
                      id={fieldId}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      maxLength={REVIEW_REPLY_MAX * 2}
                      rows={4}
                      placeholder={t("bizReviews.placeholder")}
                      aria-describedby={`${fieldId}-note`}
                      className="w-full resize-y rounded border border-gray-300 px-3 py-3 text-base outline-none focus:border-ink md:text-sm"
                    />
                    <p id={`${fieldId}-note`} className="flex flex-wrap justify-between gap-2 text-xs text-gray-500">
                      <span>{t("bizReviews.publicNote")}</span>
                      <span>{t("bizReviews.counter", { count: replyLength(draft), max: REVIEW_REPLY_MAX })}</span>
                    </p>
                    <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                      <button type="submit" disabled={busy} className="btn-rose w-full disabled:opacity-50 sm:w-auto">
                        {busy && <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                        {busy ? t("bizReviews.saving") : review.reply ? t("bizReviews.saveEdit") : t("bizReviews.save")}
                      </button>
                      <button type="button" disabled={busy} onClick={closeEditor} className="btn-outline w-full disabled:opacity-50 sm:w-auto">
                        {t("bizReviews.cancel")}
                      </button>
                    </div>
                  </form>
                )}

                {note && (
                  <p role={note.type === "error" ? "alert" : "status"} className={`mt-3 text-sm ${note.type === "error" ? "text-red-700" : "text-green-700"}`}>
                    {note.text}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("bizReviews.confirmDeleteTitle")}
        message={t("bizReviews.confirmDeleteBody")}
        confirmLabel={t("bizReviews.confirmDelete")}
        cancelLabel={t("bizReviews.cancel")}
        busy={deleteTarget !== null && busyId === deleteTarget.id}
        onConfirm={() => void remove()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
