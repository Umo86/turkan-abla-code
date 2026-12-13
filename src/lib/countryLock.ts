/**
 * A business's country decides the currency of its prices and whether its
 * customers can pay by card online (its own Stripe account, only in a Stripe
 * Connect country). The plans and their prices are the same everywhere. Once the country is on
 * record it is LOCKED for the owner - only an admin can change it: a Stripe
 * account's country is fixed, and prices would silently change currency.
 *
 * When is it "on record"? From the moment the business row exists with a
 * country, or - before that - once the account's sign-up step is finished
 * (the country was sent with the verified account to /api/account/bootstrap).
 * Until then the owner may change it freely on step 1.
 *
 * Pure and dependency-free (relative .ts imports only) for `node --test`.
 */

import { isSupportedCountry, knownBusinessCountry, normalizeCountry } from "./markets.ts";

export const COUNTRY_LOCK_ERROR = "country_locked" as const;

export interface CountryDecision {
  /** The country to store (always a supported ISO code). */
  country: string;
  /** True when a different country was submitted and refused. */
  refused: boolean;
}

/**
 * @param stored    the country already on record ("" / null / undefined = none yet)
 * @param submitted what the request asked for (ignored when absent)
 * @param isAdmin   admins may change a locked country
 */
export function decideCountry(stored: unknown, submitted: unknown, isAdmin = false): CountryDecision {
  const hasStored = typeof stored === "string" && knownBusinessCountry(stored) !== null;
  const hasSubmitted = typeof submitted === "string" && submitted.trim() !== "" && isSupportedCountry(submitted);
  if (!hasStored) return { country: normalizeCountry(hasSubmitted ? submitted : "GB"), refused: false };
  const current = normalizeCountry(stored);
  if (!hasSubmitted) return { country: current, refused: false };
  const wanted = normalizeCountry(submitted);
  if (wanted === current) return { country: current, refused: false };
  if (isAdmin) return { country: wanted, refused: false };
  return { country: current, refused: true };
}

/** The country on record for a business row (matching_profile.country), or "". */
export function storedBusinessCountry(row: { matching_profile?: unknown } | null | undefined): string {
  const profile = row?.matching_profile;
  if (!profile || typeof profile !== "object") return "";
  const country = (profile as { country?: unknown }).country;
  return typeof country === "string" && knownBusinessCountry(country) !== null ? normalizeCountry(country) : "";
}
