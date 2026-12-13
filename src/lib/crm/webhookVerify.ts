/**
 * Resend webhook signatures (Svix scheme). Dependency-free for node --test.
 *
 * signed content = `${svix-id}.${svix-timestamp}.${raw body}`
 * key            = base64-decoded secret after the "whsec_" prefix
 * header         = space-separated "v1,<base64 HMAC-SHA256>" entries
 * Timestamps older/newer than 5 minutes are refused (replay protection).
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

export function svixSignature(secret: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
}

export function verifySvix(
  secret: string | undefined,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): boolean {
  if (!secret || !headers.id || !headers.timestamp || !headers.signature) return false;
  const ts = Number(headers.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > WEBHOOK_TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(svixSignature(secret, headers.id, headers.timestamp, body));
  return headers.signature.split(" ").some((entry) => {
    const [version, sig] = entry.split(",");
    if (version !== "v1" || !sig) return false;
    const provided = Buffer.from(sig);
    return provided.length === expected.length && timingSafeEqual(provided, expected);
  });
}
