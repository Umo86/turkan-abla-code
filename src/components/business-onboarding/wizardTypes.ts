import type { OpeningDay } from "@/lib/businessFields";
import type { Audience, BusinessKind, TeamSize } from "@/lib/businessOnboarding";
import type { BusinessOnboardingKey } from "@/lib/i18n/messages/businessOnboarding";

/** The translator the step components receive (businessOnboarding dictionary). */
export type WizardT = (key: BusinessOnboardingKey, vars?: Record<string, string | number>) => string;

export interface WhereDraft {
  city: string;
  localArea: string;
  postcode: string;
  addressLine: string;
  showOnlyArea: boolean;
  travelsToo: boolean;
  baseTown: string;
  travelRadiusKm: number | null;
  travelPostcodes: string[];
}

export interface BusinessDraft {
  businessName: string;
  businessKind: BusinessKind | "";
  businessKindOther: string;
  teamSize: TeamSize | "";
  categories: string[];
  otherCategory: string;
  audience: Audience | "";
  /** Languages spoken (English names are the data; matching_profile.languages). */
  languages: string[];
  where: WhereDraft;
  hours: OpeningDay[];
}

/** Field name -> translated message. */
export type FieldMessages = Record<string, string>;

export const EMPTY_WHERE: WhereDraft = {
  city: "",
  localArea: "",
  postcode: "",
  addressLine: "",
  showOnlyArea: false,
  travelsToo: false,
  baseTown: "",
  travelRadiusKm: null,
  travelPostcodes: [],
};
