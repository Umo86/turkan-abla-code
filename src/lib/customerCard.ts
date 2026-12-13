/**
 * The customer's private profile as a SALON sees it ("salon card", owner
 * brief 5 Dec 2026). The PURE half: what is in it, and nothing else.
 *
 * Who may see it: ONLY a business the customer has a booking with - enforced
 * on the server (src/lib/customerCardServer.ts, /api/business/customer-card)
 * and in the database (migration 0065, public.salon_customer_card()). It is
 * never public, never in a sitemap and never indexed.
 *
 * What is in it - an explicit whitelist, built field by field:
 *   - first name + last initial
 *   - the picture she chose (an illustration or her own photo)
 *   - her history WITH THAT SALON ONLY: visits, no-shows, late cancellations
 *   - member since (a date) and preferred language (en / tr)
 *   - the notes she chose to share (she edits or deletes them herself)
 * What is never in it: phone, email, date of birth, address, any booking at
 * another salon, or anything else on the profile row.
 *
 * Dependency-free (no `@/` imports) so node --test loads it directly.
 */

import { isNoAvatar, MAX_AVATAR_DATA_URL_CHARS, presetAvatar } from "./avatars.ts";

export const SALON_NOTES_MAX = 500;

/** A customer cancelling less than this before the start is a "late cancellation". */
export const LATE_CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface SalonRecord {
  visits: number;
  noShows: number;
  lateCancellations: number;
}

export interface CustomerCard {
  firstName: string;
  lastInitial: string;
  /** A preset path, an https URL, a small data: photo, or "" (show the initial). */
  avatar: string;
  /** yyyy-mm-dd, or "" when unknown. */
  memberSince: string;
  preferredLanguage: "en" | "tr" | "";
  notes: string;
  record: SalonRecord;
}

/** The only keys a card may ever carry - pinned by tests/r39-customer-card.test.mjs. */
export const CUSTOMER_CARD_KEYS = ["firstName", "lastInitial", "avatar", "memberSince", "preferredLanguage", "notes", "record"] as const;

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/**
 * Her notes as they may be stored: plain text, no markup characters, no
 * control characters except new lines, at most SALON_NOTES_MAX characters.
 * "" means "no notes" (deleting them).
 */
export function cleanSalonNotes(value: unknown): { ok: true; value: string } | { ok: false; error: "too_long" | "invalid" } {
  if (value === null || value === undefined) return { ok: true, value: "" };
  if (typeof value !== "string") return { ok: false, error: "invalid" };
  const cleaned = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "")
    .replace(/[<>{}]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if ([...cleaned].length > SALON_NOTES_MAX) return { ok: false, error: "too_long" };
  return { ok: true, value: cleaned };
}

/** Was this a late cancellation BY THE CUSTOMER? A business cancelling never counts against her. */
export function isLateCancellation(input: { cancelledBy: "customer" | "business"; startMs: number; cancelledAtMs: number }): boolean {
  if (input.cancelledBy !== "customer") return false;
  const start = Number(input.startMs);
  const at = Number(input.cancelledAtMs);
  if (!Number.isFinite(start) || !Number.isFinite(at)) return false;
  return start - at < LATE_CANCEL_WINDOW_MS;
}

/**
 * Her history with ONE salon. Rows from any other business are ignored even
 * if a caller passed them in by mistake - the record can only ever describe
 * `businessId`.
 */
export function salonRecord(bookings: readonly Record<string, unknown>[], businessId: string): SalonRecord {
  const out: SalonRecord = { visits: 0, noShows: 0, lateCancellations: 0 };
  for (const row of bookings) {
    if (!businessId || String(row.business_id ?? "") !== businessId) continue;
    const status = String(row.status ?? "");
    if (status === "completed") out.visits += 1;
    else if (status === "no_show") out.noShows += 1;
    else if (status === "cancelled" && record(row.extra).lateCancel === true) out.lateCancellations += 1;
  }
  return out;
}

/** The picture a card may carry: never a large inline blob. */
export function cardAvatar(value: unknown): string {
  if (isNoAvatar(value) || typeof value !== "string") return "";
  const raw = value.trim();
  const preset = presetAvatar(raw);
  if (preset) return preset.src;
  if (/^\/(?!\/)[A-Za-z0-9._\-/]+$/.test(raw)) return raw;
  if (/^https:\/\/[^\s"'<>]+$/i.test(raw) && raw.length <= 2000) return raw;
  if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw) && raw.length <= MAX_AVATAR_DATA_URL_CHARS) return raw;
  return "";
}

function firstAndLast(profile: Record<string, unknown>): { first: string; last: string } {
  const extra = record(profile.extra);
  const clean = (value: unknown) => (typeof value === "string" ? value.replace(/[<>{}]/g, "").replace(/\s+/g, " ").trim() : "");
  let first = clean(extra.firstName);
  let last = clean(extra.lastName);
  if (!first) {
    const parts = clean(profile.display_name).split(" ").filter(Boolean);
    first = parts[0] ?? "";
    if (!last) last = parts.slice(1).join(" ");
  }
  return { first: first.slice(0, 60), last };
}

function isoDay(value: unknown): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const ms = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : "";
}

/**
 * Builds the card from a profile row and her bookings. Only whitelisted
 * values are COPIED in; nothing is spread from the row, so a column added to
 * profiles later can never leak through here.
 */
export function buildCustomerCard(profile: Record<string, unknown>, bookings: readonly Record<string, unknown>[], businessId: string): CustomerCard {
  const extra = record(profile.extra);
  const { first, last } = firstAndLast(profile);
  const locale = extra.locale === "tr" ? "tr" : extra.locale === "en" ? "en" : "";
  const notes = cleanSalonNotes(extra.salonNotes);
  return {
    firstName: first,
    lastInitial: last ? [...last][0].toLocaleUpperCase(locale === "tr" ? "tr" : "en") : "",
    avatar: cardAvatar(profile.avatar),
    memberSince: isoDay(profile.created_at),
    preferredLanguage: locale,
    notes: notes.ok ? notes.value : "",
    record: salonRecord(bookings, businessId),
  };
}

/** "Ayşe K." - the name a salon sees. */
export function cardDisplayName(card: Pick<CustomerCard, "firstName" | "lastInitial">): string {
  return card.lastInitial ? `${card.firstName} ${card.lastInitial}.` : card.firstName;
}

/**
 * The salons she has bookings with, for her own preview ("Show the history
 * for ..."): one entry per business, the most recently booked first.
 */
export function bookedSalons(bookings: readonly Record<string, unknown>[]): { id: string; name: string }[] {
  const latest = new Map<string, { id: string; name: string; at: number }>();
  for (const row of bookings) {
    const id = String(row.business_id ?? "");
    if (!id) continue;
    const at = Number(row.start_ms) || 0;
    const name = String(row.business_name ?? "").trim();
    const current = latest.get(id);
    if (!current || at > current.at) latest.set(id, { id, name: name || current?.name || "", at });
  }
  return [...latest.values()].sort((a, b) => b.at - a.at).map(({ id, name }) => ({ id, name }));
}

// ---------------------------------------------------------------------------
// The access rule, with the database passed in (the server passes its admin
// client - src/lib/customerCardServer.ts; tests pass a fake). The admin
// client bypasses RLS, so the rule is applied HERE, before any profile read:
//
//   a business sees a customer's card only if at least one booking row links
//   that business to that customer (any status - a cancelled first booking
//   still made her its customer).
//
// The same rule is in the database for Data API reads (migration 0065,
// public.salon_customer_card(), floored with token_fresh()).
// ---------------------------------------------------------------------------

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only the columns a card needs - never phone, email or date of birth. */
export const CARD_PROFILE_COLUMNS = "id, role, display_name, avatar, created_at, extra";
export const CARD_BOOKING_COLUMNS = "business_id, customer_id, business_name, status, start_ms, extra";

type DbResult = { data: unknown; error: { message: string } | null };
interface DbQuery extends PromiseLike<DbResult> {
  eq(column: string, value: unknown): DbQuery;
  maybeSingle(): PromiseLike<DbResult>;
}
/** The slice of the admin client these loaders use. */
export interface CardDb {
  from(table: string): { select(columns: string): DbQuery };
}

/** The card for `businessId`, or null when that business has no booking with her (-> 404). */
export async function loadCardForBusiness(db: CardDb, businessId: string, customerId: string): Promise<CustomerCard | null> {
  if (!UUID_RE.test(businessId) || !UUID_RE.test(customerId)) return null;
  const { data: bookings, error } = await db.from("bookings").select(CARD_BOOKING_COLUMNS).eq("business_id", businessId).eq("customer_id", customerId);
  if (error) throw new Error(error.message);
  const rows = (Array.isArray(bookings) ? (bookings as Record<string, unknown>[]) : []).filter((row) => String(row.business_id) === businessId && String(row.customer_id) === customerId);
  if (rows.length === 0) return null;
  const { data: profile, error: profileError } = await db.from("profiles").select(CARD_PROFILE_COLUMNS).eq("id", customerId).maybeSingle();
  if (profileError) throw new Error(profileError.message);
  // Only a customer account has a salon card.
  if (!profile || record(profile).role !== "customer") return null;
  return buildCustomerCard(record(profile), rows, businessId);
}

/**
 * Her own preview: exactly the card a chosen salon would get, plus the list
 * of salons she has booked with. With no bookings the record is empty.
 */
export async function loadOwnCard(db: CardDb, customerId: string, wantedBusinessId: string | null): Promise<{ card: CustomerCard; salons: { id: string; name: string }[]; businessId: string }> {
  const [{ data: profile, error: profileError }, { data: bookings, error: bookingsError }] = await Promise.all([
    db.from("profiles").select(CARD_PROFILE_COLUMNS).eq("id", customerId).maybeSingle(),
    db.from("bookings").select(CARD_BOOKING_COLUMNS).eq("customer_id", customerId),
  ]);
  if (profileError) throw new Error(profileError.message);
  if (bookingsError) throw new Error(bookingsError.message);
  const rows = (Array.isArray(bookings) ? (bookings as Record<string, unknown>[]) : []).filter((row) => String(row.customer_id) === customerId);
  const salons = bookedSalons(rows);
  const businessId = wantedBusinessId && salons.some((salon) => salon.id === wantedBusinessId) ? wantedBusinessId : salons[0]?.id ?? "";
  return { card: buildCustomerCard(record(profile), rows, businessId), salons, businessId };
}
