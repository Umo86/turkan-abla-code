import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { verifySupabaseAccessToken } from "@/lib/supabaseServerAuth";
import { rowToProfile } from "@/lib/profileMapping";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { SESSION_HEADER, bindingDecision, decideTransition, passwordClearAllowed, phase2Allowed, refreshWaitMs, unverifiedAccess, type SessionClaim } from "@/lib/verifyLater";
import {
  EmailUnverifiedError,
  SessionEndedError,
  SessionRefreshError,
  clearPasswordBeforeProof,
  deviceMatches,
  endPreVerificationSessions,
  finishVerification,
  type FinishResult,
} from "@/lib/verifyLaterServer";
import { localeFromRequest } from "@/utils/locale";
import { translate } from "@/lib/i18n/t";
import { verifyMessages } from "@/lib/i18n/messages/verify";

export type ServerUserRole = "customer" | "business" | "staff" | "admin";

export interface AuthenticatedServerUser {
  /** The verified Supabase Auth user id (uuid). Also the primary key in public.profiles. */
  uid: string;
  email: string;
  role: ServerUserRole | null;
  email_confirmed_at?: string | null;
  phone_confirmed_at?: string | null;
  phone?: string | null;
  /** The row from public.profiles (empty object if none exists yet). */
  profile: Record<string, unknown>;
  /**
   * Verify-later state (migration 0043). `unverified` is true for a signed-in
   * account whose email is not confirmed yet; every route has already been
   * checked against UNVERIFIED_CAPABILITIES before it sees such a user.
   */
  verifyLater: {
    unverified: boolean;
    hasRow: boolean;
    /** Set on the one request that finished the verification. */
    finished: FinishResult | null;
    registeredEmail: string | null;
    emailChanges: number;
    /** neon_auth.user.updatedAt (ms): the verification moment right after a sign-in by code. */
    authUpdatedAtMs: number | null;
  };
  /**
   * The session this request named (SESSION_HEADER, sent by authedFetch):
   * whether it is live for this user and when it was created. Used to bind
   * security-sensitive transitions to ONE session (bindingDecision).
   */
  session: { claim: SessionClaim; id: string | null; live: boolean; createdAtMs: number | null };
}

function normalizeRole(role: unknown): ServerUserRole | null {
  return role === "customer" || role === "business" || role === "staff" || role === "admin"
    ? role
    : null;
}

function metadataSignupRole(role: unknown): ServerUserRole | null {
  return role === "customer" || role === "business" ? role : null;
}

/**
 * Verifies the caller's Supabase access token (Authorization: Bearer <token>)
 * and loads their profile row. Replaces the old Firebase/Clerk implementation.
 */
export async function requireServerUser(request: Request): Promise<AuthenticatedServerUser> {
  const authHeader = request.headers.get("authorization") || request.headers.get("Authorization");
  const supabaseUser = await verifySupabaseAccessToken(authHeader, request.headers.get(SESSION_HEADER));
  const admin = getSupabaseAdmin();
  const session = supabaseUser.session;

  // -------------------------------------------------------------------------
  // VERIFY LATER (src/lib/verifyLater.ts). Runs before anything is read for
  // this account, so a refused token or a pending takeover reset can never
  // see profile data.
  // -------------------------------------------------------------------------
  const v = supabaseUser.verification;
  const step = decideTransition({
    authVerified: Boolean(supabaseUser.email_confirmed_at),
    hasRow: Boolean(v),
    rowVerified: Boolean(v?.verifiedAtMs),
    pending: Boolean(v?.pendingSinceMs),
    tokenIatSeconds: supabaseUser.token_iat,
    floorSeconds: v?.sessionsNotBeforeMs ? Math.floor(v.sessionsNotBeforeMs / 1000) : null,
    deviceMatches: deviceMatches(request, v?.creatorDeviceHash ?? null),
  });
  const locale = localeFromRequest(request);
  if (step === "stale_token") {
    const floorSeconds = v?.sessionsNotBeforeMs ? Math.floor(v.sessionsNotBeforeMs / 1000) : null;
    throw new SessionRefreshError(translate(verifyMessages, locale, "api.sessionRefresh"), "refresh", refreshWaitMs(floorSeconds, Date.now()));
  }
  if (step === "phase1") {
    // Bound to ONE session (verifyLater.ts, "Session binding"). A request that
    // names no usable session changes nothing and is asked to refresh; the
    // browser's authedFetch re-reads its session and names it.
    const decision = bindingDecision(session, supabaseUser.auth_updated_at_ms);
    if (decision === "defer") throw new SessionRefreshError(translate(verifyMessages, locale, "api.sessionRefresh"), "bind_deferred");
    const keepId = decision === "bind" && session.claim.kind === "id" ? session.claim.id : null;
    const bound = await endPreVerificationSessions(admin, supabaseUser.id, supabaseUser.auth_updated_at_ms, keepId);
    if (bound.claimed && !bound.kept) throw new SessionEndedError(translate(verifyMessages, locale, "api.sessionEnded"));
    throw new SessionRefreshError(translate(verifyMessages, locale, "api.sessionRefresh"), "refresh", refreshWaitMs(bound.floorSeconds, Date.now()));
  }
  let finished: FinishResult | null = null;
  if (step === "keep" || step === "wipe") {
    // Phase 2 changes data: only for a request naming a live session (a
    // deleted session that can still mint tokens - Better Auth's cookie
    // cache, if enabled - names none).
    if (!phase2Allowed(session)) throw new SessionRefreshError(translate(verifyMessages, locale, "api.sessionRefresh"));
    finished = await finishVerification(admin, supabaseUser.id, supabaseUser.email, step === "keep");
  }
  // The first time the server meets an account that is still unproved and is
  // a customer or has no profile yet (a sign-up in progress of ANY role -
  // including a business owner between creating the auth user and entering
  // the code), a credential password is removed: it was chosen by whoever
  // registered and must not open the account once the real owner proves the
  // inbox. Business, staff and admin profiles: never (passwordClearAllowed).
  if (step === "unverified" && supabaseUser.has_password && passwordClearAllowed({ emailVerified: false, profileRole: supabaseUser.profile_role, moment: "before_proof" })) {
    await clearPasswordBeforeProof(admin, { uid: supabaseUser.id }).catch((error: unknown) => {
      console.error("[verify-later] password clear failed:", error instanceof Error ? error.message : error);
    });
  }
  const unverified = step === "unverified" && !isLocalContactVerificationBypassEnabled();
  if (unverified) {
    const access = unverifiedAccess(request.method, new URL(request.url).pathname);
    if (access.access !== "allow") {
      throw new EmailUnverifiedError(translate(verifyMessages, locale, "api.emailUnverified"));
    }
  }

  let { data: profile } = await admin
    .from("profiles")
    .select("*")
    .eq("id", supabaseUser.id)
    .maybeSingle();

  // On Supabase a trigger on auth.users mirrored email confirmation into
  // profiles.email_verified. neon_auth is managed by Neon (no triggers of
  // ours), so the mirror happens here, once, the first time a verified user
  // makes an authenticated request. Profiles are still CREATED by
  // /api/account/bootstrap, which already required a verified email.
  // Verify-later accounts are mirrored by finishVerification instead.
  if (profile && supabaseUser.email_confirmed_at && profile.email_verified !== true && !v) {
    const { data: updated } = await admin
      .from("profiles")
      .update({ email_verified: true, email_verified_at: Date.now(), email: supabaseUser.email })
      .eq("id", supabaseUser.id)
      .select("*")
      .maybeSingle();
    if (updated) profile = updated;
  }

  const resolved = rowToProfile(profile as Record<string, unknown> | null);

  // The admin "Banned" switch (profiles.extra.isBanned, server-written only -
  // profile writes are service-role since migration 0029). Nothing enforced it
  // before, so a banned account kept full API access. Refused here, the single
  // front door for every authenticated route, with a message that maps to 403 (serverErrorStatus).
  if (resolved.isBanned === true) {
    throw new Error("This account has been suspended. Contact support.");
  }

  return {
    uid: supabaseUser.id,
    email: supabaseUser.email || "",
    email_confirmed_at: supabaseUser.email_confirmed_at || null,
    phone_confirmed_at: supabaseUser.phone_confirmed_at || null,
    phone: supabaseUser.phone || null,
    // user_metadata is writable by the user themselves (auth.updateUser), so
    // the fallback - only reached when there is no profiles row - may never
    // yield a privileged role. Admin and staff come from the profile alone.
    // An UNVERIFIED account only ever acts with the role of a real profile
    // row - never one from sign-up metadata (the user can write that).
    role: normalizeRole(resolved.role) || (unverified ? null : metadataSignupRole(supabaseUser.user_metadata?.role)) || null,
    // BOTH shapes, camelCase last so it wins on collisions.
    //
    // This used to return the raw snake_case row only, which meant `rowToProfile`
    // was computed above and thrown away and every camelCase read silently
    // yielded undefined - `user.profile.recommendationPreferences` in
    // /api/recommendations, `onboarding`/`ageVerifiedAt` in the onboarding
    // route, and so on. Returning only `resolved` would have been the mirror
    // mistake: five routes read snake_case (sync-verification, bookings,
    // booking-intent, reviews) and accept-staff-invite reads `extra`, which
    // rowToProfile deliberately spreads and drops. Merging serves both.
    profile: { ...((profile as Record<string, unknown> | null) || {}), ...resolved },
    verifyLater: {
      unverified,
      hasRow: Boolean(v),
      finished,
      registeredEmail: v?.email ?? null,
      emailChanges: v?.emailChanges ?? 0,
      authUpdatedAtMs: supabaseUser.auth_updated_at_ms,
    },
    session: {
      claim: session.claim,
      id: session.claim.kind === "id" ? session.claim.id : null,
      live: session.live,
      createdAtMs: session.createdAtMs,
    },
  };
}

export async function requireServerRole(
  request: Request,
  roles: readonly ServerUserRole[]
): Promise<AuthenticatedServerUser> {
  const user = await requireServerUser(request);
  if (!user.role || !roles.includes(user.role)) {
    throw new ForbiddenRoleError("You are not authorized to perform this action.");
  }
  return user;
}

/**
 * Signed in, but this account's role may not do this. 403, not 401: the
 * session is fine, so "sign in again" would be the wrong answer (r51).
 */
export class ForbiddenRoleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenRoleError";
  }
}

type RateEntry = { count: number; resetAt: number };
const rateLimits = new Map<string, RateEntry>();

/** Lightweight per-instance protection. Production should additionally rate-limit at the edge/WAF. */
export function enforceRateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  const existing = rateLimits.get(key);
  if (!existing || existing.resetAt <= now) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (existing.count >= limit) {
    throw new Error("Too many requests. Please wait and try again.");
  }
  existing.count += 1;
}

/**
 * Constant-time secret comparison. Hashes both sides to a fixed length first, so
 * neither the contents nor the length of the secret leaks through timing. Use
 * for CRON_SECRET / bearer-probe checks instead of `===`.
 */
export function safeEqual(a: string, b: string): boolean {
  const ah = createHash("sha256").update(a).digest();
  const bh = createHash("sha256").update(b).digest();
  return timingSafeEqual(ah, bh);
}

export function serverErrorStatus(error: unknown): number {
  // Verify later: decided by type, never by matching (translated) text.
  if (error instanceof EmailUnverifiedError) return 403;
  if (error instanceof SessionRefreshError) return 401;
  if (error instanceof SessionEndedError) return 401;
  if (error instanceof ForbiddenRoleError) return 403;
  const message = error instanceof Error ? error.message : "";
  if (/authorization|authorized|token|session|bearer/i.test(message)) return 401;
  if (/too many requests/i.test(message)) return 429;
  // A banned account (requireServerUser): refused, not a server fault.
  if (/account has been suspended/i.test(message)) return 403;
  return 500;
}

/**
 * Durable rate limit backed by the public.rate_limits table via the atomic
 * increment_rate_limit RPC (migration 0025) — a single INSERT ... ON CONFLICT
 * DO UPDATE, so concurrent bursts cannot each read the same count and slip past
 * the cap (the old SELECT-then-UPDATE could). Falls back to the in-memory
 * limiter if the RPC is unavailable so a limiter outage never hard-fails a
 * request.
 */
export async function enforceDurableRateLimit(key: string, limit: number, windowMs: number): Promise<void> {
  const id = createHash("sha256").update(key).digest("hex");
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.rpc("increment_rate_limit", {
      p_id: id,
      p_limit: limit,
      p_window_ms: windowMs,
    });
    if (error) throw error;
    // The RPC returns false once the caller is over the limit for this window.
    if (data === false) {
      throw new Error("Too many requests. Please wait and try again.");
    }
  } catch (err) {
    if (err instanceof Error && /too many requests/i.test(err.message)) throw err;
    // Limiter backend unavailable — degrade to the in-memory limiter.
    enforceRateLimit(key, limit, windowMs);
  }
}

/**
 * The caller's IP, for abuse-control keys. Prefers `x-real-ip`, which Vercel's
 * edge sets to the true connecting IP and a client cannot spoof. Falls back to
 * the FIRST x-forwarded-for hop (local/dev or other hosts), then "anonymous".
 *
 * The routes used to key on `x-forwarded-for.split(",")[0]` directly, but a
 * client can prepend an arbitrary leftmost value to that header, letting one
 * attacker rotate through unlimited synthetic IPs and defeat the per-IP cap.
 */
export function clientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for");
  const firstHop = forwarded?.split(",")[0]?.trim();
  return firstHop || "anonymous";
}

/**
 * App Check was a Firebase-only anti-abuse signal. With Firebase removed this is
 * a no-op kept so existing route call sites compile unchanged.
 */
export async function requireAppCheck(_request: Request): Promise<void> {
  return;
}
