/**
 * Determines which required "Personal Details" fields (Settings & Billing tab,
 * ProfilePage "Personal Details" sub-tab) are still missing from a user's
 * Firestore users/{uid} profile document.
 *
 * Field names mirror exactly what ProfilePage.tsx reads on load and writes on
 * save (see its useEffect load() and handleSavePersonal()):
 *   - name: data.name || data.displayName
 *   - sex: data.sex
 *   - dob: data.birthday || data.dob
 *   - location: data.recommendationPreferences?.city || data.location
 *   - postcode: data.recommendationPreferences?.postcode || data.postcode
 *   - address: data.addressLine
 *   - country: data.recommendationPreferences?.country (set for customers via
 *       the onboarding API) || data.matchingProfile?.country (set for
 *       businesses during business onboarding, see src/lib/onboarding.ts /
 *       src/app/business/login/page.tsx) || data.country
 *
 * Optional fields (never counted as missing): nickname, avatar, interests.
 *
 * Returns stable IDS, not display strings. The English words used to come out
 * of here, which made the banner untranslatable; the labels now live in
 * src/lib/i18n/messages/dashboard.ts as PERSONAL_FIELD_LABEL_KEYS, keyed by
 * these ids. Keep the two in step - the map is typed against PersonalFieldId,
 * so adding a field here without a label is a compile error.
 */

import { postcodeRequiredIn } from "./markets.ts";

/** Stable identifiers for the required Personal Details fields. */
export type PersonalFieldId =
  | "fullName"
  | "sex"
  | "dob"
  | "location"
  | "country"
  | "postcode"
  | "address";

/** Every required field, in the order the banner should list them. */
export const PERSONAL_FIELD_IDS: readonly PersonalFieldId[] = [
  "fullName",
  "sex",
  "dob",
  "location",
  "country",
  "postcode",
  "address",
] as const;

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
}

/**
 * Fields a BUSINESS owner is not asked for: their sex plays no part in a
 * business account, and their age was verified in onboarding (only the
 * birthday's day/month is kept, by design). Asking again made the banner
 * impossible to clear.
 */
const NOT_ASKED_OF_BUSINESS: ReadonlySet<PersonalFieldId> = new Set<PersonalFieldId>(["sex", "dob"]);

/** The fields the banner asks this role for. */
export function personalFieldsFor(role?: string | null): PersonalFieldId[] {
  return PERSONAL_FIELD_IDS.filter((field) => role !== "business" || !NOT_ASKED_OF_BUSINESS.has(field));
}

/**
 * Takes the camelCase profile (extra spread on top). For a business owner,
 * pass the business's own matching profile and street address too
 * (`matchingProfile`, `businessAddress`): those were given in onboarding and
 * count, rather than being asked for a second time.
 */
export function getMissingPersonalFields(
  profile: Record<string, unknown> | null | undefined,
  options: { role?: string | null } = {}
): PersonalFieldId[] {
  const role = options.role ?? (profile ? (profile.role as string | undefined) : undefined);
  if (!profile) {
    return personalFieldsFor(role);
  }

  const recommendationPreferences = (profile.recommendationPreferences as Record<string, unknown> | undefined) || undefined;
  const matchingProfile = (profile.matchingProfile as Record<string, unknown> | undefined) || undefined;

  const missing: PersonalFieldId[] = [];

  if (isBlank(profile.name) && isBlank(profile.displayName)) missing.push("fullName");
  if (isBlank(profile.sex)) missing.push("sex");
  if (isBlank(profile.birthday) && isBlank(profile.dob) && isBlank(profile.dateOfBirth)) missing.push("dob");
  if (isBlank(recommendationPreferences?.city) && isBlank(profile.location) && isBlank(matchingProfile?.city)) missing.push("location");
  if (isBlank(recommendationPreferences?.country) && isBlank(matchingProfile?.country) && isBlank(profile.country)) missing.push("country");
  // Only where postcodes are universal (the UK, Gibraltar, Europe - see
  // postcodeRequiredIn): in Turkey and the many countries without postcodes
  // the field is optional, so an empty one must not keep the banner up.
  const country = [recommendationPreferences?.country, matchingProfile?.country, profile.country].find((value) => !isBlank(value));
  const postcodeExpected = country === undefined || postcodeRequiredIn(country);
  if (postcodeExpected && isBlank(recommendationPreferences?.postcode) && isBlank(profile.postcode) && isBlank(matchingProfile?.postcode)) missing.push("postcode");
  if (isBlank(profile.addressLine) && isBlank(profile.businessAddress)) missing.push("address");

  const asked = new Set(personalFieldsFor(role));
  return missing.filter((field) => asked.has(field));
}
