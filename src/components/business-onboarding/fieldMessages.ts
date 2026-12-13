import type { FieldErrors } from "@/lib/businessFields";
import { postcodeExample } from "@/lib/postcode";
import { fieldErrorKey, type BusinessOnboardingKey } from "@/lib/i18n/messages/businessOnboarding";
import type { FieldMessages, WizardT } from "./wizardTypes";

/** "Enter your X" lines for a field that is simply missing. */
const MISSING: Record<string, BusinessOnboardingKey> = {
  firstName: "fe.firstName",
  lastName: "fe.lastName",
  email: "fe.email",
  mobile: "fe.mobile",
  country: "fe.country",
  euCountry: "fe.euCountry",
  businessName: "fe.businessName",
  businessKind: "fe.businessKind",
  businessKindOther: "fe.businessKindOther",
  teamSize: "fe.teamSize",
  paymentMethods: "fe.paymentMethods",
  categories: "fe.categories",
  otherCategory: "fe.otherCategory",
  audience: "fe.audience",
  city: "fe.city",
  localArea: "fe.localArea",
  addressLine: "fe.addressLine",
  baseTown: "fe.baseTown",
  postcode: "fe.postcodeRequired",
  travelRadiusKm: "fe.travelRadiusKm",
  description: "fe.description",
  photo: "fe.photo",
  legalStructure: "fe.legalStructure",
  legalName: "fe.legalName",
  registrationNumber: "fe.registrationNumber",
  taxNumber: "fe.taxNumber",
  taxOffice: "fe.taxOffice",
  mersis: "fe.mersis",
  vatNumber: "fe.vatNumber",
  cancellationPreset: "fe.cancellationPreset",
  cancellationText: "fe.cancellationText",
  heardAbout: "fe.heardAbout",
  authorityName: "fe.authorityName",
  licenceNumber: "fe.licenceNumber",
  prescriberName: "fe.prescriberName",
  prescriberRegistration: "fe.prescriberRegistration",
};

/** "Too short" where the minimum is not the usual 2 characters. */
const TOO_SHORT: Record<string, BusinessOnboardingKey> = {
  description: "fe.descriptionShort",
  cancellationText: "fe.cancellationTextShort",
};

const PHONE_EXAMPLES: Record<string, string> = { "+44": "07911 123456", "+90": "0532 123 45 67" };

/**
 * Error codes (from the shared rules or the server) -> the words shown next
 * to each field. A missing answer gets a "please enter X" line; a malformed
 * one gets the code's message with an example in the right format.
 */
export function fieldMessages(errors: FieldErrors | Record<string, string>, t: WizardT, context: { country: string; callingCode?: string }): FieldMessages {
  const out: FieldMessages = {};
  for (const [field, code] of Object.entries(errors)) {
    if (field.startsWith("hours.")) {
      out[field] = t("fieldError.invalid_hours");
      continue;
    }
    if (code === "too_short" && TOO_SHORT[field]) {
      out[field] = t(TOO_SHORT[field]);
      continue;
    }
    if ((code === "required" || code === "too_short") && MISSING[field]) {
      out[field] = field === "city" && context.country === "TR" ? t("fe.trIl") : t(MISSING[field]);
      continue;
    }
    const key = fieldErrorKey(code);
    if (!key) {
      out[field] = t("fieldError.required");
      continue;
    }
    const example = code === "invalid_postcode" ? postcodeExample(context.country) : code === "invalid_phone" ? PHONE_EXAMPLES[context.callingCode ?? ""] ?? "" : "";
    out[field] = t(key, { example }).replace(/\s*(Example|Örnek):\s*$/u, "");
  }
  return out;
}
