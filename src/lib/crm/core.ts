/**
 * CRM rules that decide WHO may be messaged and WHAT it costs. Pure and
 * dependency-free so node --test pins them; the server (crmServer.ts) and the
 * database functions (migration 0038) apply the same rules.
 */

import { isMarketingSmsDestination } from "./sms.ts";
import { worldCallingCode } from "../worldCountries.ts";

export type CrmChannel = "email" | "sms";
export const CRM_CHANNELS: CrmChannel[] = ["email", "sms"];

export function isCrmChannel(value: unknown): value is CrmChannel {
  return value === "email" || value === "sms";
}

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------
export type ConsentSource = "manual" | "import" | "unsubscribe_link" | "sms_optout" | "complaint" | "bounce" | "admin";

export interface ConsentState {
  status: "granted" | "withdrawn";
  source: ConsentSource;
  grantedAt?: string | null;
  withdrawnAt?: string | null;
}

export type ConsentByChannel = Partial<Record<CrmChannel, ConsentState>>;

/** Lower-cased, trimmed email; "" when it is not a plausible address. */
export function normalizeEmail(value: unknown): string {
  const email = String(value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254 ? email : "";
}

/**
 * E.164 from what people type. Accepts +44..., 0044..., a national number
 * with a leading 0 (07911 123456) using the default country's code, and a
 * ten-digit North American number when the default country dials +1.
 */
export function normalizePhone(value: unknown, defaultCountry: string = "GB"): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  let digits = raw.replace(/[\s().-]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (!digits.startsWith("+")) {
    const code = worldCallingCode(defaultCountry).slice(1) || "44";
    if (/^0\d{6,13}$/.test(digits)) digits = `+${code}${digits.slice(1)}`;
    // North America (+1: US, Canada, the Caribbean) dials ten digits with no
    // trunk 0 - "(212) 555-0123" is a whole national number.
    else if (code === "1" && /^[2-9]\d{9}$/.test(digits)) digits = `+1${digits}`;
    else if (/^\d{7,15}$/.test(digits) && digits.startsWith(code)) digits = `+${digits}`;
    else return "";
  }
  return /^\+[1-9]\d{6,14}$/.test(digits) ? digits : "";
}


/** The address a channel is sent to, normalised; "" when unusable. */
export function channelAddress(channel: CrmChannel, client: { email?: unknown; phone?: unknown }, defaultCountry = "GB"): string {
  return channel === "email" ? normalizeEmail(client.email) : normalizePhone(client.phone, defaultCountry);
}

export interface MarketabilityInput {
  channel: CrmChannel;
  address: string;
  consent: ConsentState | undefined;
  /** Address appears in crm_suppressions for this business or platform-wide. */
  suppressed: boolean;
}

export type NotMarketableReason = "no_address" | "no_consent" | "withdrawn" | "suppressed" | "sms_destination";

/**
 * THE marketing gate. A message may only go out when:
 *   1. there is a usable address for the channel,
 *   2. consent for THAT channel was recorded (granted) and not withdrawn,
 *   3. the address is not suppressed (unsubscribe / STOP / bounce / complaint),
 *   4. for SMS, the number is a UK/EU mobile (see sms.ts on Turkey).
 * Absence of a record is NOT consent.
 */
export function marketability(input: MarketabilityInput): { ok: true } | { ok: false; reason: NotMarketableReason } {
  if (!input.address) return { ok: false, reason: "no_address" };
  if (!input.consent) return { ok: false, reason: "no_consent" };
  if (input.consent.status !== "granted") return { ok: false, reason: "withdrawn" };
  if (input.suppressed) return { ok: false, reason: "suppressed" };
  if (input.channel === "sms" && !isMarketingSmsDestination(input.address)) return { ok: false, reason: "sms_destination" };
  return { ok: true };
}

export function isMarketable(input: MarketabilityInput): boolean {
  return marketability(input).ok;
}

// ---------------------------------------------------------------------------
// Segments
// ---------------------------------------------------------------------------
export interface SegmentFilter {
  /** Last completed visit more than N days ago (clients who never visited do not match). */
  notVisitedDays?: number | null;
  /** Last completed visit within the last N days. */
  visitedWithinDays?: number | null;
  birthdayThisMonth?: boolean;
  tag?: string | null;
  /** Booked a service whose name or category contains this text (case-insensitive). */
  service?: string | null;
  /** Lifetime spend at least this, in MINOR units of the business currency. */
  minSpendMinor?: number | null;
  /** new = fewer than 2 completed visits; returning = 2 or more. */
  visitorType?: "any" | "new" | "returning";
}

export interface ClientStats {
  visits: number;
  /** Epoch ms of the most recent completed visit; null when none. */
  lastVisitMs: number | null;
  totalSpendMinor: number;
  /** yyyy-MM-dd or null. */
  birthday: string | null;
  tags: string[];
  /** Service names and categories booked (any status except cancelled). */
  services: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function posInt(value: unknown, max: number): number | null {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : null;
}

/** Cleans a filter that arrived from the browser. Unknown keys are dropped. */
export function sanitizeSegment(input: unknown): SegmentFilter {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const visitorType = raw.visitorType === "new" || raw.visitorType === "returning" ? raw.visitorType : "any";
  const minSpend = Math.floor(Number(raw.minSpendMinor));
  const text = (value: unknown, max: number) => {
    const s = String(value ?? "").trim().slice(0, max);
    return s ? s : null;
  };
  return {
    notVisitedDays: posInt(raw.notVisitedDays, 3650),
    visitedWithinDays: posInt(raw.visitedWithinDays, 3650),
    birthdayThisMonth: raw.birthdayThisMonth === true,
    tag: text(raw.tag, 40),
    service: text(raw.service, 60),
    minSpendMinor: Number.isFinite(minSpend) && minSpend > 0 ? Math.min(minSpend, 100_000_000) : null,
    visitorType,
  };
}

/** Month (1-12) of a stored birthday, or null. */
export function birthdayMonth(birthday: string | null | undefined): number | null {
  const match = /^(\d{4}|-)-?(\d{2})-(\d{2})/.exec(String(birthday ?? ""));
  if (!match) return null;
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? month : null;
}

export function birthdayDay(birthday: string | null | undefined): number | null {
  const match = /^(\d{4}|-)-?(\d{2})-(\d{2})/.exec(String(birthday ?? ""));
  if (!match) return null;
  const day = Number(match[3]);
  return day >= 1 && day <= 31 ? day : null;
}

/**
 * Does a client match every filter that is set? `nowMonth` is the month in the
 * business's local time (1-12) so "birthday this month" flips at local midnight.
 */
export function matchesSegment(stats: ClientStats, filter: SegmentFilter, nowMs: number, nowMonth: number): boolean {
  if (filter.notVisitedDays) {
    if (stats.lastVisitMs === null) return false;
    if (nowMs - stats.lastVisitMs <= filter.notVisitedDays * DAY_MS) return false;
  }
  if (filter.visitedWithinDays) {
    if (stats.lastVisitMs === null) return false;
    if (nowMs - stats.lastVisitMs > filter.visitedWithinDays * DAY_MS) return false;
  }
  if (filter.birthdayThisMonth && birthdayMonth(stats.birthday) !== nowMonth) return false;
  if (filter.tag) {
    const wanted = filter.tag.toLowerCase();
    if (!stats.tags.some((tag) => tag.toLowerCase() === wanted)) return false;
  }
  if (filter.service) {
    const wanted = filter.service.toLowerCase();
    if (!stats.services.some((service) => service.toLowerCase().includes(wanted))) return false;
  }
  if (filter.minSpendMinor && stats.totalSpendMinor < filter.minSpendMinor) return false;
  if (filter.visitorType === "new" && stats.visits >= 2) return false;
  if (filter.visitorType === "returning" && stats.visits < 2) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Credits: included allowance first, then prepaid credits; all or nothing.
// Mirrors crm_fund in migration 0038 so the composer can show the same split.
// ---------------------------------------------------------------------------
export interface FundingPlan {
  ok: boolean;
  fromAllowance: number;
  fromCredits: number;
  /** Units still missing when ok = false. */
  shortfall: number;
}

export function planFunding(messages: number, unitsPerMessage: number, allowanceLeft: number, creditBalance: number): FundingPlan {
  const count = Math.max(0, Math.floor(messages));
  const cost = Math.max(1, Math.floor(unitsPerMessage));
  const allowanceMessages = Math.min(count, Math.floor(Math.max(0, allowanceLeft) / cost));
  const fromAllowance = allowanceMessages * cost;
  const fromCredits = count * cost - fromAllowance;
  const balance = Math.max(0, Math.floor(creditBalance));
  return fromCredits <= balance
    ? { ok: true, fromAllowance, fromCredits, shortfall: 0 }
    : { ok: false, fromAllowance, fromCredits, shortfall: fromCredits - balance };
}

/**
 * What comes back for failed messages: credits always; included units only if
 * the refund happens in the same month they were taken (no roll-over).
 */
export function planRefund(
  failed: { fundedAllowance: number; fundedCredits: number; sameMonth: boolean }[]
): { credits: number; allowance: number } {
  let credits = 0;
  let allowance = 0;
  for (const message of failed) {
    credits += Math.max(0, message.fundedCredits);
    if (message.sameMonth) allowance += Math.max(0, message.fundedAllowance);
  }
  return { credits, allowance };
}

// ---------------------------------------------------------------------------
// Limits (revenue / abuse protection).
// ---------------------------------------------------------------------------
export const CRM_LIMITS = {
  maxRecipients: { email: 5000, sms: 2000 } as Record<CrmChannel, number>,
  /** Messages a business may send per rolling 24 hours, per channel. */
  dailyVolume: { email: 20000, sms: 5000 } as Record<CrmChannel, number>,
  campaignsPerHour: 5,
  campaignsPerDay: 20,
  subjectMax: 120,
  emailBodyMax: 5000,
  nameMax: 120,
  buttonLabelMax: 40,
  importMaxRows: 5000,
  importMaxBytes: 2 * 1024 * 1024,
  /** Furthest ahead a campaign may be scheduled. */
  scheduleMaxDays: 60,
} as const;
