export interface LocalEnvironment {
  NODE_ENV?: string;
  VERCEL?: string;
  VERCEL_ENV?: string;
  LOCAL_DISABLE_CONTACT_VERIFICATION?: string;
}

/** True only for a developer's own machine - never on Vercel, never in prod. */
export function isLocalDevEnvironment(env: LocalEnvironment = process.env): boolean {
  return env.NODE_ENV === "development" && env.VERCEL !== "1" && !env.VERCEL_ENV;
}

/**
 * Skips the email/SMS contact-verification gates for local development.
 * Requires the explicit LOCAL_DISABLE_CONTACT_VERIFICATION=true opt-in on top
 * of being a local dev run (this used to also require the Firebase emulators,
 * which are gone with the Supabase migration - the env flag is the switch now).
 */
export function isLocalContactVerificationBypassEnabled(
  env: LocalEnvironment = process.env,
): boolean {
  return isLocalDevEnvironment(env) && env.LOCAL_DISABLE_CONTACT_VERIFICATION === "true";
}
