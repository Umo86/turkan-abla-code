/**
 * Gift-card rules that need no database: code shape, amount limits and the
 * redemption verdict. Shared by the business "Issue gift card" route, the
 * in-person redeem route, the shop checkout and the tests.
 *
 * Dependency-free on purpose (node --test type-strips this file and cannot
 * resolve `@/` aliases), the same rule as plans.ts and markets.ts.
 *
 * A code is 16 characters, 0-9 and A-F (64 random bits). It is stored only as
 * sha256(normalised code) plus a masked form; the plain code exists in the
 * issuing response, the email and (for bought cards) the buyer's order.
 */

/** Smallest card a business may issue: 1.00 in its currency. */
export const GIFT_CARD_MIN_MINOR = 100;
/** Largest card a business may issue by hand: 1,000.00 in its currency. */
export const GIFT_CARD_MAX_MINOR = 100_000;
/** How long an issued card stays valid. */
export const GIFT_CARD_VALID_DAYS = 365;

/**
 * Upper-case and drop everything that is not a letter or digit, so
 * "abcd-1234 efgh 5678" and "ABCD1234EFGH5678" are the same code. Codes
 * minted before this rule were already 16 upper-case hex characters, so
 * their hashes do not change.
 */
export function normalizeGiftCardCode(raw: unknown): string {
  return String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 64);
}

/** True for the shape this app mints (16 hex characters, after normalising). */
export function isGiftCardCodeShape(code: string): boolean {
  return /^[0-9A-F]{16}$/.test(code);
}

/** "ABCD1234EFGH5678" -> "ABCD-1234-EFGH-5678", easier to read out and type. */
export function formatGiftCardCode(code: string): string {
  const clean = normalizeGiftCardCode(code);
  return clean.match(/.{1,4}/g)?.join("-") ?? clean;
}

/** The only form the business and the ledger ever see. */
export function maskGiftCardCode(code: string): string {
  return `•••• •••• •••• ${normalizeGiftCardCode(code).slice(-4)}`;
}

/** A whole number of pence/cents within the issuing limits. */
export function isValidIssueAmountMinor(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= GIFT_CARD_MIN_MINOR && value <= GIFT_CARD_MAX_MINOR;
}

/** A whole, positive number of pence/cents to take off a card. */
export function isValidRedeemAmountMinor(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 10_000_000;
}

export interface GiftCardState {
  businessId: string;
  status: string;
  balanceMinor: number;
  reservedMinor: number;
  /** Epoch millis, or null for no expiry. */
  expiresAt: number | null;
}

export type GiftCardRefusal = "not_found" | "inactive" | "expired" | "insufficient";

/** What can be spent right now (online holds are not spendable twice). */
export function spendableMinor(card: Pick<GiftCardState, "balanceMinor" | "reservedMinor">): number {
  return Math.max(0, Number(card.balanceMinor || 0) - Math.max(0, Number(card.reservedMinor || 0)));
}

/**
 * The same rule the atomic UPDATE in giftCardsServer.ts applies, as a pure
 * function: used to explain WHY a redemption was refused, and by the tests.
 * amountMinor = 0 means "only checking the balance".
 */
export function giftCardVerdict(
  card: GiftCardState | null,
  businessId: string,
  amountMinor: number,
  now: number = Date.now()
): { ok: true } | { ok: false; reason: GiftCardRefusal } {
  if (!card || card.businessId !== businessId) return { ok: false, reason: "not_found" };
  if (card.expiresAt !== null && card.expiresAt <= now) return { ok: false, reason: "expired" };
  if (card.status !== "active") return { ok: false, reason: "inactive" };
  if (amountMinor > 0 && spendableMinor(card) < amountMinor) return { ok: false, reason: "insufficient" };
  return { ok: true };
}

/** Status after a spend: a card at zero is "redeemed", otherwise still active. */
export function statusAfterSpend(balanceAfterMinor: number): "active" | "redeemed" {
  return balanceAfterMinor > 0 ? "active" : "redeemed";
}

/**
 * Suspending a card is how a business stops it being used. A card someone
 * PAID for (it came from a shop order) and that still has money on it may
 * only be suspended once the business confirms it has refunded or settled
 * that balance - otherwise the customer silently loses what they paid.
 */
export function suspendNeedsConfirmation(card: { orderId: string | null; balanceMinor: number }): boolean {
  return Boolean(card.orderId) && Number(card.balanceMinor || 0) > 0;
}

/** One line of a card's ledger, as the dashboard shows it. */
export interface GiftCardHistoryLine {
  id: string;
  at: number;
  /** issued | redeemed | redeemed_in_person | refunded | admin_adjustment | suspended | reactivated | other */
  type: string;
  /** Signed: money onto the card is positive, money spent is negative. */
  amountMinor: number;
}

const SPEND_TYPES = new Set(["redeemed", "redeemed_in_person"]);
const KNOWN_TYPES = new Set(["issued", "redeemed", "redeemed_in_person", "refunded", "admin_adjustment", "suspended", "reactivated"]);

/** The stored history jsonb -> display lines, newest first. Unknown shapes are skipped. */
export function giftCardHistoryLines(history: unknown): GiftCardHistoryLine[] {
  if (!Array.isArray(history)) return [];
  const lines: GiftCardHistoryLine[] = [];
  history.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const type = KNOWN_TYPES.has(String(row.type)) ? String(row.type) : "other";
    const raw = Math.round(Number(row.amountMinor) || 0);
    const amountMinor = SPEND_TYPES.has(type) ? -Math.abs(raw) : type === "suspended" || type === "reactivated" ? 0 : raw;
    lines.push({ id: `${index}`, at: Number(row.at) || 0, type, amountMinor });
  });
  return lines.sort((a, b) => b.at - a.at);
}

/** A card is tender for goods from its issuer, never for shipping or another card. */
export function giftCardCredit(
  card: GiftCardState & { currency: string },
  businessId: string,
  currency: string,
  eligibleMinor: number,
  requested?: number,
): number {
  if ((card.expiresAt !== null && !Number.isFinite(card.expiresAt)) ||
      !Number.isSafeInteger(card.reservedMinor) || card.reservedMinor < 0 ||
      !giftCardVerdict(card, businessId, 0).ok || card.currency !== currency ||
      !Number.isSafeInteger(eligibleMinor) || eligibleMinor <= 0 ||
      (requested !== undefined && !isValidRedeemAmountMinor(requested))) return 0;
  const available = spendableMinor(card);
  if (!Number.isSafeInteger(available)) return 0;
  return Math.min(available, eligibleMinor, requested ?? eligibleMinor);
}

/** A single address only. Empty means send the code to the purchaser. */
export function giftRecipientEmail(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") return null;
  const email = value.trim();
  return email.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ? email : null;
}
