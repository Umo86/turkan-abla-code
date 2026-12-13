/**
 * Client-safe date formatting.
 *
 * Deliberately NOT `server-only` - these run in components. The one existing
 * date helper, formatLongDate() in src/lib/bookingEmails.ts, is behind
 * `import "server-only"` and pulls in Resend and the Supabase admin client, so
 * it cannot be reused here.
 *
 * Uses Intl rather than date-fns: it costs nothing in bundle size and avoids
 * date-fns v4's format tokens, where `YYYY` and `DD` throw rather than doing
 * what you expect. The month name is DISPLAY copy, so it follows the caller's
 * locale - `formatMonthYear` is the shared helper that decides how. Relative
 * ".ts" imports keep this module loadable by node tests, like validation.ts.
 */

import type { Locale } from "./i18n/config.ts";
import { formatMonthYear } from "./i18n/format.ts";

/**
 * "Member since March 2026" / "Mart 2026", or "" when there is nothing
 * sensible to show.
 *
 * Accepts an ISO timestamp (the `profiles.created_at` timestamptz) or epoch
 * millis (the legacy `profiles.extra.createdAt`).
 *
 * Month-and-year on purpose: this is a trust signal, not a record, and coarser
 * granularity sidesteps every timezone-boundary question about which day a
 * signup "really" happened on.
 */
export function formatMemberSince(
  value: string | number | null | undefined,
  locale: Locale = "en"
): string {
  if (value === null || value === undefined || value === "") return "";

  const date = typeof value === "number" ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return formatMonthYear(locale, date);
}

/**
 * Picks the trustworthy join timestamp off a flattened profile object.
 *
 * `created_at` wins over `extra.createdAt` for two concrete reasons:
 *
 *  1. `created_at` is `timestamptz not null default now()`, so it is populated
 *     on every insert path. `extra.createdAt` is written by
 *     /api/account/bootstrap, which is called fire-and-forget with a swallowed
 *     catch and a 5/hour rate limit - so it can simply be missing.
 *  2. blankProfileRow() in testAccounts.shapes.mjs replaces `extra` wholesale
 *     with a fresh `createdAt: Date.now()`. After `npm run test:accounts:reset`
 *     the extra value LIES about the join date while `created_at` keeps the truth.
 *
 * Both survive the client-side `{ ...row, ...row.extra }` flattening because the
 * keys differ in case.
 */
export function memberSinceFrom(
  profile: Record<string, unknown> | null | undefined,
  locale: Locale = "en"
): string {
  if (!profile) return "";
  const createdAt = profile.created_at as string | undefined;
  if (createdAt) return formatMemberSince(createdAt, locale);
  return formatMemberSince(profile.createdAt as number | undefined, locale);
}
