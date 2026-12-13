import "server-only";

/**
 * Bridges the app's historical camelCase profile shape (every API route reads
 * `user.profile.emailVerified`, `displayName`, etc.) to the Supabase
 * `public.profiles` table, whose columns are snake_case plus an `extra` jsonb
 * catch-all for fields that never got a dedicated column.
 *
 *  - rowToProfile(): snake_case row -> camelCase object, with `extra` spread on
 *    top so callers keep their existing `user.profile.<camelCaseField>` reads.
 *  - profileToRow(): camelCase patch -> { known columns..., extra } so trusted
 *    server writes land in the right column and anything unknown is preserved in
 *    `extra` rather than throwing "column does not exist".
 *
 * Reads never fail on unknown columns and writes never drop data, which keeps
 * the large surface of routes migrating off Firestore working unchanged.
 */

// camelCase field name -> profiles column name. Anything not listed here is
// carried in the `extra` jsonb column.
const PROFILE_COLUMN_MAP: Record<string, string> = {
  id: "id",
  email: "email",
  role: "role",
  // Admin status lives in a dedicated column that `authenticated` cannot write
  // (see migration 0023). It is deliberately NOT part of the client-writable
  // `extra` blob, and must never be sourced from it — see the strip below.
  isAdmin: "is_admin",
  displayName: "display_name",
  nickname: "nickname",
  avatar: "avatar",
  phoneNumber: "phone_number",
  dateOfBirth: "date_of_birth",
  birthdayDay: "birthday_day",
  birthdayMonth: "birthday_month",
  birthdayConfirmed: "birthday_confirmed",
  ageVerifiedAt: "age_verified_at",
  onboardingCompleted: "onboarding_completed",
  acceptedTerms: "accepted_terms",
  emailVerified: "email_verified",
  emailVerifiedAt: "email_verified_at",
  phoneVerified: "phone_verified",
  phoneVerifiedAt: "phone_verified_at",
  referredByCode: "referred_by_code",
  recommendationPreferences: "recommendation_preferences",
  stripeCustomerId: "stripe_customer_id",
  // NOTE: created_at / updated_at are intentionally NOT mapped. The app stores
  // epoch-millis `createdAt` (see src/lib/auth.ts); the DB columns are timestamptz
  // with their own defaults. Epoch-millis timestamps live in `extra` so they never
  // collide with the timestamptz columns.
};

const COLUMN_TO_CAMEL: Record<string, string> = Object.fromEntries(
  Object.entries(PROFILE_COLUMN_MAP).map(([camel, col]) => [col, camel])
);

/**
 * Converts a raw `profiles` row into the camelCase object the rest of the app
 * expects. Fields stored in `extra` are spread on top so `profile.<field>`
 * keeps working for everything that never got its own column.
 */
export function rowToProfile(row: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!row) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === "extra") continue;
    out[COLUMN_TO_CAMEL[key] ?? key] = value;
  }
  const extra = row.extra;
  if (extra && typeof extra === "object" && !Array.isArray(extra)) {
    // SECURITY: `extra` is client-writable (0002 grants UPDATE(extra) to
    // `authenticated`), so it must NEVER be able to shadow the fields that
    // authorization depends on. Strip them before spreading — `isAdmin` comes
    // only from the is_admin column above, and `role`/`admin` only from their
    // clamped column. Without this a user could self-grant admin by writing
    // extra.isAdmin/extra.role.
    const { isAdmin: _drop1, admin: _drop2, role: _drop3, ...safeExtra } =
      extra as Record<string, unknown>;
    void _drop1;
    void _drop2;
    void _drop3;
    Object.assign(out, safeExtra);
  }
  return out;
}

/**
 * Splits a camelCase patch into { known snake_case columns..., extra: {...} }
 * suitable for a Supabase insert/update. Unknown fields are collected into
 * `extra`. Pass the existing row's `extra` as `baseExtra` to merge rather than
 * replace it (jsonb columns are written whole).
 */
export function profileToRow(
  patch: Record<string, unknown>,
  baseExtra: Record<string, unknown> = {}
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  const extra: Record<string, unknown> = { ...baseExtra };
  for (const [key, value] of Object.entries(patch)) {
    const column = PROFILE_COLUMN_MAP[key];
    if (column) {
      row[column] = value;
    } else {
      extra[key] = value;
    }
  }
  if (Object.keys(extra).length > 0) row.extra = extra;
  return row;
}
