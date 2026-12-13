import { NextResponse } from "next/server";
import React from "react";
import { createHash, createPublicKey, verify as verifySignature, type JsonWebKey } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { LifecycleEmail } from "@/emails/LifecycleEmail";
import { DEFAULT_LOCALE, toLocale, type Locale } from "@/lib/i18n/config";
import { makeT } from "@/lib/i18n/t";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { OTP_SEND_LIMITS, otpMinutesLeft, otpType, webhookSigningInput, webhookTimestampFresh } from "@/lib/neonAuthWebhook";
import { clearPasswordBeforeProof } from "@/lib/verifyLaterServer";

/**
 * Neon Auth webhook (OPTIONAL - only active once the owner subscribes this URL
 * to `send.otp` in Neon: Settings > Better Auth > Webhooks).
 *
 * With it, every 6-digit code is emailed by us, not by Neon's shared mailer:
 *   - in Turkan Abla's voice, EN/TR, saying plainly what the code is for and
 *     "did not ask for this? ignore it - nothing happens unless it is entered";
 *   - never with anything a customer typed (no job, no name);
 *   - with hard limits per address and per requesting IP, so the sign-up and
 *     resend endpoints cannot be used to flood someone's inbox. Over a limit
 *     the code is simply not sent (Neon still answers the browser 200).
 *     Without this webhook the limits in /api/account/verification are
 *     advisory only (the browser asks Neon for the code itself).
 *   - for every code it applies to ALL accounts, business sign-in codes
 *     included (Neon stops sending its own email once send.otp is on);
 *   - before a code exists, the password of an unproved customer account is
 *     removed (clearPasswordBeforeProof).
 *
 * Every request is checked against Neon Auth's published keys (Ed25519
 * detached JWS) and must be under 5 minutes old; a repeated event id is
 * acknowledged without sending again.
 */

export const dynamic = "force-dynamic";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com";

type Jwk = JsonWebKey & { kid?: string };
let jwksCache: { keys: Jwk[]; at: number } | null = null;

async function signingKey(kid: string): Promise<Jwk | null> {
  const base = process.env.NEON_AUTH_BASE_URL;
  if (!base || !kid) return null;
  const fresh = jwksCache && Date.now() - jwksCache.at < 10 * 60 * 1000;
  let key = fresh ? jwksCache!.keys.find((k) => k.kid === kid) : undefined;
  if (!key) {
    const response = await fetch(`${base.replace(/\/$/, "")}/.well-known/jwks.json`, { cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { keys?: Jwk[] };
    jwksCache = { keys: Array.isArray(data.keys) ? data.keys : [], at: Date.now() };
    key = jwksCache.keys.find((k) => k.kid === kid);
  }
  return key ?? null;
}

async function verified(request: Request, rawBody: string): Promise<boolean> {
  const header = (name: string) => request.headers.get(`x-neon-${name}`) || request.headers.get(`neon-better-auth-${name}`) || "";
  const timestamp = header("timestamp");
  if (!webhookTimestampFresh(timestamp, Date.now())) return false;
  const parts = webhookSigningInput(header("signature"), timestamp, rawBody);
  if (!parts) return false;
  const jwk = await signingKey(header("signature-kid"));
  if (!jwk) return false;
  try {
    return verifySignature(null, Buffer.from(parts.signingInput), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts.signature, "base64url"));
  } catch {
    return false;
  }
}

async function underLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  try {
    await enforceDurableRateLimit(key, limit, windowMs);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lets Neon's retry of this event through again after OUR delivery failed
 * (the duplicate check claims the event id before sending). Same key hashing
 * as enforceDurableRateLimit.
 */
async function releaseEventClaim(eventId: string): Promise<void> {
  if (!eventId) return;
  const id = createHash("sha256").update(`neon-webhook-event:${eventId}`).digest("hex");
  await getSupabaseAdmin().sql(`delete from public.rate_limits where id = $1`, [id]).catch(() => undefined);
}

async function localeFor(email: string): Promise<Locale> {
  try {
    const { data } = await getSupabaseAdmin().from("profiles").select("extra").eq("email", email).maybeSingle();
    const extra = (data?.extra && typeof data.extra === "object" ? data.extra : {}) as Record<string, unknown>;
    return extra.locale ? toLocale(extra.locale) : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!(await verified(request, rawBody))) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  const eventId = String(event.event_id || "");
  // Retries carry the same id: acknowledge, never send twice.
  if (eventId && !(await underLimit(`neon-webhook-event:${eventId}`, 1, 24 * 60 * 60 * 1000))) return NextResponse.json({ ok: true, duplicate: true });

  if (event.event_type !== "send.otp") return NextResponse.json({ ok: true });

  const user = (event.user && typeof event.user === "object" ? event.user : {}) as Record<string, unknown>;
  const data = (event.event_data && typeof event.event_data === "object" ? event.event_data : {}) as Record<string, unknown>;
  const email = String(user.email || "").trim().toLowerCase();
  const code = String(data.otp_code || "");
  const type = otpType(data.otp_type);
  if (!email || !/^\d{4,8}$/.test(code) || !type || data.delivery_preference === "sms") return NextResponse.json({ ok: true, skipped: true });

  // A code is about to exist for this address: if the account is still
  // unproved and is a customer (or has no profile), its password goes NOW,
  // before anyone can prove the inbox with this code - whichever page or API
  // asked for it. Never business, staff or admin accounts. Best effort.
  const userId = typeof user.id === "string" ? user.id : "";
  if (user.email_verified !== true && /^[0-9a-f-]{36}$/i.test(userId)) {
    await clearPasswordBeforeProof(getSupabaseAdmin(), { uid: userId }).catch((error: unknown) => {
      console.error("[neon-auth webhook] password clear failed:", error instanceof Error ? error.message : error);
    });
  }

  const ip = String(data.ip_address || "unknown");
  const allowed =
    (await underLimit(`otp-mail-email-hour:${email}`, OTP_SEND_LIMITS.perEmailPerHour, 60 * 60 * 1000)) &&
    (await underLimit(`otp-mail-email-day:${email}`, OTP_SEND_LIMITS.perEmailPerDay, 24 * 60 * 60 * 1000)) &&
    (await underLimit(`otp-mail-ip-hour:${ip}`, OTP_SEND_LIMITS.perIpPerHour, 60 * 60 * 1000)) &&
    (type !== "email-verification" || (await underLimit(`otp-mail-verify-day:${email}`, OTP_SEND_LIMITS.verificationPerEmailPerDay, 24 * 60 * 60 * 1000)));
  if (!allowed) return NextResponse.json({ ok: true, limited: true });

  if (!process.env.RESEND_API_KEY) {
    console.error("[neon-auth webhook] RESEND_API_KEY is not set: a code could not be delivered");
    await releaseEventClaim(eventId);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  const locale = await localeFor(email);
  const t = makeT(verifyMessages, locale);
  const minutes = otpMinutesLeft(data.expires_at, Date.now());
  const isVerify = type === "email-verification";
  try {
    await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [email],
      subject: t(isVerify ? "email.otp.subject.verify" : type === "sign-in" ? "email.otp.subject.signin" : "email.otp.subject.reset", { code }),
      react: React.createElement(LifecycleEmail, {
        locale,
        previewText: t(isVerify ? "email.otp.heading.verify" : "email.otp.heading.signin"),
        heroImage: "vogue_booking_confirm.jpg",
        heroAlt: "",
        eyebrow: "Turkan Abla",
        heading: t(isVerify ? "email.otp.heading.verify" : "email.otp.heading.signin"),
        intro: t(isVerify ? "email.otp.body.verify" : "email.otp.body.signin", { minutes }),
        detailsTitle: t("code.label"),
        details: [{ label: t("code.label"), value: code }],
        note: t("email.otp.notYou"),
        outro: `${t("email.otp.never")} ${APP_URL.replace(/^https?:\/\//, "")}`,
      }),
    });
  } catch (error) {
    console.error("[neon-auth webhook] code email failed:", error instanceof Error ? error.message : error);
    await releaseEventClaim(eventId);
    return NextResponse.json({ ok: false }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
