"use client";

import { createClient } from "@/utils/supabase/client";
import { sendEmailVerificationCode, verifyEmailOtpWithSupabase } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { EMAIL_UNVERIFIED_CODE, MAX_REFRESH_WAIT_MS, NO_SESSION_ID, SESSION_HEADER, SESSION_REFRESH_CODE } from "@/lib/verifyLater";

/**
 * Browser side of "verify later". The server decides everything
 * (requireServerUser + /api/account/verification); this only talks to it and
 * to Neon Auth, and tells the page when the email became confirmed.
 */

export interface VerificationStatus {
  verified: boolean;
  email: string;
  hasProfile: boolean;
  canChangeEmail: boolean;
  outcome: "kept" | "wiped" | "none" | null;
  releasedJobs: number;
  /** Set while "Is this you?" waits for an answer (details kept from the registering browser). */
  confirmKeep: { firstName: string; jobCategory: string } | null;
}

export type ConfirmResult =
  | { ok: true; outcome: "kept" | "wiped" | "none" | null; releasedJobs: number; hasProfile: boolean }
  | { ok: false; reason: "invalid_code" | "signed_out" | "failed" };

export const EMAIL_VERIFIED_EVENT = "ta:email-verified";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The pause before refreshing after "session_refresh": the server's
 * retryAfterMs (capped at MAX_REFRESH_WAIT_MS), else the old 300/900 ms. */
export function refreshPauseMs(retryAfterMs: unknown, attempt: number): number {
  if (typeof retryAfterMs === "number" && Number.isFinite(retryAfterMs)) {
    return Math.min(MAX_REFRESH_WAIT_MS, Math.max(0, retryAfterMs));
  }
  return attempt === 0 ? 300 : 900;
}

/** A token minted NOW (the adapter otherwise hands back a cached one). */
export async function freshAccessToken(force = false): Promise<string | null> {
  const supabase = createClient();
  const { data } = force ? await supabase.auth.getSession({ forceFetch: true }) : await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * The Better Auth session id behind the current token (getSession returns the
 * session row; the token itself names only the user). Read AFTER the token so
 * both come from the same, possibly just refreshed, session. Null when it
 * cannot be read. Never the session token: only its id.
 */
async function currentSessionId(): Promise<string | null> {
  try {
    const { data } = await createClient().auth.getBetterAuthInstance().getSession();
    const id = (data as { session?: { id?: unknown } } | null)?.session?.id;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

/**
 * Calls an API route with the session token and names the session
 * (SESSION_HEADER) so a verification transition can keep exactly this one.
 * When the server answers "refresh your session" (the email was just
 * confirmed and older sessions were ended - see verifyLater.ts), a fresh
 * token is fetched and the call repeated. The refusal floor is the next whole
 * second, so it first waits as long as the answer's retryAfterMs says. If the server twice cannot
 * bind the transition to the session this browser names (even after
 * re-reading it), the next try says so plainly ("none"): the server then ends
 * every session and she signs in again with a new code.
 */
export async function authedFetch(path: string, init: RequestInit = {}, attempts = 4, forceFirst = false): Promise<Response> {
  let force = forceFirst;
  let last: Response | null = null;
  let deferredBinds = 0;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const token = await freshAccessToken(force);
    if (!token) break;
    // Twice told "cannot bind" even after re-reading the session: this
    // browser holds no session the server can keep - say so ("none").
    const sessionId = deferredBinds >= 2 ? null : await currentSessionId();
    last = await fetch(path, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers as Record<string, string> | undefined),
        ...(await getAppCheckHeader().catch(() => ({}))),
        Authorization: `Bearer ${token}`,
        [SESSION_HEADER]: sessionId ?? NO_SESSION_ID,
      },
    });
    if (last.status !== 401) return last;
    const body = await last.clone().json().catch(() => ({}));
    if (body?.code !== SESSION_REFRESH_CODE) return last;
    if (body?.reason === "bind_deferred") deferredBinds++;
    force = true;
    // The server says how long until a fresh token clears its floor (r27:
    // refreshing at once was refused a second time). Bounded, and the old
    // pause when an older server does not say.
    await sleep(refreshPauseMs(body?.retryAfterMs, attempt));
  }
  return last ?? new Response(JSON.stringify({ error: "signed_out" }), { status: 401 });
}

export async function getVerificationStatus(): Promise<VerificationStatus | null> {
  try {
    const response = await authedFetch("/api/account/verification");
    if (!response.ok) return null;
    return (await response.json()) as VerificationStatus;
  } catch {
    return null;
  }
}

export type SendResult = { ok: true; email: string } | { ok: false; error: string; rateLimited: boolean };

/**
 * Asks the server whether a code may go now, then has Neon Auth send it from
 * this browser. The server's limits bind OUR pages only: anyone can call Neon
 * Auth's send endpoint directly. Hard limits on every code email need the
 * send.otp webhook (src/app/api/webhooks/neon-auth/route.ts) switched on.
 */
export async function sendVerificationCode(): Promise<SendResult> {
  const response = await authedFetch("/api/account/verification", { method: "POST", body: JSON.stringify({ action: "send" }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, error: String(body.error || ""), rateLimited: response.status === 429 };
  const sendError = await sendEmailVerificationCode(String(body.email));
  if (sendError) return { ok: false, error: "", rateLimited: /rate|limit/i.test(String(sendError.code || sendError.message)) };
  return { ok: true, email: String(body.email) };
}

/** Corrects a mistyped address while unverified, then sends a code to the new one. */
export async function changeUnverifiedEmail(newEmail: string): Promise<SendResult> {
  const response = await authedFetch("/api/account/verification", { method: "POST", body: JSON.stringify({ action: "change_email", email: newEmail }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, error: String(body.error || ""), rateLimited: response.status === 429 };
  await freshAccessToken(true); // the session's cached user still has the old address
  const sendError = await sendEmailVerificationCode(String(body.email));
  if (sendError) return { ok: false, error: "", rateLimited: /rate|limit/i.test(String(sendError.code || sendError.message)) };
  return { ok: true, email: String(body.email) };
}

/**
 * Redeems the code from the verification email in THIS browser, then lets the
 * server finish (end older sessions, keep or clear the unverified data) and
 * reports what happened. Announces it to the rest of the page.
 */
export async function confirmEmailCode(email: string, code: string): Promise<ConfirmResult> {
  try {
    await verifyEmailOtpWithSupabase(email, code.trim(), "signup");
  } catch {
    return { ok: false, reason: "invalid_code" };
  }
  return finishVerificationHere();
}

/** After any proof of the inbox (code entered, or a sign-in by code): let the server finish. */
export async function finishVerificationHere(): Promise<ConfirmResult> {
  // Neon Auth marks the address verified before it answers, so one status
  // call is enough; only a network/server hiccup is retried.
  for (let attempt = 0; attempt < 3; attempt++) {
    // Forced: the code just created a new session, and the cached one names
    // the old session, which the server will not keep.
    const response = await authedFetch("/api/account/verification", {}, 4, true);
    if (response.ok) {
      const status = (await response.json()) as VerificationStatus;
      if (!status.verified) return { ok: false, reason: "failed" };
      announceVerified(status);
      return { ok: true, outcome: status.outcome, releasedJobs: status.releasedJobs, hasProfile: status.hasProfile };
    }
    if (response.status === 401) return { ok: false, reason: "signed_out" };
    if (response.status < 500) return { ok: false, reason: "failed" };
    await sleep(800);
  }
  return { ok: false, reason: "failed" };
}

/** "Is this you?": yes keeps the details (and releases her held jobs), no clears them. */
export async function answerKeptDetails(keep: boolean): Promise<{ ok: true; outcome: "kept" | "wiped" | "refused"; releasedJobs: number } | { ok: false }> {
  try {
    const response = await authedFetch("/api/account/verification", { method: "POST", body: JSON.stringify({ action: keep ? "confirm_keep" : "start_fresh" }) });
    if (!response.ok) return { ok: false };
    const body = (await response.json()) as { outcome?: string; releasedJobs?: number };
    const outcome = body.outcome === "kept" || body.outcome === "wiped" || body.outcome === "refused" ? body.outcome : null;
    if (!outcome) return { ok: false };
    return { ok: true, outcome, releasedJobs: Number(body.releasedJobs) || 0 };
  } catch {
    return { ok: false };
  }
}

function announceVerified(status: VerificationStatus) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EMAIL_VERIFIED_EVENT, { detail: status }));
}

/** Is this API answer the "confirm your email first" refusal (from any route)? */
export function isEmailUnverifiedResponse(status: number, body: unknown): boolean {
  if (status !== 403 || !body || typeof body !== "object") return false;
  const record = body as Record<string, unknown>;
  if (record.code === EMAIL_UNVERIFIED_CODE) return true;
  const text = typeof record.error === "string" ? record.error : "";
  return text === verifyMessages.en["api.emailUnverified"] || text === verifyMessages.tr["api.emailUnverified"];
}
