import "server-only";

import type { Locale } from "@/lib/i18n/config";
import { translate } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Denylist filter for error messages that leave the server. Routes echo
// `error.message` so genuinely user-facing copy ("This offer is sold out")
// reaches the UI - but infrastructure errors (a bad service key, a missing
// table, a Postgres detail) must never be shown to a business owner as if
// they did something wrong. Matching messages collapse to a friendly retry.
const INFRA_PATTERNS: RegExp[] = [
  /invalid api key/i,
  // JavaScript runtime errors are bugs, never user-facing copy (QA C2 showed
  // "Cannot read properties of undefined (reading 'Lashes & Brows')").
  /cannot read propert/i,
  /is not a function/i,
  /is not defined/i,
  /is not iterable/i,
  /schema cache/i,
  /service_role/i,
  /jwt/i,
  /postgrest/i,
  /pgrst\d+/i,
  /relation ".+" does not exist/i,
  /column .+ does not exist/i,
  /violates .+ constraint/i,
  /invalid input syntax/i,
  // More raw Postgres text (r51: "value ... is out of range for type integer"
  // reached a business owner from /api/products).
  /out of range for type/i,
  /duplicate key value/i,
  /null value in column/i,
  /syntax error at or near/i,
  /function .+ does not exist/i,
  /could not find the function/i,
  /permission denied for/i,
  /deadlock detected/i,
  /canceling statement/i,
  /numeric field overflow/i,
  /value too long for type/i,
  /fetch failed/i,
  /econnrefused/i,
  /timeout/i,
  // Configuration and provider internals: env var names, Stripe ids/keys.
  /\b[A-Z][A-Z0-9]*_[A-Z0-9_]{3,}\b/,
  /\b(sk|rk|pk)_(live|test)_/i,
  /\b(price|prod|sub|cus|acct|pi|ch|re|in|seti|pm)_[A-Za-z0-9]{8,}/,
  /no such (customer|price|subscription|account|payment)/i,
];

/** English text of the infrastructure fallback, kept for existing importers. */
export const INFRA_ERROR_FALLBACK = apiMessages.en["common.infraFallback"];

/** The same sentence in the reader's language. */
export function infraErrorFallback(locale?: Locale): string {
  return translate(apiMessages, locale ?? "en", "common.infraFallback");
}

/**
 * Message safe to return to the browser: real copy passes, infra noise doesn't.
 *
 * `fallback` is already translated by the caller (every handler binds the api
 * dictionary before it builds a response), so only the infrastructure
 * substitute needs a locale here - it is the one string this module owns.
 */
export function publicErrorMessage(error: unknown, fallback: string, locale?: Locale): string {
  const message = error instanceof Error ? error.message : "";
  if (!message) return fallback;
  // The rate limiters throw this English sentence; say it in the reader's language.
  if (/^too many requests\b/i.test(message)) return translate(apiMessages, locale ?? "en", "common.tooManyRequests");
  if (INFRA_PATTERNS.some((pattern) => pattern.test(message))) {
    return infraErrorFallback(locale);
  }
  return message;
}

/** Does this error look like configuration/provider noise rather than user-facing copy? */
export function isInfraError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return Boolean(message) && INFRA_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * For routes that hand the owner to Stripe (plan checkout, the Turkey
 * membership, Connect onboarding). A missing price id or a key without the
 * right permission is not something the owner can retry their way out of, so
 * instead of a raw 500 with "temporarily unavailable" they get a specific,
 * translated sentence (`unavailable`) and a 503. Anything else keeps the
 * usual publicErrorMessage treatment.
 */
export function paymentSetupError(
  error: unknown,
  messages: { fallback: string; unavailable: string },
  locale?: Locale
): { message: string; status: number; unavailable: boolean } {
  if (isInfraError(error)) return { message: messages.unavailable, status: 503, unavailable: true };
  const message = publicErrorMessage(error, messages.fallback, locale);
  const status = /authorization|authorized|token|session|bearer/i.test(error instanceof Error ? error.message : "") ? 401 : 500;
  return { message, status, unavailable: false };
}
