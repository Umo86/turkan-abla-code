/**
 * The category a business is labelled with in public (profile header,
 * /discover cards, recommendations) and in its own profile editor (QA H4).
 *
 * `extra.primaryCategory` is ALSO rewritten by the service catalogue sync
 * (src/lib/servicesServer.ts) to the category of the cheapest active
 * service, so an owner who chose "Hair Styling" was shown as "Nails" once a
 * manicure was the cheapest thing on the menu. The owner's own choice wins:
 *
 *   1. extra.ownerPrimaryCategory - set whenever the owner saves a category
 *      in Dashboard > Profile (/api/account/business-profile);
 *   2. extra.signupCategories[0]  - the first category picked at sign-up
 *      (written by the business sign-up flow);
 *   3. extra.primaryCategory      - the stored value, for older rows;
 *   4. the first service's category, then "Beauty".
 *
 * Import-free so node --test can load it.
 */
export function chosenPrimaryCategory(extra: Record<string, unknown> | null | undefined, firstServiceCategory?: unknown): string {
  const e = extra && typeof extra === "object" ? extra : {};
  const str = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : "");
  const signup = Array.isArray(e.signupCategories) ? str(e.signupCategories[0]) : "";
  return str(e.ownerPrimaryCategory) || signup || str(e.primaryCategory) || str(firstServiceCategory) || "Beauty";
}
