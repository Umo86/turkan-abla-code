/**
 * Transactional SMS via Infobip - the platform's ONE app-level SMS provider.
 *
 * This replaced TextLocal, which never sent a message in production. There is
 * exactly one SMS entry point in the app: `sendSms()` below. Call sites are
 * the reminder cron, the manual "send reminder" button, and the booking
 * confirmation text.
 *
 * NOT an auth channel. This module REFUSES anything that looks like a
 * one-time passcode (see isAuthCodeMessage): verification codes are Supabase
 * Auth's job, and this project's standing rule is that auth codes go by email
 * only. See supabase/config.toml and .env.example.
 *
 * Deliberately dependency-free - no `@/` imports, and no `import "server-only"`
 * either, because `node --test` type-strips this module and can resolve
 * neither. Same rule as plans.ts and availability.ts. Nothing leaks client-side
 * as a result: INFOBIP_* are not NEXT_PUBLIC_, so Next never inlines them into
 * a browser bundle - a client import would just see `undefined` and skip.
 */

import { isAllowedSmsDestination } from "./smsDestinations.ts";

/**
 * Alphanumeric sender ID. Max 11 characters, and for UK traffic it must be
 * PRE-REGISTERED with Infobip (they reject unregistered alpha senders outright
 * rather than falling back to a number), so do not invent a new one here
 * without registering it first.
 */
export const DEFAULT_SENDER = "TurkanAbla";
export const SENDER_MAX_LENGTH = 11;

/** Infobip's send endpoint, appended to the account's own base URL. */
export const SEND_PATH = "/sms/2/text/advanced";

/** Longest body we will hand to the provider; longer texts bill as multipart. */
const MAX_BODY_LENGTH = 480;

/** How far ahead of the appointment the reminder SMS goes out, by default. */
export const DEFAULT_SMS_LEAD_HOURS = 2;

/**
 * `status.groupName` values that mean Infobip ACCEPTED the message. Anything
 * else - REJECTED, UNDELIVERABLE, or a group we have never seen - is a
 * failure, so the caller refunds the prepaid credit.
 */
const ACCEPTED_STATUS_GROUPS = new Set(["PENDING", "DELIVERED"]);

export interface InfobipMessageStatus {
  groupName?: string;
  name?: string;
  description?: string;
}

/**
 * Infobip base URLs are PER ACCOUNT (e.g. https://z4r1rw.api.infobip.com), and
 * the dashboard shows the value in several shapes depending on where you copy
 * it from - bare host, with scheme, with a trailing slash. All of them are
 * accepted here and normalised to a scheme-ful, slash-free origin.
 *
 * The scheme is always forced to https: Infobip does not serve the API over
 * plain http, and an API key must never travel unencrypted.
 */
export function normaliseBaseUrl(raw: string | null | undefined): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";
  const withoutScheme = trimmed.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, "");
  const host = withoutScheme.replace(/\/+$/, "");
  return host ? `https://${host}` : "";
}

export function infobipBaseUrl(): string {
  return normaliseBaseUrl(process.env.INFOBIP_BASE_URL);
}

export function infobipSender(): string {
  return (process.env.INFOBIP_SENDER || DEFAULT_SENDER).slice(0, SENDER_MAX_LENGTH);
}

/** Both halves are needed: a base URL without a key 401s, a key without a base URL has nowhere to go. */
export function isSmsConfigured(): boolean {
  return Boolean(infobipBaseUrl() && process.env.INFOBIP_API_KEY);
}

/** Simulates the send without touching the network, for exercising the reminder path. */
export function isSmsTestMode(): boolean {
  return process.env.INFOBIP_TEST_MODE === "true";
}

/**
 * How long before an appointment the SMS reminder is due, in milliseconds.
 * SMS_REMINDER_LEAD_HOURS overrides the 2-hour tier promise; anything absent,
 * unparseable or out of range falls back to the default rather than producing
 * a window of zero (which would send nothing) or of weeks (which would send
 * everything at once).
 */
export function smsReminderLeadMs(): number {
  const raw = Number(process.env.SMS_REMINDER_LEAD_HOURS);
  const hours = Number.isFinite(raw) && raw > 0 && raw <= 168 ? raw : DEFAULT_SMS_LEAD_HOURS;
  return Math.round(hours * 60 * 60 * 1000);
}

/**
 * Infobip wants international format WITHOUT the leading + (447911123456).
 * Everything else about the number is validated before we get here.
 */
export function toInfobipDestination(phone: string): string {
  return String(phone ?? "").trim().replace(/^\+/, "");
}

export function isValidE164(phone: string): boolean {
  return /^\+[1-9]\d{6,14}$/.test(String(phone ?? "").trim());
}

/**
 * Does this body look like an authentication message?
 *
 * Matches the word "otp", the phrases "verification code" / "doğrulama kodu",
 * and - for transactional sends - any bare six-digit run, the shape of every
 * OTP this app has ever shown. Reminder copy never contains six consecutive
 * digits: dates are 2026-08-10 and times are 15:30.
 *
 * Marketing copy legitimately can (a phone number in the message, "20% off
 * until 311025"...), so the marketing path keeps only the keyword checks: it
 * must never carry a code either, but a digit run alone is not evidence there.
 */
export function isAuthCodeMessage(body: string, context: "transactional" | "marketing" = "transactional"): boolean {
  const text = String(body ?? "");
  if (/\botp\b/iu.test(text)) return true;
  if (/verification\s+code/iu.test(text)) return true;
  if (/doğrulama\s+kodu/iu.test(text)) return true;
  if (context === "transactional" && /(?<![0-9])[0-9]{6}(?![0-9])/u.test(text)) return true;
  return false;
}

/** The first message's status block, or null if the payload is not the shape we expect. */
export function messageStatusOf(payload: unknown): InfobipMessageStatus | null {
  const messages = (payload as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const status = (messages[0] as { status?: unknown } | null)?.status;
  if (!status || typeof status !== "object") return null;
  return status as InfobipMessageStatus;
}

/** PENDING/DELIVERED = accepted. Anything else - including a missing status - is a refusal. */
export function isAcceptedStatus(status: InfobipMessageStatus | null): boolean {
  if (!status) return false;
  return ACCEPTED_STATUS_GROUPS.has(String(status.groupName ?? "").toUpperCase());
}

/**
 * status.name and status.description are the ONLY useful diagnostics Infobip
 * gives for a refusal, so both go into the thrown error.
 */
export function statusErrorMessage(status: InfobipMessageStatus | null): string {
  if (!status) return "Infobip returned no message status.";
  const parts = [
    status.groupName ? `group ${status.groupName}` : "",
    status.name ? String(status.name) : "",
    status.description ? String(status.description) : "",
  ].filter(Boolean);
  return `Infobip refused the message${parts.length ? ` (${parts.join(": ")})` : ""}.`;
}

/**
 * POSTs one message to Infobip.
 *
 * The Authorization header is `App <key>` - the literal word "App", a space,
 * then the key. Bearer, Basic, or the bare key all come back 401 with a body
 * that says nothing useful, so this is the first thing to check when sends
 * fail with no explanation.
 *
 * A 200 does NOT mean the message went anywhere: Infobip answers 200 and puts
 * the verdict in messages[0].status, so the per-message status is checked too.
 */
async function postToInfobip(destination: string, body: string, notifyUrl?: string): Promise<string | undefined> {
  const response = await fetch(`${infobipBaseUrl()}${SEND_PATH}`, {
    method: "POST",
    headers: {
      // Literal "App " prefix - see above.
      Authorization: `App ${process.env.INFOBIP_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      messages: [
        {
          destinations: [{ to: destination }],
          from: infobipSender(),
          text: body,
          // Delivery reports for CRM marketing texts (/api/webhooks/infobip).
          ...(notifyUrl ? { notifyUrl, notifyContentType: "application/json" } : {}),
        },
      ],
    }),
  });

  const payload = (await response.json().catch(() => null)) as unknown;

  if (!response.ok) {
    const detail =
      (payload as { requestError?: { serviceException?: { text?: string } } } | null)?.requestError
        ?.serviceException?.text || "";
    throw new Error(`Infobip send failed with HTTP ${response.status}${detail ? ` (${detail})` : ""}.`);
  }

  const status = messageStatusOf(payload);
  if (!isAcceptedStatus(status)) throw new Error(statusErrorMessage(status));
  const messageId = ((payload as { messages?: { messageId?: unknown }[] } | null)?.messages?.[0]?.messageId);
  return typeof messageId === "string" ? messageId : undefined;
}

/**
 * Sends one SMS.
 *
 * Same signature the old TextLocal module had, so no call site changed shape:
 * a skipped send resolves with `sent: false` and a reason, a send the provider
 * REFUSED throws - which is what tells the caller to refund the SMS credit.
 */
export async function sendSms(
  to: string,
  body: string,
  options?: { context?: "transactional" | "marketing"; notifyUrl?: string }
): Promise<{ sent: boolean; skipped?: string; messageId?: string; testMode?: boolean }> {
  const text = String(body ?? "").slice(0, MAX_BODY_LENGTH);
  const context = options?.context === "marketing" ? "marketing" : "transactional";

  // Refuse before any configuration check, so this fails loudly in every
  // environment rather than looking like an unconfigured no-op in dev.
  if (isAuthCodeMessage(text, context)) {
    throw new Error(
      "Refusing to send an authentication code by SMS. Auth codes are email-only on this platform - use Supabase Auth."
    );
  }

  if (!isSmsConfigured()) return { sent: false, skipped: "sms-not-configured" };

  const phone = String(to ?? "").trim();
  if (!isValidE164(phone)) return { sent: false, skipped: "invalid-phone" };
  // Toll-fraud guard: only our markets, and only mobile ranges in UK/TR.
  if (!isAllowedSmsDestination(phone)) return { sent: false, skipped: "destination-not-allowed" };

  if (isSmsTestMode()) {
    // Simulated: the API is never called, nothing is billed, nobody is texted.
    console.info(`[infobip] TEST MODE - not sending to ${phone}: ${text}`);
    return { sent: true, testMode: true };
  }

  const messageId = await postToInfobip(toInfobipDestination(phone), text, options?.notifyUrl);
  return { sent: true, ...(messageId ? { messageId } : {}) };
}
