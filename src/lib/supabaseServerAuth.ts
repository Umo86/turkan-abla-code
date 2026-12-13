import "server-only";

import { createRemoteJWKSet, jwtVerify } from "jose";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { parseSessionClaim, type SessionClaim } from "@/lib/verifyLater";

/**
 * Verifies the access token a browser client sends as
 * `Authorization: Bearer <jwt>` and returns the user behind it.
 *
 * On Neon the token is a JWT issued by Neon Auth (Managed Better Auth). It is
 * verified locally against Neon Auth's published signing keys (JWKS), so there
 * is no network round trip per request beyond the cached key fetch. The user
 * row is then read from neon_auth.user, which is authoritative for whether the
 * email is verified and also refuses tokens for deleted users.
 *
 * Requires NEON_AUTH_BASE_URL, e.g.
 *   https://ep-xxx.neonauth.c-2.eu-west-2.aws.neon.tech/neondb/auth
 *
 * The returned shape keeps the fields serverAuth.ts used from Supabase's User.
 */
export interface VerifiedAuthUser {
  id: string;
  email: string;
  email_confirmed_at: string | null;
  phone: string | null;
  phone_confirmed_at: string | null;
  user_metadata: Record<string, unknown>;
  /** Token issued-at, seconds (null if the token carries none). */
  token_iat: number | null;
  /** neon_auth.user.updatedAt in ms: the moment of the last change, incl. verification. */
  auth_updated_at_ms: number | null;
  /** The verify-later row (migration 0043), or null for every other account. */
  verification: VerifyLaterRow | null;
  /**
   * The session the browser named in SESSION_HEADER (see verifyLater.ts,
   * "Session binding"): whether it exists for THIS user and has not expired,
   * and when it was created. The token itself does not name a session.
   */
  session: { claim: SessionClaim; live: boolean; createdAtMs: number | null };
  /** The account still has a credential (password) sign-in. */
  has_password: boolean;
  /** public.profiles.role, or null when there is no profile yet. */
  profile_role: string | null;
}

export interface VerifyLaterRow {
  email: string;
  createdAtMs: number;
  creatorDeviceHash: string | null;
  verifiedAtMs: number | null;
  pendingSinceMs: number | null;
  sessionsNotBeforeMs: number | null;
  emailChanges: number;
}

function ms(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = new Date(String(value)).getTime();
  return Number.isFinite(n) ? n : null;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (jwks) return jwks;
  const base = process.env.NEON_AUTH_BASE_URL;
  if (!base) throw new Error("NEON_AUTH_BASE_URL is not configured on the server.");
  jwks = createRemoteJWKSet(new URL(`${base.replace(/\/$/, "")}/.well-known/jwks.json`));
  return jwks;
}

let warnedIssuer = false;

/** Same origin as NEON_AUTH_BASE_URL (the host we trust for signing keys). */
function issuerMatchesAuthOrigin(iss: string): boolean {
  try {
    const base = process.env.NEON_AUTH_BASE_URL;
    if (!base) return false;
    return new URL(iss).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

export async function verifySupabaseAccessToken(authorizationHeader: string | null, sessionHeader: string | null = null): Promise<VerifiedAuthUser> {
  if (!authorizationHeader || !authorizationHeader.startsWith("Bearer ")) {
    throw new Error("Missing or malformed Authorization header.");
  }
  const token = authorizationHeader.slice("Bearer ".length).trim();
  if (!token) {
    throw new Error("Missing bearer token.");
  }

  let sub: string;
  let iat: number | null = null;
  try {
    // Issuer/audience are pinned when configured (NEON_AUTH_JWT_ISSUER /
    // NEON_AUTH_JWT_AUDIENCE). Better Auth stamps both with its base URL, but
    // Neon does not document the value, so they are opt-in rather than guessed:
    // a wrong guess would lock every user out. Until they are set, a token
    // whose issuer is not on the NEON_AUTH_BASE_URL origin is logged (once per
    // instance) so the owner can read the real value and pin it.
    const issuer = process.env.NEON_AUTH_JWT_ISSUER?.trim() || undefined;
    const audience = process.env.NEON_AUTH_JWT_AUDIENCE?.trim() || undefined;
    const { payload } = await jwtVerify(token, getJwks(), { issuer, audience });
    if (typeof payload.sub !== "string" || !payload.sub) throw new Error("Token has no subject.");
    if (!issuer && !warnedIssuer && typeof payload.iss === "string" && !issuerMatchesAuthOrigin(payload.iss)) {
      warnedIssuer = true;
      console.warn("[auth] session token issuer is not the NEON_AUTH_BASE_URL origin:", payload.iss, "aud:", payload.aud);
    }
    // Anonymous Data API tokens are not user sessions.
    if (payload.role === "anonymous") throw new Error("Anonymous token.");
    sub = payload.sub;
    iat = typeof payload.iat === "number" && Number.isFinite(payload.iat) ? payload.iat : null;
  } catch {
    throw new Error("Invalid or expired session.");
  }

  // One round trip: the auth user plus the verify-later row (migration 0043).
  // If that table is not there yet (code deployed before the migration), fall
  // back to the auth user alone - every account then behaves as before.
  const admin = getSupabaseAdmin();
  const claim = parseSessionClaim(sessionHeader);
  const sessionId = claim.kind === "id" ? claim.id : null;
  // The named session (only ever looked up for THIS user), whether a
  // credential password exists, and the profile role: all in the same trip.
  const extras = `
              (select s."createdAt" from neon_auth.session s
                where s.id::text = $2::text and s."userId" = u.id and s."expiresAt" > now()) as s_created_at,
              exists (select 1 from neon_auth.account a
                       where a."userId" = u.id and a."providerId" = 'credential' and a.password is not null) as has_password,
              (select p.role from public.profiles p where p.id = u.id) as profile_role`;
  let rows: Record<string, unknown>[];
  try {
    rows = await admin.sql(
      `select u.id, u.email, u."emailVerified" as email_verified, u.name,
              to_char(u."updatedAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated_at,
              u."updatedAt" as updated_at_exact,
              v.user_id as v_user_id, v.email as v_email, v.created_at as v_created_at,
              v.creator_device_hash as v_device, v.verified_at as v_verified_at,
              v.pending_since as v_pending_since, v.sessions_not_before as v_not_before,
              v.email_changes as v_email_changes,${extras}
         from neon_auth."user" u
         left join public.account_verification v on v.user_id = u.id
        where u.id = $1::uuid`,
      [sub, sessionId],
    );
  } catch (error) {
    if (!/account_verification/.test(error instanceof Error ? error.message : String(error))) throw error;
    rows = await admin.sql(
      `select u.id, u.email, u."emailVerified" as email_verified, u.name,
              to_char(u."updatedAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated_at,
              u."updatedAt" as updated_at_exact,${extras}
         from neon_auth."user" u where u.id = $1::uuid`,
      [sub, sessionId],
    );
  }
  const row = rows[0];
  if (!row) throw new Error("Invalid or expired session.");

  return {
    id: String(row.id),
    email: String(row.email ?? ""),
    // Neon Auth records whether, not when; the last update is the closest
    // honest timestamp and every caller only tests it for truthiness.
    email_confirmed_at: row.email_verified === true ? String(row.updated_at) : null,
    phone: null,
    phone_confirmed_at: null,
    user_metadata: { name: row.name ?? null },
    token_iat: iat,
    auth_updated_at_ms: ms(row.updated_at_exact),
    verification: row.v_user_id
      ? {
          email: String(row.v_email ?? ""),
          createdAtMs: ms(row.v_created_at) ?? 0,
          creatorDeviceHash: row.v_device ? String(row.v_device) : null,
          verifiedAtMs: ms(row.v_verified_at),
          pendingSinceMs: ms(row.v_pending_since),
          sessionsNotBeforeMs: ms(row.v_not_before),
          emailChanges: Number(row.v_email_changes) || 0,
        }
      : null,
    session: { claim, live: row.s_created_at !== null && row.s_created_at !== undefined, createdAtMs: ms(row.s_created_at) },
    has_password: row.has_password === true,
    profile_role: typeof row.profile_role === "string" ? row.profile_role : null,
  };
}
