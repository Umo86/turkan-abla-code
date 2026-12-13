/**
 * CRM marketing SMS rules: segment counting (what a text costs), where we
 * will send marketing texts, the opt-out suffix and quiet hours.
 *
 * Dependency-free (relative .ts imports only) so node --test can load it.
 */

import { isAllowedSmsDestination } from "../smsDestinations.ts";

// GSM 03.38 basic character set. Anything outside this (and the extension
// table below) forces the whole message into UCS-2, which drops a segment
// from 160 to 70 characters - Turkish ş, ğ, ı, İ, ç (lowercase) are NOT in
// the basic set, so a Turkish text is usually Unicode.
const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
// Extension table: each costs TWO septets (escape + char).
const GSM_EXTENDED = "^{}\\[~]|€\f";

const BASIC_SET = new Set(Array.from(GSM_BASIC));
const EXTENDED_SET = new Set(Array.from(GSM_EXTENDED));

export type SmsEncoding = "GSM-7" | "UCS-2";

export interface SmsSegmentInfo {
  encoding: SmsEncoding;
  /** Characters as the user counts them. */
  characters: number;
  /** Septets (GSM-7) or UTF-16 code units (UCS-2) actually billed. */
  units: number;
  segments: number;
  /** Units per segment for this encoding when the message is multipart. */
  perSegment: number;
  /** Units left before the next segment starts. */
  remainingInSegment: number;
}

export function isGsm7(text: string): boolean {
  for (const ch of Array.from(text)) {
    if (!BASIC_SET.has(ch) && !EXTENDED_SET.has(ch)) return false;
  }
  return true;
}

/**
 * How many SMS segments a body costs. Single message: 160 GSM-7 septets or 70
 * UCS-2 units. Multipart: 153 / 67 per segment (the rest is the UDH header).
 */
export function smsSegments(text: string): SmsSegmentInfo {
  const value = String(text ?? "");
  const characters = Array.from(value).length;
  if (isGsm7(value)) {
    let units = 0;
    for (const ch of Array.from(value)) units += EXTENDED_SET.has(ch) ? 2 : 1;
    const segments = units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153);
    const perSegment = segments > 1 ? 153 : 160;
    return { encoding: "GSM-7", characters, units, segments, perSegment, remainingInSegment: segments === 0 ? 160 : segments * perSegment - units };
  }
  // UCS-2 counts UTF-16 code units: an emoji outside the BMP costs two.
  const units = value.length;
  const segments = units === 0 ? 0 : units <= 70 ? 1 : Math.ceil(units / 67);
  const perSegment = segments > 1 ? 67 : 70;
  return { encoding: "UCS-2", characters, units, segments, perSegment, remainingInSegment: segments === 0 ? 70 : segments * perSegment - units };
}

/** Longest marketing SMS we accept, in segments (cost guard). */
export const MAX_SMS_SEGMENTS = 4;
/** Body (before the opt-out suffix) character cap. */
export const MAX_SMS_BODY_CHARS = 480;

/**
 * Every marketing text names who it is from and how to stop it (PECR reg 23;
 * the sender ID alone is "TurkanAbla", so the business is named in the body).
 */
export function smsOptOutSuffix(businessName: string, optOutUrl: string, locale: "en" | "tr" = "en"): string {
  const name = String(businessName || "").trim().slice(0, 40) || "Turkan Abla";
  const url = optOutUrl.replace(/^https?:\/\//, "");
  return locale === "tr" ? `\n${name}. Ret: ${url}` : `\n${name}. Opt out: ${url}`;
}

/**
 * SMS bodies are not personalised, so every recipient pays the same: the
 * cost shown in the composer is the cost charged. {businessName} is filled
 * in; {firstName} (allowed in email) is dropped.
 */
export function smsBodyText(body: string, businessName: string): string {
  return String(body ?? "")
    .replace(/\{businessName\}/g, String(businessName || "").trim())
    .replace(/,?\s?\{firstName\}/g, "")
    .trim();
}

/** The full text that goes to the provider. */
export function composeMarketingSms(body: string, businessName: string, optOutUrl: string, locale: "en" | "tr" = "en"): string {
  return `${smsBodyText(body, businessName)}${smsOptOutSuffix(businessName, optOutUrl, locale)}`;
}

/**
 * Where CRM MARKETING texts may go: UK and EU/EEA mobiles only.
 *
 * DECISION (2026-11): Turkish numbers (+90) are refused for marketing SMS.
 * Turkish law (6563 + the Commercial Electronic Messages regulation) requires
 * every commercial SMS to a Turkish number to be registered on İYS (İleti
 * Yönetim Sistemi) under the SENDING business's own İYS account, and a
 * marketing alphanumeric sender must be registered locally (BTK). Our shared
 * "TurkanAbla" sender cannot satisfy that on behalf of each business, and
 * unregistered traffic is filtered or fined. Transactional reminders are
 * unaffected (smsDestinations.ts still allows +905 for those).
 */
export function isMarketingSmsDestination(phone: unknown): boolean {
  const value = String(phone ?? "").trim();
  if (!isAllowedSmsDestination(value)) return false;
  if (value.startsWith("+90")) return false;
  return true;
}

/** Why a number cannot get a marketing text, for counts in the composer. */
export function smsExclusionReason(phone: unknown): "none" | "missing" | "turkey" | "not_allowed" {
  const value = String(phone ?? "").trim();
  if (!value) return "missing";
  if (/^\+90/.test(value)) return "turkey";
  return isMarketingSmsDestination(value) ? "none" : "not_allowed";
}

// ---------------------------------------------------------------------------
// Quiet hours: no marketing texts 21:00-08:00 in the recipient's local time.
// We know the recipient's number, so the calling code picks the zone; a
// number we cannot place falls back to the business's country.
// ---------------------------------------------------------------------------
export const QUIET_START_HOUR = 21;
export const QUIET_END_HOUR = 8;

const COUNTRY_TZ: Record<string, string> = {
  GB: "Europe/London", IE: "Europe/Dublin", PT: "Europe/Lisbon", IS: "Atlantic/Reykjavik",
  TR: "Europe/Istanbul",
  FR: "Europe/Paris", DE: "Europe/Berlin", NL: "Europe/Amsterdam", BE: "Europe/Brussels", LU: "Europe/Luxembourg",
  ES: "Europe/Madrid", IT: "Europe/Rome", AT: "Europe/Vienna", CH: "Europe/Zurich", LI: "Europe/Vaduz",
  DK: "Europe/Copenhagen", SE: "Europe/Stockholm", NO: "Europe/Oslo", PL: "Europe/Warsaw", CZ: "Europe/Prague",
  SK: "Europe/Bratislava", HU: "Europe/Budapest", SI: "Europe/Ljubljana", HR: "Europe/Zagreb", MT: "Europe/Malta",
  FI: "Europe/Helsinki", EE: "Europe/Tallinn", LV: "Europe/Riga", LT: "Europe/Vilnius", GR: "Europe/Athens",
  CY: "Asia/Nicosia", BG: "Europe/Sofia", RO: "Europe/Bucharest",
};

const CALLING_CODE_COUNTRY: [string, string][] = [
  ["44", "GB"], ["353", "IE"], ["351", "PT"], ["354", "IS"], ["90", "TR"], ["33", "FR"], ["49", "DE"], ["31", "NL"],
  ["32", "BE"], ["352", "LU"], ["34", "ES"], ["39", "IT"], ["43", "AT"], ["41", "CH"], ["423", "LI"], ["45", "DK"],
  ["46", "SE"], ["47", "NO"], ["48", "PL"], ["420", "CZ"], ["421", "SK"], ["36", "HU"], ["386", "SI"], ["385", "HR"],
  ["356", "MT"], ["358", "FI"], ["372", "EE"], ["371", "LV"], ["370", "LT"], ["30", "GR"], ["357", "CY"], ["359", "BG"],
  ["40", "RO"],
];

export function timeZoneForCountry(country: unknown): string {
  const code = String(country ?? "").toUpperCase();
  return COUNTRY_TZ[code] || "Europe/London";
}

export function countryForPhone(phone: unknown): string | null {
  const digits = String(phone ?? "").trim().replace(/^\+/, "");
  const match = [...CALLING_CODE_COUNTRY].sort((a, b) => b[0].length - a[0].length).find(([code]) => digits.startsWith(code));
  return match ? match[1] : null;
}

/** Local wall-clock hour (0-23) in a time zone. */
export function localHour(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return Number.isFinite(hour) ? hour % 24 : 12;
}

export function isQuietHour(hour: number): boolean {
  return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR;
}

/** True when it is 21:00-08:00 for this recipient (by number, else business country). */
export function isQuietHoursFor(date: Date, phone: unknown, businessCountry: unknown): boolean {
  const country = countryForPhone(phone) || String(businessCountry || "GB");
  return isQuietHour(localHour(date, timeZoneForCountry(country)));
}
