/**
 * Signed opt-out tokens for CRM messages.
 *
 * A token names ONE client and ONE channel; the HMAC stops anyone opting out
 * other people by guessing ids. Keyed with EMAIL_UNSUBSCRIBE_SECRET (the same
 * secret the platform mailing-list link uses) but domain-separated, so a
 * platform unsubscribe signature can never be replayed as a CRM one or vice
 * versa.
 *
 *   email: <22-char client id><22-char signature>   (/api/crm/unsubscribe?t=)
 *   sms:   <22-char client id><12-char signature>   (/o/<token> - short, it
 *          has to fit in a text; 72 bits is plenty against online guessing)
 *
 * Server-only in practice (node:crypto), dependency-free for node --test.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export type TokenChannel = "email" | "sms";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIG_LENGTH: Record<TokenChannel, number> = { email: 22, sms: 12 };

function secret(): string {
  const value = process.env.EMAIL_UNSUBSCRIBE_SECRET || "";
  if (!value) throw new Error("EMAIL_UNSUBSCRIBE_SECRET is not configured. Set it to a long random string.");
  return value;
}

function uuidToB64(uuid: string): string {
  return Buffer.from(uuid.replace(/-/g, ""), "hex").toString("base64url");
}

function b64ToUuid(value: string): string | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(value)) return null;
  const hex = Buffer.from(value, "base64url").toString("hex");
  if (hex.length !== 32) return null;
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return UUID.test(uuid) ? uuid : null;
}

function signature(clientId: string, channel: TokenChannel): string {
  return createHmac("sha256", secret())
    .update(`crm-optout:v1:${channel}:${clientId.toLowerCase()}`)
    .digest("base64url")
    .slice(0, SIG_LENGTH[channel]);
}

export function optOutToken(clientId: string, channel: TokenChannel): string {
  if (!UUID.test(clientId)) throw new Error("optOutToken needs a client uuid.");
  return `${uuidToB64(clientId)}${signature(clientId, channel)}`;
}

/** The client id a token names, or null when it is malformed or forged. */
export function verifyOptOutToken(token: unknown, channel: TokenChannel): string | null {
  const value = String(token ?? "");
  if (value.length !== 22 + SIG_LENGTH[channel]) return null;
  const clientId = b64ToUuid(value.slice(0, 22));
  if (!clientId) return null;
  const expected = Buffer.from(signature(clientId, channel));
  const provided = Buffer.from(value.slice(22));
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  return clientId;
}

export function emailUnsubscribeUrl(origin: string, clientId: string): string {
  return `${origin.replace(/\/+$/, "")}/api/crm/unsubscribe?t=${optOutToken(clientId, "email")}`;
}

export function smsOptOutUrl(origin: string, clientId: string): string {
  return `${origin.replace(/\/+$/, "")}/o/${optOutToken(clientId, "sms")}`;
}
