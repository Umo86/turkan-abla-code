/**
 * The account holder's first and last name, as they typed them.
 *
 * Signup asks for First name and Last name separately but auth (and
 * profiles.display_name) only keep the joined "First Last" string, which the
 * dashboard then re-split at the FIRST space - so "TEST Bella" / "Tester"
 * came back as "TEST" / "Bella Tester" and the greeting said "Welcome, TEST".
 *
 * Order of trust: the names saved from the profile editor (businesses.extra
 * ownerFirstName/ownerLastName), then the two fields stored at signup
 * (profiles.extra firstName/lastName), and only for old accounts with neither
 * a split of display_name - at the LAST space, which is right far more often
 * for multi-word first names ("Mary Ann Smith") than the first.
 * Pure, so node --test can pin it.
 */
export function resolveOwnerName(input: {
  savedFirst?: unknown;
  savedLast?: unknown;
  signupFirst?: unknown;
  signupLast?: unknown;
  displayName?: unknown;
}): { firstName: string; lastName: string } {
  const clean = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
  const savedFirst = clean(input.savedFirst);
  const savedLast = clean(input.savedLast);
  if (savedFirst || savedLast) return { firstName: savedFirst, lastName: savedLast };
  const signupFirst = clean(input.signupFirst);
  const signupLast = clean(input.signupLast);
  if (signupFirst || signupLast) return { firstName: signupFirst, lastName: signupLast };
  const display = clean(input.displayName);
  if (!display) return { firstName: "", lastName: "" };
  const cut = display.lastIndexOf(" ");
  if (cut <= 0) return { firstName: display, lastName: "" };
  return { firstName: display.slice(0, cut), lastName: display.slice(cut + 1) };
}
