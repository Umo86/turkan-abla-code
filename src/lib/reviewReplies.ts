/**
 * A business's public reply to a review (r57, finding E10) - the rules, in
 * one import-free module so `node --test` can load it directly.
 *
 * One reply per review, stored on the review row (reviews.reply_text,
 * reply_at, reply_by - migration 0068). Only the business OWNER writes it:
 * there is no staff permission system (staff use /staff/dashboard, which has
 * no reviews), so a staff account is refused. Plain text only: stored as typed
 * (minus control characters) and always rendered as React text, never HTML.
 */

/** Characters (code points), the same limit as the DB check (char_length). */
export const REVIEW_REPLY_MAX = 1000;

export type ReplyValidation =
  | { ok: true; text: string }
  | { ok: false; reason: "invalid" | "empty" | "tooLong" | "unsafe" };

/** The same web-code patterns the review form refuses (validation.ts assertSafe). */
const UNSAFE = /<\s*script|javascript:|<[^>]*\son\w+\s*=|<\s*iframe/i;

/**
 * Windows line ends become "\n"; control characters other than newline and
 * tab are dropped; more than two blank lines in a row are squeezed; the ends
 * are trimmed.
 */
export function normaliseReplyText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function replyLength(text: string): number {
  return Array.from(text).length;
}

export function validateReplyText(raw: unknown): ReplyValidation {
  if (typeof raw !== "string") return { ok: false, reason: "invalid" };
  const text = normaliseReplyText(raw);
  if (!text) return { ok: false, reason: "empty" };
  if (replyLength(text) > REVIEW_REPLY_MAX) return { ok: false, reason: "tooLong" };
  if (UNSAFE.test(text)) return { ok: false, reason: "unsafe" };
  return { ok: true, text };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isReviewId(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * May this account write the reply on this review? The business owner (whose
 * user id IS the business id) and only for its own reviews. Staff, customers,
 * admins and every other business: no.
 */
export function canReplyToReview(actor: { role: string | null | undefined; uid: string }, review: { businessId: string } | null): boolean {
  if (!review || actor.role !== "business") return false;
  return Boolean(actor.uid) && actor.uid === review.businessId;
}

/**
 * Is this database error "migration 0068 is not applied yet"? (The column
 * does not exist in Postgres, or PostgREST's schema cache has not got it.)
 * The app then hides replies (reads) or answers 503 (writes) instead of 500.
 */
export function isMissingReplySchema(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  const text = typeof message === "string" ? message : "";
  const aboutReply = /reply_(text|at|by)/i.test(text);
  if (code === "42703" || code === "PGRST204") return aboutReply || !text;
  return aboutReply && /does not exist|schema cache|could not find/i.test(text);
}

/** The reply as it may be published: text and time together, or nothing. */
export function publicReply(row: Record<string, unknown>): { text: string; at: number } | null {
  const text = typeof row.reply_text === "string" ? row.reply_text.trim() : "";
  const at = Number(row.reply_at || 0);
  if (!text || !Number.isFinite(at) || at <= 0) return null;
  return { text, at };
}
