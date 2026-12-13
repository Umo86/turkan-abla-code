/**
 * Security S2 (r55): the email address an account has PROVED it owns, or "".
 *
 * Account deletion used to wipe every business's CRM (clients) rows for the
 * account's email and delete the Brevo contact for it - with no check that
 * the account had ever proved the address. A verify-later (unverified)
 * account registered with someone else's address could erase that person's
 * client records at every salon. Only a confirmed auth email
 * (email_confirmed_at set) on an account that is not in the verify-later
 * "unverified" step counts; the profile's copy of the email is never trusted
 * on its own (it is the auth email that was proved).
 *
 * Dependency-free so node --test can pin it.
 */
export function provedEmail(user: {
  email?: string | null;
  email_confirmed_at?: string | null;
  verifyLater?: { unverified?: boolean } | null;
}): string {
  if (!user.email_confirmed_at) return "";
  if (user.verifyLater?.unverified !== false) return "";
  return String(user.email || "").trim().toLowerCase();
}
