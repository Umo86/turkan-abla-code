/**
 * Pure helpers for the Neon Auth (Managed Better Auth) webhook - signature
 * input and OTP send limits. Import-free so node --test loads it.
 *
 * Signature (https://neon.com/docs/auth/guides/webhooks): detached JWS
 * "header..signature", EdDSA (Ed25519); the signed payload is
 * base64url(timestamp + "." + base64url(rawBody)).
 */

export const WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;

export type WebhookSignatureParts = { header: string; signature: string; signingInput: string };

function base64url(text: string): string {
  // Buffer exists in Node; this module is only used on the server and in tests.
  return Buffer.from(text, "utf8").toString("base64url");
}

/** Splits a detached JWS and builds the exact bytes that were signed. Null if malformed. */
export function webhookSigningInput(signatureHeader: string, timestamp: string, rawBody: string): WebhookSignatureParts | null {
  const parts = signatureHeader.split(".");
  if (parts.length !== 3 || !parts[0] || parts[1] !== "" || !parts[2]) return null;
  if (!/^\d{10,16}$/.test(timestamp)) return null;
  const signaturePayloadB64 = base64url(`${timestamp}.${base64url(rawBody)}`);
  return { header: parts[0], signature: parts[2], signingInput: `${parts[0]}.${signaturePayloadB64}` };
}

export function webhookTimestampFresh(timestamp: string, now: number): boolean {
  const at = Number(timestamp);
  return Number.isFinite(at) && Math.abs(now - at) <= WEBHOOK_MAX_AGE_MS;
}

/** Codes delivered per address and per requesting IP, whatever the code is for. */
export const OTP_SEND_LIMITS = {
  perEmailPerHour: 6,
  perEmailPerDay: 12,
  perIpPerHour: 20,
  /** Confirmation codes (the verify-later email) are stricter. */
  verificationPerEmailPerDay: 5,
} as const;

export type OtpType = "sign-in" | "email-verification" | "forget-password";

export function otpType(value: unknown): OtpType | null {
  return value === "sign-in" || value === "email-verification" || value === "forget-password" ? value : null;
}

export function otpMinutesLeft(expiresAt: unknown, now: number): number {
  const at = new Date(String(expiresAt)).getTime();
  if (!Number.isFinite(at)) return 10;
  return Math.max(1, Math.round((at - now) / 60000));
}
