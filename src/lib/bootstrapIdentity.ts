/**
 * r27 (live test, flow 2): two browsers with the same inbox. A finished wizard
 * step 1 (profile made with A's name and phone); B then signed in with an
 * older, still-valid code and its bootstrap REPLACED the name and phone with
 * B's answers. Holding the inbox is not a takeover, but identity fields must
 * never be swapped silently.
 *
 * So for a profile that already exists, bootstrap "resumes": each identity
 * field below is written only where the profile has none yet. Changing one
 * goes through the settings/profile routes, which carry their own checks
 * (one phone per business account, the country lock).
 */

/** Fields written together; a group is kept whole when any part is present. */
export const IDENTITY_FIELD_GROUPS: readonly (readonly string[])[] = [
  ["displayName"],
  ["nickname"],
  ["firstName", "lastName"],
  ["phoneNumber", "businessPhone"],
  ["dateOfBirth", "birthdayDay", "birthdayMonth", "birthdayConfirmed"],
  ["country"],
];

const present = (value: unknown) => value !== undefined && value !== null && value !== "";

/**
 * The bootstrap patch with every identity group the existing profile already
 * has removed. A new account (no profile) gets the patch unchanged.
 */
export function withoutExistingIdentity(
  patch: Record<string, unknown>,
  existing: Record<string, unknown> | null,
): Record<string, unknown> {
  if (!existing) return patch;
  const out = { ...patch };
  for (const group of IDENTITY_FIELD_GROUPS) {
    if (group.some((field) => present(existing[field]))) {
      for (const field of group) delete out[field];
    }
  }
  return out;
}
