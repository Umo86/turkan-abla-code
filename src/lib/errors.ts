// Single source of truth for turning Supabase Auth / Firebase / Firestore errors
// into user-friendly copy. Mapped codes get safe copy; anything unmapped falls
// back to the SDK message, so keep this table current as new flows land.
//
// The copy itself lives in ./i18n/messages/validation.ts. This file only maps a
// CODE to a message key, which is why several codes share one key: the raw code
// is an API contract, the sentence is not. Relative ".ts" imports and an
// explicit `locale` argument keep the module alias-free and React-free, so a
// node test, an API route and a client component can all use it.

import type { Locale } from "./i18n/config.ts";
import { translate } from "./i18n/t.ts";
import { validationMessages } from "./i18n/messages/validation.ts";

type ValidationKey = keyof (typeof validationMessages)["en"];

const ERROR_KEYS: Record<string, ValidationKey> = {
  // Supabase Auth (AuthApiError.code). These were entirely missing, so every
  // Supabase failure fell through to the raw SDK text.
  otp_expired: "error.otpExpired",
  otp_disabled: "error.otpDisabled",
  over_email_send_rate_limit: "error.emailRateLimit",
  over_sms_send_rate_limit: "error.smsRateLimit",
  over_request_rate_limit: "error.requestRateLimit",
  email_exists: "error.emailExists",
  phone_exists: "error.phoneExists",
  user_already_exists: "error.userExists",
  invalid_credentials: "error.invalidCredentials",
  email_not_confirmed: "error.emailNotConfirmed",
  phone_not_confirmed: "error.phoneNotConfirmed",
  weak_password: "error.weakPassword",
  same_password: "error.samePassword",
  email_address_invalid: "error.invalidEmail",
  validation_failed: "error.validationFailed",
  sms_send_failed: "error.smsSendFailed",
  phone_provider_disabled: "error.phoneProviderDisabled",
  email_provider_disabled: "error.emailProviderDisabled",
  signup_disabled: "error.signupDisabled",
  user_not_found: "error.userNotFound",
  session_not_found: "error.sessionExpired",
  session_expired: "error.sessionExpired",
  captcha_failed: "error.captchaFailed",
  // Note: 'session_required' (raised by src/lib/supabaseAuth.ts) is deliberately
  // NOT mapped — each call site throws its own specific, already-friendly copy.

  // Auth - registration / login
  "auth/email-already-in-use": "error.emailExists",
  "auth/invalid-email": "error.invalidEmail",
  "auth/user-not-found": "error.userNotFoundEmail",
  "auth/wrong-password": "error.invalidCredentials",
  "auth/invalid-credential": "error.invalidCredentials",
  "auth/weak-password": "error.weakPasswordLength",
  "auth/too-many-requests": "error.tooManyRequests",
  "auth/network-request-failed": "error.network",
  "auth/user-disabled": "error.userDisabled",
  "auth/requires-recent-login": "error.requiresRecentLogin",
  "auth/popup-closed-by-user": "error.popupClosed",
  "auth/operation-not-allowed": "error.operationNotAllowed",

  // Auth - phone / OTP
  "auth/invalid-phone-number": "error.invalidPhone",
  "auth/missing-phone-number": "error.missingPhone",
  "auth/quota-exceeded": "error.smsQuota",
  "auth/code-expired": "error.otpExpired",
  "auth/invalid-verification-code": "error.invalidCode",
  "auth/invalid-verification-id": "error.verificationExpired",
  "auth/credential-already-in-use": "error.phoneExists",
  "auth/captcha-check-failed": "error.captchaFailed",

  // Auth - email verification / update
  "auth/invalid-action-code": "error.invalidActionCode",
  "auth/expired-action-code": "error.expiredActionCode",

  // Firestore
  "permission-denied": "error.permissionDenied",
  unavailable: "error.unavailable",
  "not-found": "error.notFound",
  "already-exists": "error.alreadyExists",
  "resource-exhausted": "error.resourceExhausted",
  cancelled: "error.cancelled",
  "deadline-exceeded": "error.deadlineExceeded",
};

/**
 * Maps a Supabase Auth / Firebase / Firestore (or any) error to a safe, friendly
 * message in the requested language.
 *
 * `fallback` and `locale` are both optional and default to English, so the call
 * sites that have not been localised yet keep compiling and keep behaving
 * exactly as before. An unmapped code still falls through to the SDK message.
 */
export const getFriendlyErrorMessage = (
  error: unknown,
  fallback?: string,
  locale: Locale = "en"
): string => {
  const code = (error as { code?: string } | null)?.code;
  const key = code ? ERROR_KEYS[code] : undefined;
  if (key) {
    return translate(validationMessages, locale, key);
  }
  // A dropped connection reaches here as the browser's own English text
  // ("Failed to fetch", "NetworkError when attempting to fetch resource",
  // "Load failed" on Safari) - shown raw even in Turkish. Say it properly.
  if (error instanceof Error && isNetworkFailure(error)) {
    return translate(validationMessages, locale, "error.network");
  }
  if (error instanceof Error && isReadableSentence(error.message)) {
    return error.message;
  }
  return fallback ?? translate(validationMessages, locale, "error.generic");
};

/**
 * Only a message a person can read is worth showing over the fallback.
 *
 * supabase-js builds its error message with JSON.stringify(body) as a last
 * resort, so a bodyless 500 from the auth server arrives here as the literal
 * string "{}" - which is exactly what users saw during the signup-trigger
 * outage (see migration 0022): a valid code, a server fault, and a red banner
 * reading "{}". A message with no letters in it is debugging residue, not
 * copy; the caller's fallback sentence is strictly more useful.
 */
function isReadableSentence(message: string): boolean {
  return typeof message === "string" && /\p{L}/u.test(message);
}

function isNetworkFailure(error: Error): boolean {
  return /^(failed to fetch|load failed|networkerror when attempting to fetch resource\.?|network request failed|fetch failed)$/i.test(error.message.trim());
}

export default getFriendlyErrorMessage;

/**
 * Is this the failure of REDEEMING a 6-digit email code because the code is
 * wrong or has expired? Neon Auth's adapter files a refused code under the
 * generic "validation_failed" (which getFriendlyErrorMessage words as "check
 * the details you entered"), so the code-entry screens ask this first and
 * show the code-specific message instead. Only for errors from a code
 * redemption; the answer never depends on whether the email is registered.
 */
const WRONG_CODE_CODES = new Set([
  "validation_failed",
  "otp_expired",
  "invalid_otp",
  "INVALID_OTP",
  "OTP_EXPIRED",
  "TOO_MANY_ATTEMPTS",
  "invalid_code",
  "auth/invalid-verification-code",
  "auth/code-expired",
]);
export function isWrongCodeError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code && WRONG_CODE_CODES.has(code)) return true;
  const message = error instanceof Error ? error.message : "";
  return /\b(otp|code|token)\b.*\b(invalid|expired|incorrect)\b|\b(invalid|expired|incorrect)\b.*\b(otp|code|token)\b/i.test(message);
}
