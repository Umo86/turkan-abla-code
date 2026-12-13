/**
 * The short checklist forms on the dashboard: what each accepts, the field
 * rules (as error codes, shown next to the field) and what "done" means.
 * Shared by the browser (instant answers) and PATCH /api/account/business-setup
 * (the real rule). Nothing here duplicates what Stripe Connect collects: no
 * identity document, bank details, home address or date of birth.
 *
 * Wording about legal entities, insurance and licences in the UI is marked
 * "needs solicitor sign-off" - these fields only record what the owner tells
 * us; nothing here checks or verifies it.
 *
 * Dependency-free apart from relative .ts imports, for `node --test`.
 */

import {
  FIELD_ERRORS,
  cleanEuVat,
  cleanInstagram,
  cleanIsoDate,
  cleanMersis,
  cleanRegistrationNumber,
  cleanRequiredText,
  cleanTrTaxNumber,
  cleanUkCompanyNumber,
  cleanUkVat,
  cleanWebsite,
  plainText,
  type FieldErrors,
} from "./businessFields.ts";
import { isEuMarketCountry, normalizeCountry } from "./markets.ts";
import { instagramHandleFromUrl } from "./socialLinks.ts";

export type SectionResult = { ok: true; extra: Record<string, unknown>; columns?: Record<string, unknown>; matching?: Record<string, unknown> } | { ok: false; errors: FieldErrors };

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const oneOf = <T extends string>(value: unknown, list: readonly T[]): T | null => (typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : null);

// ---------------------------------------------------------------------------
// Photo and description
// ---------------------------------------------------------------------------

export const DESCRIPTION_MIN = 40;
export const DESCRIPTION_MAX = 1000;

export function photoDescriptionComplete(input: { description?: unknown; logo?: unknown; headerImage?: unknown }): boolean {
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const photo = Boolean(typeof input.logo === "string" && input.logo) || Boolean(typeof input.headerImage === "string" && input.headerImage);
  return [...description].length >= DESCRIPTION_MIN && photo;
}

export function validateDescription(value: unknown): { ok: true; value: string } | { ok: false; error: (typeof FIELD_ERRORS)[keyof typeof FIELD_ERRORS] } {
  const text = typeof value === "string" ? value.replace(/[<>]/g, "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim() : "";
  if (!text) return { ok: false, error: FIELD_ERRORS.required };
  if ([...text].length < DESCRIPTION_MIN) return { ok: false, error: FIELD_ERRORS.tooShort };
  if ([...text].length > DESCRIPTION_MAX) return { ok: false, error: FIELD_ERRORS.tooLong };
  return { ok: true, value: text };
}

// ---------------------------------------------------------------------------
// Business details (legal entity, tax, right to trade)
// ---------------------------------------------------------------------------

/** Stored values. Labels per market in businessChecklist.ts (TR: şahıs işletmesi, ...). */
export const LEGAL_STRUCTURES = ["sole_trader", "limited_company", "llp", "partnership", "other"] as const;
export type LegalStructure = (typeof LEGAL_STRUCTURES)[number];

/** The choices offered in a market (an LLP is a UK form). */
export function legalStructuresFor(country: string): LegalStructure[] {
  return normalizeCountry(country) === "GB" ? [...LEGAL_STRUCTURES] : LEGAL_STRUCTURES.filter((value) => value !== "llp");
}

const isCompany = (structure: string) => structure === "limited_company" || structure === "llp";

export function legalDetailsComplete(extra: Record<string, unknown>, country: string): boolean {
  const code = normalizeCountry(country);
  const structure = String(extra.legalStructure || "");
  if (!oneOf(structure, LEGAL_STRUCTURES)) return false;
  if (!String(extra.legalName || "").trim()) return false;
  // The old wizard's "I am authorised to represent this business" counts.
  if (!extra.rightToTradeConfirmedAt && extra.authorizedRepresentative !== true) return false;
  if (code === "GB" && isCompany(structure) && !cleanUkCompanyNumber(extra.registrationNumber).ok) return false;
  if (code !== "GB" && code !== "TR" && isCompany(structure) && !String(extra.registrationNumber || "").trim()) return false;
  if (code === "TR") {
    if (!String(extra.taxNumber || "").trim() || !String(extra.taxOffice || "").trim()) return false;
    if (structure === "limited_company" && !String(extra.mersis || "").trim()) return false;
  }
  if (extra.vatRegistered === true && !String(extra.vatNumber || "").trim()) return false;
  return true;
}

/**
 * The details form. `previous` is businesses.extra: an unchanged tax number
 * can be left blank (the form only ever shows it masked), and the
 * right-to-trade timestamp is kept from the first confirmation.
 */
export function validateDetails(data: Record<string, unknown>, country: string, previous: Record<string, unknown>, now: number): SectionResult {
  const code = normalizeCountry(country);
  const errors: FieldErrors = {};
  const structure = oneOf(data.legalStructure, legalStructuresFor(code));
  if (!structure) errors.legalStructure = FIELD_ERRORS.required;
  const legalName = cleanRequiredText(data.legalName, 2, 120);
  if (!legalName.ok) errors.legalName = legalName.error;
  const extra: Record<string, unknown> = {};

  if (structure && isCompany(structure) && code === "GB") {
    const number = cleanUkCompanyNumber(data.registrationNumber);
    if (!number.ok) errors.registrationNumber = number.error;
    else extra.registrationNumber = number.value;
  } else if (structure && isCompany(structure) && code !== "TR") {
    const number = cleanRegistrationNumber(data.registrationNumber, true);
    if (!number.ok) errors.registrationNumber = number.error;
    else extra.registrationNumber = number.value;
  } else if (code !== "TR") {
    const number = cleanRegistrationNumber(data.registrationNumber, false);
    if (!number.ok) errors.registrationNumber = number.error;
    else extra.registrationNumber = number.value;
  }

  if (code === "TR") {
    const typed = typeof data.taxNumber === "string" ? data.taxNumber.trim() : "";
    if (!typed && String(previous.taxNumber || "")) {
      // Left blank on purpose: keep the one on record (shown masked only).
      extra.taxNumber = previous.taxNumber;
      extra.taxNumberIsTckn = previous.taxNumberIsTckn === true && structure === "sole_trader";
      if (previous.taxNumberIsTckn === true && structure !== "sole_trader") errors.taxNumber = FIELD_ERRORS.taxNumber;
    } else {
      const tax = cleanTrTaxNumber(typed, structure === "sole_trader");
      if (!tax.ok) errors.taxNumber = tax.error;
      else { extra.taxNumber = tax.value.value; extra.taxNumberIsTckn = tax.value.isTckn; }
    }
    const office = cleanRequiredText(data.taxOffice, 2, 80);
    if (!office.ok) errors.taxOffice = office.error;
    else extra.taxOffice = office.value;
    const mersis = cleanMersis(data.mersis, structure === "limited_company");
    if (!mersis.ok) errors.mersis = mersis.error;
    else extra.mersis = mersis.value;
    extra.registrationNumber = "";
    extra.vatRegistered = false;
    extra.vatNumber = "";
  } else {
    const vatRegistered = data.vatRegistered === true;
    extra.vatRegistered = vatRegistered;
    if (vatRegistered) {
      const vat = code === "GB" ? cleanUkVat(data.vatNumber) : cleanEuVat(data.vatNumber, code);
      if (!vat.ok) errors.vatNumber = vat.error;
      else extra.vatNumber = vat.value;
    } else extra.vatNumber = "";
    extra.taxNumber = "";
    extra.taxNumberIsTckn = false;
    extra.taxOffice = "";
    extra.mersis = "";
  }

  if (data.rightToTrade !== true) errors.rightToTrade = FIELD_ERRORS.required;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  extra.legalStructure = structure;
  extra.legalName = legalName.ok ? legalName.value : "";
  extra.rightToTradeConfirmedAt = typeof previous.rightToTradeConfirmedAt === "number" ? previous.rightToTradeConfirmedAt : now;
  extra.detailsSavedAt = now;
  return { ok: true, extra };
}

/** What the owner's browser may see of the details: never the full TCKN. */
export function detailsForOwner(extra: Record<string, unknown>, mask: (value: unknown) => string): Record<string, unknown> {
  return {
    legalStructure: extra.legalStructure ?? "",
    legalName: extra.legalName ?? "",
    registrationNumber: extra.registrationNumber ?? "",
    taxNumberMasked: extra.taxNumber ? mask(extra.taxNumber) : "",
    taxNumberIsTckn: extra.taxNumberIsTckn === true,
    taxOffice: extra.taxOffice ?? "",
    mersis: extra.mersis ?? "",
    vatRegistered: extra.vatRegistered === true,
    vatNumber: extra.vatNumber ?? "",
    rightToTrade: Boolean(extra.rightToTradeConfirmedAt) || extra.authorizedRepresentative === true,
  };
}

// ---------------------------------------------------------------------------
// Insurance and policies
// ---------------------------------------------------------------------------

export const CANCELLATION_PRESETS = ["24h", "48h", "free", "custom"] as const;
export type CancellationPreset = (typeof CANCELLATION_PRESETS)[number];

export function insurancePoliciesComplete(extra: Record<string, unknown>): boolean {
  if (extra.insuranceConfirmed !== true) return false;
  const policies = record(extra.policies);
  const preset = oneOf(policies.cancellationPreset, CANCELLATION_PRESETS);
  if (preset && preset !== "custom") return true;
  // A custom policy, or one written in the old wizard.
  return String(policies.cancellation || "").trim().length >= 20;
}

export function validateInsurance(data: Record<string, unknown>, previous: Record<string, unknown>, todayIso: string, now: number): SectionResult {
  const errors: FieldErrors = {};
  if (data.insuranceConfirmed !== true) errors.insuranceConfirmed = FIELD_ERRORS.required;
  let expiry = "";
  if (typeof data.insuranceExpiresOn === "string" && data.insuranceExpiresOn.trim()) {
    expiry = cleanIsoDate(data.insuranceExpiresOn.trim());
    if (!expiry || expiry <= todayIso) errors.insuranceExpiresOn = FIELD_ERRORS.date;
  }
  const preset = oneOf(data.cancellationPreset, CANCELLATION_PRESETS);
  if (!preset) errors.cancellationPreset = FIELD_ERRORS.required;
  let custom = "";
  if (preset === "custom") {
    const text = typeof data.cancellationText === "string" ? data.cancellationText.replace(/[<>]/g, "").trim().slice(0, 2001) : "";
    if (!text) errors.cancellationText = FIELD_ERRORS.required;
    else if (text.length < 20) errors.cancellationText = FIELD_ERRORS.tooShort;
    else if (text.length > 2000) errors.cancellationText = FIELD_ERRORS.tooLong;
    else custom = text;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const policies = record(previous.policies);
  return {
    ok: true,
    extra: {
      insuranceConfirmed: true,
      insuranceConfirmedAt: typeof previous.insuranceConfirmedAt === "number" && previous.insuranceConfirmed === true ? previous.insuranceConfirmedAt : now,
      insuranceExpiresOn: expiry || null,
      policies: { ...policies, cancellationPreset: preset, cancellation: preset === "custom" ? custom : "" },
      // A NEW preset is now the owner's latest choice of notice period
      // (bookingRules.cancellationNoticeDays - r54 E8). Saving the same
      // preset again (e.g. to renew the insurance date) is not a new choice:
      // a later number from the profile editor keeps winning.
      ...(preset !== policies.cancellationPreset ? { noticeDaysSource: "setup" } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Extras: Instagram, website, languages, access, how you take payment today
// ---------------------------------------------------------------------------

/** Stored in matching_profile.languages (English names are the data). */
export const LANGUAGE_OPTIONS = ["English", "Turkish", "Kurdish", "Arabic", "Russian", "Bulgarian", "French", "German"] as const;
/** Stored in matching_profile.accessibility; labels in businessAuth `accessibility.*`. */
export const ACCESS_OPTIONS = ["Step-free access", "Wheelchair space", "Accessible toilet", "Parking", "Children welcome", "Quiet appointments", "Hearing support"] as const;
export const PAYMENT_METHODS = ["cash", "card_machine", "bank_transfer", "other"] as const;

export function validateExtras(data: Record<string, unknown>, previous: Record<string, unknown>, now: number): SectionResult {
  const errors: FieldErrors = {};
  const instagram = cleanInstagram(data.instagram);
  if (!instagram.ok) errors.instagram = instagram.error;
  const website = cleanWebsite(data.website);
  if (!website.ok) errors.website = website.error;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const languages = [...new Set((Array.isArray(data.languages) ? data.languages : []).map((value) => plainText(value, 40)).filter(Boolean))].slice(0, 12);
  const access = (Array.isArray(data.accessibility) ? data.accessibility : []).filter((value): value is string => (ACCESS_OPTIONS as readonly string[]).includes(String(value)));
  const methods = (Array.isArray(data.paymentMethods) ? data.paymentMethods : []).filter((value): value is string => (PAYMENT_METHODS as readonly string[]).includes(String(value)));
  // Instagram goes in the socials list the public page already shows.
  const socials = (Array.isArray(previous.socials) ? previous.socials : []).map(record).filter((entry) => String(entry.platform || "").toLowerCase() !== "instagram");
  // `instagram.value` is already the canonical link (cleanInstagram runs the
  // profile editor's normaliser), so both places store the same value.
  if (instagram.ok && instagram.value) socials.unshift({ platform: "Instagram", url: instagram.value, isCustom: false, customName: "" });
  return {
    ok: true,
    extra: {
      instagramHandle: instagram.ok ? instagramHandleFromUrl(instagram.value) : "",
      socials,
      website: website.ok ? website.value : "",
      // Only when sent (older clients): the checklist no longer asks it.
      ...(Array.isArray(data.paymentMethods) ? { paymentMethodsToday: [...new Set(methods)] } : {}),
      extrasSavedAt: now,
    },
    matching: { languages, accessibility: [...new Set(access)] },
  };
}

/**
 * What the checklist's Instagram field shows: read from the socials list (the
 * one place Instagram is stored and the profile editor edits), as "@handle"
 * for a profile link, or the link itself for anything else.
 */
export function instagramForForm(socials: unknown): string {
  const entry = (Array.isArray(socials) ? socials : []).map(record).find((item) => String(item.platform || "").toLowerCase() === "instagram");
  const url = typeof entry?.url === "string" ? entry.url : "";
  const handle = instagramHandleFromUrl(url);
  return handle ? `@${handle}` : url;
}

// ---------------------------------------------------------------------------
// How did you hear about us
// ---------------------------------------------------------------------------

export const HEARD_ABOUT = ["search", "instagram", "tiktok", "facebook", "friend", "another_business", "event", "other"] as const;

export function validateHeard(data: Record<string, unknown>, ownReferralCode: string, now: number): SectionResult & { referralCode?: string } {
  const errors: FieldErrors = {};
  const heard = oneOf(data.heardAbout, HEARD_ABOUT);
  if (!heard) errors.heardAbout = FIELD_ERRORS.required;
  const code = typeof data.referralCode === "string" ? data.referralCode.trim().toUpperCase() : "";
  if (code && (!/^[A-Z0-9]{8}$/.test(code) || code === ownReferralCode.toUpperCase())) errors.referralCode = FIELD_ERRORS.registration;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, extra: { heardAbout: heard, heardAboutAt: now }, referralCode: code || undefined };
}

/** Today's date (UTC) as YYYY-MM-DD, for "expiry must be in the future". */
export function todayIso(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Europe's VAT/registration rules apply to every EU-market country. */
export function isEuropeanCountry(country: string): boolean {
  return isEuMarketCountry(country);
}
