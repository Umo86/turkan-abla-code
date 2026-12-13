/**
 * Higher-risk treatments - the ONE list.
 *
 * Owner decision (2026-11-29): these categories are allowed, but before they
 * can go live the business gives licence or registration details in the
 * dashboard checklist, and the public page shows a small neutral "licence
 * details not yet checked" note for them until an admin marks the details
 * reviewed (/gs > Businesses). There is no document upload and no Verified
 * badge workflow here (a follow-up).
 *
 * What is asked (the fields only; this module gives no legal advice):
 *   every listed category  - the council or authority that issued the
 *                            licence or registration, and its number
 *   injectables            - also the prescriber's name and professional
 *                            registration number
 *
 * WORDING IN THE UI NEEDS SOLICITOR SIGN-OFF before launch. It must never say
 * or imply that Turkan Abla has checked anything until an admin has reviewed
 * it, and it says "reviewed", never "verified" or "approved".
 *
 * Values are the stored category names from src/lib/constants.ts.
 * Dependency-free for `node --test`.
 */

export interface RegulatedCategoryRule {
  /** Botulinum toxin and dermal fillers: a prescriber is involved. */
  needsPrescriber: boolean;
}

export const REGULATED_CATEGORIES: Readonly<Record<string, RegulatedCategoryRule>> = {
  "Botox & Fillers": { needsPrescriber: true },
  // "Aesthetics" covers aesthetics and injectables.
  Aesthetics: { needsPrescriber: true },
  "Laser Hair Removal": { needsPrescriber: false },
  Tattoo: { needsPrescriber: false },
  Piercing: { needsPrescriber: false },
  "Teeth Whitening": { needsPrescriber: false },
};

export function isRegulatedCategory(category: unknown): boolean {
  return typeof category === "string" && Object.prototype.hasOwnProperty.call(REGULATED_CATEGORIES, category);
}

/** The regulated categories among `categories`, in their given order, without repeats. */
export function regulatedCategoriesIn(categories: readonly unknown[]): string[] {
  return [...new Set(categories.filter(isRegulatedCategory) as string[])];
}

export function needsPrescriber(categories: readonly unknown[]): boolean {
  return regulatedCategoriesIn(categories).some((category) => REGULATED_CATEGORIES[category].needsPrescriber);
}

/** Stored at businesses.extra.licence. Private: never in the public payload. */
export interface LicenceDetails {
  authorityName: string;
  licenceNumber: string;
  prescriberName: string;
  prescriberRegistration: string;
  submittedAt: number | null;
  /** Set by an admin after looking at the details. Cleared when they change. */
  reviewedAt: number | null;
  reviewedBy: string | null;
}

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

export function readLicence(value: unknown): LicenceDetails {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    authorityName: text(raw.authorityName, 120),
    licenceNumber: text(raw.licenceNumber, 60),
    prescriberName: text(raw.prescriberName, 120),
    prescriberRegistration: text(raw.prescriberRegistration, 40),
    submittedAt: typeof raw.submittedAt === "number" ? raw.submittedAt : null,
    reviewedAt: typeof raw.reviewedAt === "number" ? raw.reviewedAt : null,
    reviewedBy: typeof raw.reviewedBy === "string" ? raw.reviewedBy : null,
  };
}

export type LicenceErrors = Partial<Record<"authorityName" | "licenceNumber" | "prescriberName" | "prescriberRegistration", "required" | "too_short" | "invalid_registration">>;

/**
 * Checks the owner's licence form for the categories they offer. Returns the
 * details to store (review stamp cleared if anything changed) or errors.
 */
export function validateLicence(
  input: Record<string, unknown>,
  categories: readonly unknown[],
  previous: unknown,
  now: number,
): { ok: true; value: LicenceDetails } | { ok: false; errors: LicenceErrors } {
  const errors: LicenceErrors = {};
  const authorityName = text(input.authorityName, 120);
  const licenceNumber = text(input.licenceNumber, 60);
  const prescriberName = text(input.prescriberName, 120);
  const prescriberRegistration = text(input.prescriberRegistration, 40).toUpperCase();
  if (!authorityName) errors.authorityName = "required";
  else if (authorityName.length < 2) errors.authorityName = "too_short";
  if (!licenceNumber) errors.licenceNumber = "required";
  else if (!/[A-Za-z0-9]/.test(licenceNumber) || licenceNumber.length < 2) errors.licenceNumber = "invalid_registration";
  const prescriber = needsPrescriber(categories);
  if (prescriber) {
    if (!prescriberName) errors.prescriberName = "required";
    else if (prescriberName.length < 2) errors.prescriberName = "too_short";
    if (!prescriberRegistration) errors.prescriberRegistration = "required";
    else if (!/^[A-Z0-9][A-Z0-9 /-]{2,39}$/.test(prescriberRegistration)) errors.prescriberRegistration = "invalid_registration";
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const before = readLicence(previous);
  const value: LicenceDetails = {
    authorityName,
    licenceNumber,
    prescriberName: prescriber ? prescriberName : "",
    prescriberRegistration: prescriber ? prescriberRegistration : "",
    submittedAt: now,
    reviewedAt: null,
    reviewedBy: null,
  };
  const unchanged =
    before.authorityName === value.authorityName &&
    before.licenceNumber === value.licenceNumber &&
    before.prescriberName === value.prescriberName &&
    before.prescriberRegistration === value.prescriberRegistration;
  if (unchanged && before.reviewedAt) {
    value.reviewedAt = before.reviewedAt;
    value.reviewedBy = before.reviewedBy;
    value.submittedAt = before.submittedAt ?? now;
  }
  return { ok: true, value };
}

/** Are the details the categories need all there? (Not whether anyone checked them.) */
export function licenceDetailsComplete(licence: unknown, categories: readonly unknown[]): boolean {
  if (regulatedCategoriesIn(categories).length === 0) return true;
  const details = readLicence(licence);
  if (!details.authorityName || !details.licenceNumber) return false;
  if (needsPrescriber(categories) && (!details.prescriberName || !details.prescriberRegistration)) return false;
  return true;
}

/**
 * The regulated categories to mark "licence details not yet checked" on the
 * public page: every one offered, until an admin has reviewed the details.
 */
export function unreviewedRegulatedCategories(categories: readonly unknown[], licence: unknown): string[] {
  const regulated = regulatedCategoriesIn(categories);
  if (regulated.length === 0) return [];
  return readLicence(licence).reviewedAt ? [] : regulated;
}
