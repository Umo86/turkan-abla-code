import { publicReply } from "./reviewReplies.ts";

/**
 * How a reviewer is named on a public review (QA M9; owner decision).
 *
 * The full display name ("Çağla Öztürk-Şımşek") was published. Now: the
 * customer's own nickname when they set one, otherwise first name plus the
 * initial of the last name ("Çağla Ö."), or the first name alone. Applied when
 * a review is saved and again when it is shown, so reviews written before this
 * change are shortened too. Import-free so node --test can load it.
 */
export function publicReviewerName(displayName: unknown, nickname?: unknown): string {
  const nick = typeof nickname === "string" ? nickname.trim().replace(/\s+/g, " ") : "";
  if (nick) return nick.slice(0, 40);
  const parts = (typeof displayName === "string" ? displayName : "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 40);
  // Turkish capitals for i/ı by hand (a tr-locale conversion is banned in
  // src/lib because it breaks city matching elsewhere).
  const first = Array.from(parts[parts.length - 1])[0] ?? "";
  const initial = first === "i" ? "İ" : first === "ı" ? "I" : first.toUpperCase();
  return `${parts[0].slice(0, 40)} ${initial}.`;
}

/**
 * A review row as it may leave the server publicly: the reviewer shortened by
 * publicReviewerName (legacy rows still hold a full name), never an account
 * id. The one shape for /api/reviews GET and anything else that publishes
 * reviews.
 */
export function publicReviewRow(row: Record<string, unknown>): {
  id: string;
  business_id: string;
  business_name: string;
  customer_name: string;
  rating: number;
  comment: string;
  created_at: number;
  /** The business's public reply (0068): text and time, or null. Never who wrote it. */
  reply: { text: string; at: number } | null;
} {
  return {
    id: String(row.id ?? ""),
    business_id: String(row.business_id ?? ""),
    business_name: typeof row.business_name === "string" ? row.business_name : "",
    customer_name: publicReviewerName(row.customer_name) || "Customer",
    rating: Number(row.rating || 0),
    comment: typeof row.comment === "string" ? row.comment : "",
    created_at: Number(row.created_at || 0),
    reply: publicReply(row),
  };
}
