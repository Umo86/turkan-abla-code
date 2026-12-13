import "server-only";

import { neon } from "@neondatabase/serverless";
import { SqlRestClient, toSqlRestError, type SqlExecutor, type SqlRestError } from "@/lib/db/sqlRest";

/**
 * Trusted server-side database access (Neon).
 *
 * On Supabase this was supabase-js with the service-role key, i.e. PostgREST
 * with RLS bypassed. On Neon the server connects straight to Postgres as the
 * database owner (which bypasses RLS the same way) and SqlRestClient keeps the
 * PostgREST-style `.from().select().eq()` API, so the ~100 call sites that
 * import getSupabaseAdmin() did not have to change.
 *
 * This client bypasses Row-Level Security, so it must NEVER be imported into
 * client components or exposed to the browser - `server-only` enforces that.
 *
 * Requires:
 *   DATABASE_URL - Neon connection string for the database owner role
 *                  (server-only secret; never NEXT_PUBLIC_).
 *
 * The name stays getSupabaseAdmin() during the trial migration so the diff is
 * reviewable; it can be renamed once Supabase is gone.
 */

type AuthAdminUser = {
  id: string;
  email: string;
  email_confirmed_at: string | null;
  last_sign_in_at: string | null;
  created_at: string;
  user_metadata: Record<string, unknown>;
  app_metadata: Record<string, unknown>;
};

type AuthAdminResult<T> = Promise<{ data: T; error: SqlRestError | null }>;

export interface AdminClient {
  from: SqlRestClient["from"];
  rpc: SqlRestClient["rpc"];
  /** Raw parameterised SQL for the few places that need more than the builder. */
  sql: SqlExecutor;
  auth: {
    admin: {
      getUserById(id: string): AuthAdminResult<{ user: AuthAdminUser | null }>;
      listUsers(options?: { page?: number; perPage?: number }): AuthAdminResult<{ users: AuthAdminUser[] }>;
      deleteUser(id: string): AuthAdminResult<null>;
    };
  };
}

let cached: AdminClient | null = null;

/** The user shape Supabase's auth.admin API returned, built from neon_auth. */
const AUTH_USER_SELECT = `
  select u.id,
         u.email,
         case when u."emailVerified" then to_char(u."updatedAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end as email_confirmed_at,
         (select to_char(max(s."createdAt") at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from neon_auth.session s where s."userId" = u.id) as last_sign_in_at,
         to_char(u."createdAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at,
         jsonb_build_object('name', u.name) as user_metadata
    from neon_auth."user" u`;

function toAuthUser(row: Record<string, unknown>): AuthAdminUser {
  return {
    id: String(row.id),
    email: String(row.email ?? ""),
    email_confirmed_at: (row.email_confirmed_at as string | null) ?? null,
    last_sign_in_at: (row.last_sign_in_at as string | null) ?? null,
    created_at: String(row.created_at ?? ""),
    user_metadata: (row.user_metadata as Record<string, unknown>) ?? {},
    // Supabase-only concept (service-role-writable metadata). Nothing in
    // neon_auth corresponds to it, so it is always empty here.
    app_metadata: {},
  };
}

export function createAdminClient(exec: SqlExecutor): AdminClient {
  const rest = new SqlRestClient(exec);
  return {
    from: (table) => rest.from(table),
    rpc: (fn, args) => rest.rpc(fn, args),
    sql: exec,
    auth: {
      admin: {
        async getUserById(id) {
          try {
            const rows = await exec(`${AUTH_USER_SELECT} where u.id = $1::uuid`, [id]);
            return { data: { user: rows[0] ? toAuthUser(rows[0]) : null }, error: null };
          } catch (error) {
            return { data: { user: null }, error: toSqlRestError(error) };
          }
        },
        async listUsers(options = {}) {
          const perPage = Math.min(Math.max(Number(options.perPage) || 50, 1), 1000);
          const page = Math.max(Number(options.page) || 1, 1);
          try {
            const rows = await exec(`${AUTH_USER_SELECT} order by u."createdAt", u.id limit $1 offset $2`, [perPage, (page - 1) * perPage]);
            return { data: { users: rows.map(toAuthUser) }, error: null };
          } catch (error) {
            return { data: { users: [] }, error: toSqlRestError(error) };
          }
        },
        async deleteUser(id) {
          // Supabase cascaded auth.users -> public.profiles through a foreign
          // key. neon_auth is managed by Neon (no FK into it), so the profile is
          // removed in the same statement; its own FKs cascade from there.
          // neon_auth.session/account cascade from neon_auth.user.
          try {
            const rows = await exec(
              `with p as (delete from public.profiles where id = $1::uuid),
                    u as (delete from neon_auth."user" where id = $1::uuid returning id)
               select count(*)::int as n from u`,
              [id],
            );
            if (!rows[0] || Number(rows[0].n) === 0) {
              return { data: null, error: { message: "User not found", code: "user_not_found", details: null, hint: null } };
            }
            // The verify-later record (migration 0043) holds the email too and
            // has no foreign key into neon_auth: remove it with the account.
            // Separate and best effort, so a database without that table
            // still deletes accounts.
            await exec(`delete from public.account_verification where user_id = $1::uuid`, [id]).catch(() => undefined);
            return { data: null, error: null };
          } catch (error) {
            return { data: null, error: toSqlRestError(error) };
          }
        },
      },
    },
  };
}

export function getSupabaseAdmin(): AdminClient {
  if (cached) return cached;

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured on the server.");

  const sql = neon(url);
  cached = createAdminClient(async (text, params) => (await sql.query(text, params)) as Record<string, unknown>[]);
  return cached;
}
