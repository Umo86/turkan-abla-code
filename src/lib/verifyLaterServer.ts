import "server-only";

import React from "react";
import { createHash, randomBytes } from "node:crypto";
import { del, list } from "@vercel/blob";
import type { AdminClient } from "@/lib/supabaseAdmin";
import { syncMarketingConsentToBrevo } from "@/lib/brevo";
import { readMarketingConsent } from "@/lib/marketingConsent";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { LifecycleEmail } from "@/emails/LifecycleEmail";
import { CustomerWelcomeEmail } from "@/emails/CustomerWelcomeEmail";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { DEFAULT_LOCALE, toLocale } from "@/lib/i18n/config";
import { makeT } from "@/lib/i18n/t";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import {
  LATE_SWEEP_MS,
  UNVERIFIED_JOB_VISIBILITY,
  ageRefusalRemoval,
  bindingDecision,
  lateSweepNeeded,
  type SessionClaim,
  cleanupDate,
  isPastCleanup,
  jobFlagsFor,
  refreshWaitMs,
  reminderDue,
  sessionFloorSeconds,
  subjectSafeName,
} from "@/lib/verifyLater";

/**
 * Server side of "verify later" (rules: src/lib/verifyLater.ts, table:
 * migration 0043). Deliberately does NOT import serverAuth (serverAuth imports
 * this module) or jobsServer (which imports serverAuth).
 *
 * Nothing here stores or checks a password, mints a session or a token: the
 * only writes into neon_auth are DELETING sessions, clearing the throwaway
 * password Neon Auth's sign-up API insists on (this app never signs a
 * customer in with a password), correcting the address of a still-unverified
 * account, and deleting an account - the same delete the app's own account
 * deletion uses. Session tokens are never read, compared or logged: sessions
 * are only ever selected by user id, session id and creation time.
 */

export class SessionEndedError extends Error {
  readonly code = "session_ended";
  constructor(message: string) {
    super(message);
    this.name = "SessionEndedError";
  }
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com";

// ---------------------------------------------------------------------------
// Errors that requireServerUser raises. serverErrorStatus maps them by name.
// ---------------------------------------------------------------------------
export class EmailUnverifiedError extends Error {
  readonly code = "email_unverified";
  constructor(message: string) {
    super(message);
    this.name = "EmailUnverifiedError";
  }
}

export class SessionRefreshError extends Error {
  readonly code = "session_refresh";
  /** "bind_deferred": the request named no session the transition could keep (see bindingDecision). */
  readonly reason: "refresh" | "bind_deferred";
  /** How long the browser should wait before refreshing (refreshWaitMs). */
  readonly retryAfterMs?: number;
  constructor(message: string, reason: "refresh" | "bind_deferred" = "refresh", retryAfterMs?: number) {
    super(message);
    this.name = "SessionRefreshError";
    this.reason = reason;
    if (typeof retryAfterMs === "number") this.retryAfterMs = retryAfterMs;
  }
}

// ---------------------------------------------------------------------------
// The registering browser's device cookie.
// ---------------------------------------------------------------------------
export const REGISTER_DEVICE_COOKIE = "ta_reg_device";
const DEVICE_MAX_AGE_S = 31 * 24 * 60 * 60;

export function hashDeviceToken(token: string): string {
  return createHash("sha256").update(`reg-device:${token}`).digest("hex");
}

export function deviceTokenFrom(request: Request): string {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === REGISTER_DEVICE_COOKIE) {
      const value = part.slice(index + 1).trim();
      return /^[A-Za-z0-9_-]{40,64}$/.test(value) ? value : "";
    }
  }
  return "";
}

export function deviceMatches(request: Request, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const token = deviceTokenFrom(request);
  return Boolean(token) && hashDeviceToken(token) === storedHash;
}

export function deviceCookie(token: string, maxAgeSeconds = DEVICE_MAX_AGE_S): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${REGISTER_DEVICE_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

/** Removes the device cookie (explicit sign-out, or once "Is this you?" is answered). */
export function clearedDeviceCookie(): string {
  return deviceCookie("", 0);
}

/** The same one-way folder jobsServer.jobPhotoFolder uses (duplicated to avoid an import cycle). */
function jobPhotoFolderFor(uid: string): string {
  return createHash("sha256").update(`job-photos:${uid}`).digest("hex").slice(0, 32);
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

/**
 * Records a customer account as unverified and returns the device token to set
 * as a cookie (null when this browser already holds the right one). A retried
 * bootstrap from a browser without the cookie (the first answer was lost)
 * gets a fresh token: before the email is proved only the creator's own
 * sessions exist, so the browser asking IS the creator's.
 */
export async function registerUnverifiedCustomer(admin: AdminClient, uid: string, email: string, request: Request): Promise<string | null> {
  const existing = await admin.sql(`select creator_device_hash from public.account_verification where user_id = $1::uuid`, [uid]);
  if (existing[0] && deviceMatches(request, existing[0].creator_device_hash ? String(existing[0].creator_device_hash) : null)) return null;
  const token = randomBytes(32).toString("base64url");
  const rows = await admin.sql(
    `insert into public.account_verification (user_id, email, creator_device_hash)
     values ($1::uuid, lower($2), $3)
     on conflict (user_id) do update set creator_device_hash = excluded.creator_device_hash
       where account_verification.verified_at is null and account_verification.pending_since is null
     returning user_id`,
    [uid, email, hashDeviceToken(token)],
  );
  await clearThrowawayPassword(admin, uid);
  return rows.length > 0 ? token : null;
}

/**
 * Removes the credential password of a still-UNVERIFIED account at once.
 *
 * Whoever registers chooses that password (the app's own form throws a random
 * one away, but anyone can call Neon Auth's sign-up API with a password of
 * their own). While it exists, the registrant can open a NEW session with it
 * at any moment - including in the instant after the real inbox owner proves
 * the address and before phase 1 has run - and a session created after the
 * verification moment survives phase 1. With no password, the only ways to
 * get a new session are an emailed code or Google, i.e. proving the inbox.
 * The app never signs a customer in with a password.
 */
export async function clearThrowawayPassword(admin: AdminClient, uid: string): Promise<void> {
  await admin.sql(
    `update neon_auth.account set password = null, "updatedAt" = now()
      where "userId" = $1::uuid and "providerId" = 'credential' and password is not null
        and exists (select 1 from neon_auth."user" u where u.id = $1::uuid and u."emailVerified" = false)`,
    [uid],
  );
}

/**
 * Removes the credential password of an account that CANNOT be using it: the
 * address is still unproved and the account is a customer or has no profile
 * yet - a sign-up in progress of any role, business owners included (the
 * "before_proof" half of passwordClearAllowed in verifyLater.ts; the SQL
 * below is that rule). Accounts with a business, staff or admin profile are
 * never touched - the e2e harness signs those in by password. Called whenever
 * the server first meets such an account: any authenticated request, a
 * sign-in code being asked for from our pages, the business wizard right
 * after it created the auth user (both /api/account/before-code) and, once
 * enabled, Neon's send.otp webhook.
 * It is what makes a password-opened session after the inbox is proved
 * impossible. Returns how many passwords were removed.
 */
export async function clearPasswordBeforeProof(admin: AdminClient, who: { uid: string } | { email: string }): Promise<number> {
  const byUid = "uid" in who;
  const rows = await admin.sql(
    `with target as (
       select u.id from neon_auth."user" u
        where ${byUid ? "u.id = $1::uuid" : "lower(u.email) = lower($1)"}
          and u."emailVerified" = false
          and not exists (select 1 from public.profiles p where p.id = u.id and p.role <> 'customer')
     ), cleared as (
       update neon_auth.account a set password = null, "updatedAt" = now()
        where a."userId" in (select id from target) and a."providerId" = 'credential' and a.password is not null
       returning 1
     )
     select count(*)::int as n from cleared`,
    [byUid ? who.uid : who.email.trim()],
  );
  return Number(rows[0]?.n) || 0;
}

/**
 * The binding step shared by phase 1, the orphan hardening and business
 * sign-up. `claim` is a data-modifying CTE that returns one row the FIRST time
 * only. In the same statement (one snapshot):
 *   safe   no credential password exists and none was removed at or after the
 *          cutoff - so every session created after the cutoff came from
 *          proving the inbox or from Google;
 *   keep   the ONE named session, if it is live, this user's, created at or
 *          after the cutoff, and the account is safe;
 *   ended  every other session of the user;
 *   the password is removed.
 * $1 uid, $2 floor (s), $3 cutoff (timestamptz), $4 session id or null.
 */
function bindingSql(claim: string): string {
  return `with claim as (
       ${claim}
     ), safe as (
       select not exists (
         select 1 from neon_auth.account a
          where a."userId" = $1::uuid and a."providerId" = 'credential'
            and (a.password is not null or a."updatedAt" >= $3::timestamptz)
       ) as ok
     ), keep as (
       select s.id from neon_auth.session s
        where s."userId" = $1::uuid and $4::text is not null and s.id::text = $4::text
          and s."createdAt" >= $3::timestamptz and s."expiresAt" > now()
          and (select ok from safe) and exists (select 1 from claim)
     ), ended as (
       delete from neon_auth.session s
        where s."userId" = $1::uuid and exists (select 1 from claim)
          and not exists (select 1 from keep k where k.id = s.id)
       returning 1
     ), password as (
       update neon_auth.account set password = null, "updatedAt" = now()
        where "userId" = $1::uuid and "providerId" = 'credential' and password is not null and exists (select 1 from claim)
       returning 1
     )
     select (select count(*) from claim)::int as claimed,
            (select count(*) from keep)::int as kept,
            (select count(*) from ended)::int as ended,
            (select ok from safe) as safe`;
}

export interface BindResult {
  /** This call did the transition (only the first caller does). */
  claimed: boolean;
  /** The named session survived; false = every session was ended. */
  kept: boolean;
  /** No password existed, and none was removed at/after the cutoff. */
  safe: boolean;
  /** The token floor this call wrote (whole seconds), when it ran one. */
  floorSeconds?: number;
}

function bindResult(rows: Record<string, unknown>[]): BindResult {
  return { claimed: Number(rows[0]?.claimed) > 0, kept: Number(rows[0]?.kept) > 0, safe: rows[0]?.safe === true };
}

/**
 * The late sweep (verifyLater.ts, lateSweepNeeded): after a binding that kept
 * nothing because a password could have opened a session, wait for any
 * password sign-in already in flight to land, end every session of the
 * account again and refuse tokens minted before now. Runs only on the one
 * request that claimed the binding, which answers "sign in again".
 */
async function lateSweep(admin: AdminClient, uid: string, result: BindResult): Promise<void> {
  if (!lateSweepNeeded(result)) return;
  await new Promise((resolve) => setTimeout(resolve, LATE_SWEEP_MS));
  await admin.sql(
    `with gone as (
       delete from neon_auth.session where "userId" = $1::uuid returning 1
     ), floor as (
       update public.account_verification
          set sessions_not_before = greatest(coalesce(sessions_not_before, to_timestamp($2)), to_timestamp($2))
        where user_id = $1::uuid
       returning 1
     )
     select (select count(*) from gone)::int as swept, (select count(*) from floor)::int as floored`,
    [uid, sessionFloorSeconds(Date.now())],
  );
}

/**
 * Phase 1 of the verification transition (see verifyLater.ts). Keeps ONLY the
 * session the request named (when it is provably the inbox owner's), ends
 * every other session, removes the password, and refuses tokens issued before
 * now. Idempotent: only the first caller claims it.
 */
export async function endPreVerificationSessions(
  admin: AdminClient,
  uid: string,
  verifiedAtMs: number | null,
  keepSessionId: string | null,
  nowMs = Date.now(),
): Promise<BindResult> {
  const floor = sessionFloorSeconds(nowMs);
  // The verification moment: neon_auth.user.updatedAt as it was when the email
  // flipped to verified (it only ever moves later, which only ends more). If
  // it is unknown, nothing can be kept.
  const cutoff = new Date(verifiedAtMs ?? nowMs).toISOString();
  const rows = await admin.sql(
    bindingSql(`update public.account_verification
          set pending_since = now(), sessions_not_before = to_timestamp($2)
        where user_id = $1::uuid and verified_at is null and pending_since is null
       returning user_id`),
    [uid, floor, cutoff, verifiedAtMs === null ? null : keepSessionId],
  );
  const result = { ...bindResult(rows), floorSeconds: floor };
  await lateSweep(admin, uid, result);
  return result;
}

/**
 * For any account whose email has JUST been proved and that has no
 * verify-later row yet: bind to the proving session, end every other one,
 * remove the password, refuse older tokens, and record the account as
 * verified (verified_via 'verified_at_signup', so nothing else changes for
 * it). Used for a customer account someone else started (via bindFirstProfile)
 * and is the helper for BUSINESS sign-up:
 *
 *   // in /api/account/bootstrap, for a business whose email is verified,
 *   // with no profile row yet and !user.verifyLater.hasRow:
 *   const decision = bindingDecision(user.session, user.verifyLater.authUpdatedAtMs);
 *   if (decision === "defer") -> answer 401 { code: SESSION_REFRESH_CODE } and stop
 *   const bound = await bindProvingSession(admin, {
 *     uid: user.uid, email: user.email,
 *     cutoffMs: user.verifyLater.authUpdatedAtMs,
 *     sessionId: decision === "bind" ? user.session.id : null,
 *   });
 *   if (bound.claimed) -> answer 401 { code: bound.kept ? SESSION_REFRESH_CODE : SESSION_ENDED_CODE } and stop
 *   // otherwise (already bound earlier) carry on creating the profile.
 *
 * The browser must use authedFetch (verifyLaterClient.ts), which names its
 * session in SESSION_HEADER and retries after a refresh.
 */
export async function bindProvingSession(
  admin: AdminClient,
  input: { uid: string; email: string; cutoffMs: number | null; sessionId: string | null; nowMs?: number },
): Promise<BindResult> {
  const nowMs = input.nowMs ?? Date.now();
  const floor = sessionFloorSeconds(nowMs);
  const cutoff = new Date(input.cutoffMs ?? nowMs).toISOString();
  const rows = await admin.sql(
    bindingSql(`insert into public.account_verification (user_id, email, verified_at, verified_via, sessions_not_before)
       values ($1::uuid, lower($5), now(), 'verified_at_signup', to_timestamp($2))
       on conflict (user_id) do nothing
       returning user_id`),
    [input.uid, floor, cutoff, input.cutoffMs === null ? null : input.sessionId, input.email],
  );
  const result = { ...bindResult(rows), floorSeconds: floor };
  await lateSweep(admin, input.uid, result);
  return result;
}

export type FirstProfileBinding =
  | { outcome: "proceed" }
  | { outcome: "refresh"; reason?: "bind_deferred"; retryAfterMs?: number }
  | { outcome: "ended" };

/**
 * The session binding at an account's FIRST profile creation, for any role
 * (customer orphan, business owner, staff invitee). Caller has checked
 * firstProfileBindingApplies (verified, no profile row, no verification row).
 *
 *   refresh (bind_deferred)  the request named no usable session: nothing
 *                            changed; authedFetch re-reads it and retries.
 *   refresh                  bound: the named session is the only one left,
 *                            the password is gone, tokens minted before now
 *                            are refused; the browser refreshes and retries,
 *                            and the retry (row exists now) proceeds.
 *   ended                    bound, but no session could be kept (a password
 *                            could have opened one after the proof, or none
 *                            was named): every session ended - sign in again
 *                            with a new code.
 *   proceed                  another request already bound it.
 *
 * No profile data is kept or wiped here: there is none before the first
 * profile row (the customer-only keep/wipe and device-cookie steps belong to
 * phase 1/2 of verify-later, not to this).
 */
export async function bindFirstProfile(
  admin: AdminClient,
  user: {
    uid: string;
    email: string;
    verifyLater: { authUpdatedAtMs: number | null };
    session: { claim: SessionClaim; id: string | null; live: boolean; createdAtMs: number | null };
  },
): Promise<FirstProfileBinding> {
  const decision = bindingDecision(user.session, user.verifyLater.authUpdatedAtMs);
  if (decision === "defer") return { outcome: "refresh", reason: "bind_deferred" };
  const bound = await bindProvingSession(admin, {
    uid: user.uid,
    email: user.email,
    cutoffMs: user.verifyLater.authUpdatedAtMs,
    sessionId: decision === "bind" ? user.session.id : null,
  });
  if (!bound.claimed) return { outcome: "proceed" };
  // The browser waits until the new floor before it refreshes (r27: it used
  // to refresh at once, be refused again, and only then get through).
  return bound.kept ? { outcome: "refresh", retryAfterMs: refreshWaitMs(bound.floorSeconds, Date.now()) } : { outcome: "ended" };
}

/**
 * The read-only form of the binding's keep + safe test (bindingSql): the named
 * session is this user's, live and created at or after the cutoff, and no
 * credential password exists or was removed at/after the cutoff.
 * $1 uid, $2 session id, $3 cutoff (timestamptz).
 */
export const POST_PROOF_SESSION_SQL = `select (
       exists (
         select 1 from neon_auth.session s
          where s."userId" = $1::uuid and $2::text is not null and s.id::text = $2::text
            and s."createdAt" >= $3::timestamptz and s."expiresAt" > now()
       )
       and not exists (
         select 1 from neon_auth.account a
          where a."userId" = $1::uuid and a."providerId" = 'credential'
            and (a.password is not null or a."updatedAt" >= $3::timestamptz)
       )
     ) as ok`;

/**
 * May an age refusal at the first profile remove this account
 * (verifyLater.ts, ageRefusalRemoval)? Never throws: any doubt keeps it.
 */
export async function ageRefusalMayRemove(
  admin: AdminClient,
  user: {
    uid: string;
    email_confirmed_at?: string | null;
    verifyLater: { authUpdatedAtMs: number | null };
    session: { claim: SessionClaim; id: string | null; live: boolean; createdAtMs: number | null };
  },
): Promise<boolean> {
  const cutoffMs = user.verifyLater.authUpdatedAtMs;
  const step = ageRefusalRemoval({
    emailVerified: Boolean(user.email_confirmed_at),
    decision: bindingDecision(user.session, cutoffMs),
    sessionId: user.session.id,
    cutoffMs,
  });
  if (step !== "confirm_session") return step === "remove";
  try {
    const rows = await admin.sql(POST_PROOF_SESSION_SQL, [user.uid, user.session.id, new Date(cutoffMs as number).toISOString()]);
    return rows[0]?.ok === true;
  } catch {
    return false;
  }
}

export interface FinishResult {
  outcome: "kept" | "wiped" | "none";
  releasedJobs: number;
}

/**
 * Phase 2: the request comes from a session created by proving the inbox.
 * `keep` = it also carries the registering browser's device cookie.
 *
 * "keep" no longer releases anything at once: a shared computer may carry the
 * cookie of someone else. The account is marked verified and the kept details
 * wait for her answer to "Is this you?" (confirmKeptData / startFresh). Held
 * jobs stay held, consent is not synced and no welcome email goes until then.
 */
export async function finishVerification(admin: AdminClient, uid: string, email: string, keep: boolean): Promise<FinishResult> {
  const claimed = await admin.sql(
    `update public.account_verification
        set verified_at = now(), verified_via = $2, email = lower($3), keep_confirm_pending = $4
      where user_id = $1::uuid and verified_at is null and pending_since is not null
     returning user_id`,
    [uid, keep ? "same_device" : "other_device", email, keep],
  );
  if (claimed.length === 0) return { outcome: "none", releasedJobs: 0 };

  if (!keep) {
    // Refused by the hard guard: nothing is deleted and nothing is released
    // (an admin looks at it; the log line says why).
    const wiped = await wipeUnverifiedData(admin, uid);
    return { outcome: wiped ? "wiped" : "none", releasedJobs: 0 };
  }

  await admin.sql(
    `update public.profiles set email_verified = true, email_verified_at = $2, email = lower($3) where id = $1::uuid`,
    [uid, Date.now(), email],
  );
  return { outcome: "kept", releasedJobs: 0 };
}

/** What "Is this you?" shows: the kept first name and the held job, nothing else. */
export interface KeepConfirmation {
  firstName: string;
  jobCategory: string;
}

export async function keepConfirmationFor(admin: AdminClient, uid: string): Promise<KeepConfirmation | null> {
  // Before migration 0044 the column does not exist: nothing can be pending.
  const rows = await admin.sql(
    `select p.display_name, p.extra->>'firstName' as first_name,
            (select j.category from public.job_posts j
              where j.customer_id = v.user_id and j.held order by j.created_at desc limit 1) as job_category
       from public.account_verification v
       left join public.profiles p on p.id = v.user_id
      where v.user_id = $1::uuid and v.keep_confirm_pending`,
    [uid],
  ).catch((error: unknown) => {
    if (/keep_confirm_pending/.test(error instanceof Error ? error.message : String(error))) return [] as Record<string, unknown>[];
    throw error;
  });
  const row = rows[0];
  if (!row) return null;
  return {
    firstName: String(row.first_name || row.display_name || "").slice(0, 60),
    jobCategory: String(row.job_category || ""),
  };
}

/** "Yes, keep them": release her held jobs, sync her consent, send the welcome email. Once. */
export async function confirmKeptData(admin: AdminClient, uid: string, email: string): Promise<{ releasedJobs: number } | null> {
  const claimed = await admin.sql(
    `update public.account_verification set keep_confirm_pending = false
      where user_id = $1::uuid and keep_confirm_pending and verified_at is not null returning user_id`,
    [uid],
  );
  if (claimed.length === 0) return null;
  const { data: released } = await admin.rpc("release_verified_customer_jobs", { p_customer: uid });

  // Marketing consent ticked while unverified is only mirrored to Brevo now
  // that the address is proved AND she said the details are hers.
  try {
    const { data: profile } = await admin.from("profiles").select("display_name, phone_number, extra").eq("id", uid).maybeSingle();
    const extra = (profile?.extra && typeof profile.extra === "object" ? profile.extra : {}) as Record<string, unknown>;
    await sendWelcome(email, String(extra.firstName || profile?.display_name || ""), extra.locale);
    const consent = readMarketingConsent(extra);
    if (consent && (consent.email || consent.sms)) {
      await syncMarketingConsentToBrevo({
        email,
        displayName: String(profile?.display_name || ""),
        phone: String(profile?.phone_number || ""),
        role: "customer",
        consent,
      });
    }
  } catch (error) {
    console.warn("[verify-later] consent sync:", error instanceof Error ? error.message : error);
  }
  return { releasedJobs: Number(released) || 0 };
}

/** "No, start fresh": the same guarded wipe as a different device. Once. */
export async function startFresh(admin: AdminClient, uid: string): Promise<"wiped" | "refused" | null> {
  const claimed = await admin.sql(
    `update public.account_verification set keep_confirm_pending = false, verified_via = 'other_device'
      where user_id = $1::uuid and keep_confirm_pending and verified_at is not null returning user_id`,
    [uid],
  );
  if (claimed.length === 0) return null;
  return (await wipeUnverifiedData(admin, uid)) ? "wiped" : "refused";
}

/**
 * Deletes what an unverified account created: the profile row (its jobs and
 * drafts cascade, see migration 0037/0042) and the job photos. The auth user
 * stays - it now belongs to the person who proved the inbox. Nothing else can
 * exist: bookings, payments, reviews, orders and gift cards are refused before
 * verification.
 */
export async function wipeUnverifiedData(admin: AdminClient, uid: string): Promise<boolean> {
  // Hard guard: never wipe an account that holds anything an unverified
  // account cannot have made (a booking, payment, order, gift card, review,
  // loyalty row, voucher, waitlist entry, business, staff seat, or a quote on
  // one of her jobs). Deleting the profile would cascade into some of those.
  if (await hasCommittedData(admin, uid)) {
    console.error("[verify-later] wipe refused: account has committed data", uid);
    return false;
  }
  await deleteJobPhotos(uid, admin);
  await admin.sql(
    `with p as (delete from public.profiles where id = $1::uuid and not (${COMMITTED_DATA_SQL}) returning 1)
     update neon_auth."user" set name = '', image = null, "updatedAt" = now() where id = $1::uuid`,
    [uid],
  );
  return true;
}

/**
 * True when the account has anything that only a VERIFIED account can create.
 * Used as a hard guard by the wipe and the 30-day removal.
 */
const COMMITTED_DATA_SQL = `
  exists (select 1 from public.bookings where customer_id = $1::uuid)
  or exists (select 1 from public.booking_payments where customer_id = $1::uuid)
  or exists (select 1 from public.orders where customer_id = $1::uuid)
  or exists (select 1 from public.gift_cards where purchaser_id = $1::uuid or owner_id = $1::uuid)
  or exists (select 1 from public.reviews where customer_id = $1::uuid)
  or exists (select 1 from public.loyalty_accounts where customer_id = $1::uuid)
  or exists (select 1 from public.vouchers where customer_id = $1::uuid)
  or exists (select 1 from public.waitlist where customer_id = $1::uuid)
  or exists (select 1 from public.businesses where id = $1::uuid or owner_id = $1::uuid)
  or exists (select 1 from public.business_seats where staff_profile_id = $1::uuid)
  or exists (select 1 from public.job_bids b join public.job_posts j on j.id = b.job_id where j.customer_id = $1::uuid)`;

export async function hasCommittedData(admin: AdminClient, uid: string): Promise<boolean> {
  const rows = await admin.sql(`select (${COMMITTED_DATA_SQL}) as found`, [uid]);
  return rows[0]?.found === true;
}

async function deleteJobPhotos(uid: string, admin?: AdminClient): Promise<void> {
  await deleteBlobPrefix(`job-photos/${jobPhotoFolderFor(uid)}/`, admin);
}

/**
 * Deletes every blob under a prefix. A failure (or a partial one) is recorded
 * in public.blob_cleanup_pending (migration 0044) so the next daily run
 * retries it; only the folder prefix is stored - a one-way hash, no email.
 */
async function deleteBlobPrefix(prefix: string, admin?: AdminClient): Promise<boolean> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return true;
  try {
    for (let round = 0; round < 5; round++) {
      const { blobs, hasMore } = await list({ prefix, limit: 1000 });
      if (blobs.length > 0) await del(blobs.map((blob) => blob.url));
      if (!hasMore) return true;
    }
    throw new Error("too many blobs for one run");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[verify-later] photo cleanup:", message);
    if (admin) {
      await admin
        .sql(
          `insert into public.blob_cleanup_pending (prefix, last_error) values ($1, left($2, 300))
           on conflict (prefix) do update set attempts = blob_cleanup_pending.attempts + 1, last_error = excluded.last_error, updated_at = now()`,
          [prefix, message],
        )
        .catch((recordError: unknown) => console.error("[verify-later] could not record photo cleanup:", recordError instanceof Error ? recordError.message : recordError));
    }
    return false;
  }
}

/** Daily: retry the photo folders a previous clean-up could not finish. */
export async function retryPendingBlobCleanup(admin: AdminClient, batch = 50): Promise<{ retried: number; done: number }> {
  const rows = await admin.sql(`select prefix from public.blob_cleanup_pending order by updated_at limit $1`, [batch]);
  let done = 0;
  for (const row of rows) {
    const prefix = String(row.prefix);
    if (await deleteBlobPrefix(prefix, admin)) {
      await admin.sql(`delete from public.blob_cleanup_pending where prefix = $1`, [prefix]);
      done++;
    }
  }
  return { retried: rows.length, done };
}

/**
 * Daily: rate-limit counters whose window ended more than a day ago. Their ids
 * are hashes of keys that include email addresses, so they must not pile up.
 * (Every window in use is at most 24 hours.)
 */
export async function purgeExpiredRateLimits(admin: AdminClient): Promise<number> {
  const rows = await admin.sql(
    `with gone as (delete from public.rate_limits where reset_at < now() - interval '1 day' returning 1) select count(*)::int as n from gone`,
    [],
  );
  return Number(rows[0]?.n) || 0;
}

/**
 * Removes an UNVERIFIED account entirely: photos, profile (with its jobs and
 * drafts), the verify-later row and the auth user (sessions and the account
 * row cascade inside neon_auth), which frees the email address. Refuses a
 * verified account. Used by the 30-day clean-up and by an age refusal.
 */
export async function deleteUnverifiedAccount(admin: AdminClient, uid: string): Promise<boolean> {
  if (await hasCommittedData(admin, uid)) {
    console.error("[verify-later] removal refused: account has committed data", uid);
    return false;
  }
  await deleteJobPhotos(uid, admin);
  const rows = await admin.sql(
    `with target as (
       select u.id from neon_auth."user" u where u.id = $1::uuid and u."emailVerified" = false
         and not (${COMMITTED_DATA_SQL})
     ), p as (
       delete from public.profiles where id in (select id from target) returning 1
     ), v as (
       delete from public.account_verification where user_id in (select id from target) returning 1
     ), u as (
       delete from neon_auth."user" where id in (select id from target) returning 1
     )
     select (select count(*) from u)::int as removed`,
    [uid],
  );
  return Number(rows[0]?.removed) > 0;
}

/** After a job insert by an unverified customer: apply the visibility mode (the trigger defaults to held). */
export async function applyUnverifiedJobVisibility(admin: AdminClient, jobId: string): Promise<void> {
  const flags = jobFlagsFor(UNVERIFIED_JOB_VISIBILITY, false);
  if (flags.held) return;
  await admin.sql(`update public.job_posts set held = false where id = $1::uuid and poster_unverified`, [jobId]);
}

// ---------------------------------------------------------------------------
// Correcting a mistyped address while still unverified.
// ---------------------------------------------------------------------------
export type ChangeEmailResult = "changed" | "taken" | "verified" | "limit" | "same";

export async function changeUnverifiedEmail(admin: AdminClient, uid: string, current: string, next: string, maxChanges: number): Promise<ChangeEmailResult> {
  const clean = next.trim().toLowerCase();
  if (clean === current.trim().toLowerCase()) return "same";
  const taken = await admin.sql(`select 1 from neon_auth."user" where lower(email) = $1 and id <> $2::uuid limit 1`, [clean, uid]);
  if (taken.length > 0) return "taken";
  const rows = await admin.sql(
    `with v as (
       update public.account_verification
          set email = $2, email_changes = email_changes + 1
        where user_id = $1::uuid and verified_at is null and pending_since is null and email_changes < $3
       returning user_id
     ), u as (
       update neon_auth."user" set email = $2, "updatedAt" = now()
        where id = $1::uuid and "emailVerified" = false and exists (select 1 from v)
       returning id
     ), p as (
       update public.profiles set email = $2 where id = $1::uuid and exists (select 1 from u) returning id
     )
     select (select count(*) from v)::int as v, (select count(*) from u)::int as u`,
    [uid, clean, maxChanges],
  ).catch((error: unknown) => {
    // Lost a race for the address (unique index on neon_auth.user.email).
    if (/unique|duplicate/i.test(error instanceof Error ? error.message : String(error))) return [{ v: 0, u: 0, taken: true }];
    throw error;
  });
  const row = rows[0] as Record<string, unknown> | undefined;
  if (row?.taken) return "taken";
  if (Number(row?.u) > 0) return "changed";
  const state = await admin.sql(`select verified_at, email_changes from public.account_verification where user_id = $1::uuid`, [uid]);
  if (state[0]?.verified_at) return "verified";
  return "limit";
}

// ---------------------------------------------------------------------------
// Daily clean-up (called from /api/cron/expire-pending).
// ---------------------------------------------------------------------------
export interface CleanupSummary {
  reminders: number;
  removed: number;
  failed: number;
}

export async function runUnverifiedCleanup(admin: AdminClient, now = Date.now(), batch = 200): Promise<CleanupSummary> {
  const summary: CleanupSummary = { reminders: 0, removed: 0, failed: 0 };
  const rows = await admin.sql(
    `select v.user_id, v.email, v.created_at, v.reminder1_sent_at, v.reminder2_sent_at,
            u."emailVerified" as auth_verified, p.extra
       from public.account_verification v
       left join neon_auth."user" u on u.id = v.user_id
       left join public.profiles p on p.id = v.user_id
      where v.verified_at is null
        -- Proved in Neon but no request since: the next request finishes it.
        -- Left out here so such rows never use up the batch (nothing to do
        -- for them: no reminder, and a verified account is never removed).
        and (u.id is null or u."emailVerified" = false)
      order by v.created_at
      limit $1`,
    [batch],
  );
  for (const row of rows) {
    const uid = String(row.user_id);
    try {
      const createdAt = new Date(String(row.created_at)).getTime();
      if (row.auth_verified === true) continue; // proved meanwhile: the next request finishes it
      if (isPastCleanup(createdAt, now)) {
        if (await deleteUnverifiedAccount(admin, uid)) summary.removed++;
        // The auth user is already gone: drop the leftover row (and its email).
        // An account the hard guard refused keeps its row, so it stays tracked.
        else {
          await admin.sql(
            `delete from public.account_verification v where v.user_id = $1::uuid and v.verified_at is null
               and not exists (select 1 from neon_auth."user" u where u.id = v.user_id)`,
            [uid],
          );
        }
        continue;
      }
      const due = reminderDue(
        {
          createdAt,
          reminder1SentAt: row.reminder1_sent_at ? new Date(String(row.reminder1_sent_at)).getTime() : null,
          reminder2SentAt: row.reminder2_sent_at ? new Date(String(row.reminder2_sent_at)).getTime() : null,
        },
        now,
      );
      if (!due) continue;
      // Claim first, so a re-run can never send the same reminder twice.
      const claimed = await admin.sql(
        `update public.account_verification set reminder1_sent_at = now()
          where user_id = $1::uuid and reminder1_sent_at is null and reminder2_sent_at is null and verified_at is null returning user_id`,
        [uid],
      );
      if (claimed.length === 0) continue;
      const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
      if (await sendReminder(String(row.email), createdAt, extra.locale)) summary.reminders++;
    } catch (error) {
      summary.failed++;
      console.error("[verify-later] cleanup:", error instanceof Error ? error.message : error);
    }
  }
  return summary;
}

async function sendWelcome(email: string, name: string, localeValue: unknown): Promise<void> {
  if (!email || isLocalContactVerificationBypassEnabled()) return;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.includes("mock")) return;
  const locale = localeValue ? toLocale(localeValue) : DEFAULT_LOCALE;
  const tEmail = makeT(emailMessages, locale);
  try {
    await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [email],
      // The subject only ever carries a plain first name (subjectSafeName):
      // never a link or odd text typed into the name field.
      subject: tEmail("subject.welcomeCustomer", { name: subjectSafeName(name) || tEmail("shell.defaultName") }),
      react: React.createElement(CustomerWelcomeEmail, { locale, customerName: subjectSafeName(name) }),
    });
  } catch (error) {
    console.warn("[verify-later] welcome email:", error instanceof Error ? error.message : error);
  }
}

/** The reminder: what it is, when the account goes, "not you? ignore". Never any job or profile content. */
async function sendReminder(email: string, createdAt: number, localeValue: unknown): Promise<boolean> {
  if (!email || isLocalContactVerificationBypassEnabled() || !process.env.RESEND_API_KEY) return false;
  const locale = localeValue ? toLocale(localeValue) : DEFAULT_LOCALE;
  const t = makeT(verifyMessages, locale);
  const fmt = new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  try {
    await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [email],
      subject: t("email.reminder.subject"),
      react: React.createElement(LifecycleEmail, {
        locale,
        previewText: t("email.reminder.preview"),
        heroImage: "vogue_booking_confirm.jpg",
        heroAlt: "",
        eyebrow: "Turkan Abla",
        heading: t("email.reminder.heading"),
        subheading: "",
        greetingName: "",
        intro: t("email.reminder.intro", { date: fmt.format(new Date(createdAt)) }),
        ctaLabel: t("email.reminder.cta"),
        // The account page: on her own browser the banner takes the code; elsewhere
        // she is asked to sign in.
        ctaUrl: `${APP_URL}/customer/dashboard`,
        outro: t("email.reminder.notYou", { date: fmt.format(cleanupDate(createdAt)) }),
      }),
    });
    return true;
  } catch (error) {
    console.error("[verify-later] reminder email failed:", error instanceof Error ? error.message : error);
    return false;
  }
}
