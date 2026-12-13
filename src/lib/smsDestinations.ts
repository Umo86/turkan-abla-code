/**
 * Where we are willing to send a text.
 *
 * SMS costs money per message and some destinations cost a great deal: toll
 * fraud ("SMS pumping") works by getting a platform to text premium-rate or
 * high-cost international numbers the attacker is paid for. Every number we
 * text is either typed in by a customer or by a business, so neither is
 * trusted. Only the markets we serve are allowed - the UK, Turkey and the
 * EU/EEA (src/lib/markets.ts) - and in the UK and Turkey only MOBILE ranges,
 * which is where every genuine recipient is anyway.
 *
 * Dependency-free so node --test can pin it.
 */

import { WORLD_CALLING_CODES } from "./worldCountries.ts";

/**
 * Country calling codes for the EU/EEA markets (EU_MARKET_COUNTRY_CODES), plus
 * Gibraltar (UK market, +350) and Iceland (+354: no longer a business country,
 * kept so existing numbers stay valid).
 */
export const EU_EEA_CALLING_CODES: readonly string[] = [
  "350", // GI
  "43", // AT
  "32", // BE
  "359", // BG
  "385", // HR
  "357", // CY
  "420", // CZ
  "45", // DK
  "372", // EE
  "358", // FI
  "33", // FR
  "49", // DE
  "30", // GR
  "36", // HU
  "353", // IE
  "39", // IT
  "371", // LV
  "370", // LT
  "352", // LU
  "356", // MT
  "31", // NL
  "48", // PL
  "351", // PT
  "40", // RO
  "421", // SK
  "386", // SI
  "34", // ES
  "46", // SE
  "354", // IS
  "423", // LI
  "47", // NO
  "41", // CH
];

/**
 * Is this E.164 number a destination we text?
 *  - UK (+44): mobiles only (+447), excluding 070 personal numbers and 076
 *    pagers, both classic premium/fraud ranges.
 *  - Turkey (+90): mobiles only (+905).
 *  - EU/EEA: the country's code, with a plausible E.164 length.
 * Everything else - other countries, premium and special-service ranges,
 * malformed input - is refused.
 */
export function isAllowedSmsDestination(phone: unknown): boolean {
  const value = String(phone ?? "").trim();
  if (!/^\+[1-9]\d{6,14}$/.test(value)) return false;
  const digits = value.slice(1);
  if (digits.startsWith("44")) {
    return /^447\d{9}$/.test(digits) && !/^44(70|76)/.test(digits);
  }
  if (digits.startsWith("90")) {
    return /^905\d{9}$/.test(digits);
  }
  // Longest code first so +421 (SK) is not read as +42x / +4.
  const code = [...EU_EEA_CALLING_CODES]
    .sort((a, b) => b.length - a.length)
    .find((candidate) => digits.startsWith(candidate));
  if (!code) return false;
  const national = digits.slice(code.length);
  return national.length >= 6 && national.length <= 12;
}

/**
 * Is this E.164 number acceptable as a stored contact number?
 *
 * Looser than isAllowedSmsDestination - a salon's landline is a fine contact
 * number even though we never text it. Anyone in any country may sign up
 * (5 Dec 2026), so any country's number is accepted: it must start with a
 * real calling code (src/lib/worldCountries.ts) and have a plausible length.
 * Never a UK premium-rate (09), personal (070), pager (076) or revenue-share
 * (084/087) range, nor Turkish premium (900) numbers. Storing a number never
 * means we text it: texts still go only where isAllowedSmsDestination says.
 */
export function isAllowedContactPhone(phone: unknown): boolean {
  const value = String(phone ?? "").trim();
  if (!/^\+[1-9]\d{6,14}$/.test(value)) return false;
  const digits = value.slice(1);
  if (digits.startsWith("44")) return /^44\d{9,10}$/.test(digits) && !/^44(9|70|76|84|87)/.test(digits);
  if (digits.startsWith("90")) return /^90\d{10}$/.test(digits) && !/^90(900|8)/.test(digits);
  if (isAllowedSmsDestination(value)) return true;
  const code = CALLING_CODES_LONGEST_FIRST.find((candidate) => digits.startsWith(candidate));
  if (!code) return false;
  const national = digits.slice(code.length);
  return national.length >= 4 && national.length <= 13;
}

/** Every real calling code, digits only, longest first so +1868 is not read as +1. */
const CALLING_CODES_LONGEST_FIRST: readonly string[] = WORLD_CALLING_CODES
  .map((code) => code.slice(1))
  .sort((a, b) => b.length - a.length);
