import type { SupportedCurrency } from "./markets.ts";
export type AccountType = "customer" | "business" | "staff";

export type TrustState =
  | "contact_pending"
  | "contact_verified"
  | "evidence_pending"
  | "verified"
  | "rejected"
  | "suspended";

export type DeliveryMode = "physical" | "mobile" | "online";

export type OnboardingState = {
  schemaVersion: 1;
  accountType: AccountType;
  currentStep: number;
  completedSteps: number[];
  completed: boolean;
  updatedAt: number;
};

export type CustomerRecommendationPreferences = {
  schemaVersion: 1;
  services: string[];
  country: string;
  city: string;
  /** Borough or district. Optional in the UI, so "" when not given. */
  area: string;
  /** The primary postcode, i.e. postcodes[0]. Kept for the ranker, which scores a single value. */
  postcode: string;
  /** Every postcode the customer said they'd travel to. */
  postcodes: string[];
  latitude: number | null;
  longitude: number | null;
  radiusKm: number;
  deliveryModes: DeliveryMode[];
  timing: "asap" | "this_week" | "this_month" | "flexible";
  preferredTimes: string[];
  budgetByCategory: Record<string, { min?: number; max?: number; currency: string }>;
  languages: string[];
  accessibility: string[];
  practitionerPreference: "no_preference" | "woman" | "man" | "non_binary";
  sensitivePreferencesConsent: boolean;
};

export type MatchingService = {
  category: string;
  name: string;
  durationMinutes: number;
  price: number;
  currency: string;
  deliveryModes: DeliveryMode[];
  leadTimeHours: number;
  /**
   * True while this entry is only a category the business picked during
   * onboarding, not a real priced service. Pricing moved to the dashboard
   * catalogue, but the ranker hard-filters on `services[].category`, so an empty
   * array would make the business invisible the moment it published.
   *
   * Consumers must not treat a placeholder's £0 price as a real price - see
   * `rankBusinesses`, which skips them for the budget signal. /api/services
   * replaces the whole array with the real catalogue on the first save.
   */
  placeholder?: boolean;
};

/** Where a mobile business will travel to. Postcodes are capped at 10. */
export type BusinessServiceArea = {
  city: string;
  area: string;
  postcodes: string[];
};

export type BusinessMatchingProfile = {
  schemaVersion: 1;
  services: MatchingService[];
  /** ISO code: GB, TR or an EU/EEA country - see src/lib/markets.ts. */
  country: string;
  city: string;
  localArea: string;
  postcode: string;
  latitude: number | null;
  longitude: number | null;
  serviceRadiusKm: number;
  /** Only meaningful when `deliveryModes` includes "mobile". */
  serviceArea?: BusinessServiceArea;
  deliveryModes: DeliveryMode[];
  currency: SupportedCurrency;
  timezone: string;
  languages: string[];
  accessibility: string[];
  availability: {
    sameDay: boolean;
    evenings: boolean;
    weekends: boolean;
    maxAdvanceDays: number;
  };
};

export type PublicBusinessDTO = {
  id: string;
  /** Readable URL segment; empty for rows that have none yet. */
  slug?: string;
  businessName: string;
  primaryCategory: string;
  customCategories?: string[];
  secondaryCategories: string[];
  city: string;
  area: string;
  postcode: string;
  country: string;
  description: string;
  headerImage: string;
  logo: string;
  rating: number;
  ratingCount: number;
  /**
   * The Google-listing badge, shown only while the business has no platform
   * reviews. Server-derived by googleRatingBadge() - never raw jsonb.
   */
  googleRating: { rating: number; ratingCount: number; mapsUri: string } | null;
  trustState: TrustState;
  verified: boolean;
  currency: SupportedCurrency;
  startingPriceMinor: number | null;
  startingServiceName: string;
  serviceCount: number;
  deliveryModes: DeliveryMode[];
  nextAvailabilityLabel: string;
  matchingProfile: BusinessMatchingProfile | null;
};

export const ONBOARDING_SCHEMA_VERSION = 1 as const;

export function defaultOnboardingState(accountType: AccountType): OnboardingState {
  return {
    schemaVersion: ONBOARDING_SCHEMA_VERSION,
    accountType,
    currentStep: 1,
    completedSteps: [],
    completed: false,
    updatedAt: Date.now(),
  };
}

/**
 * "Finish setting up your account" (/customer?finish=1), then back to
 * `returnTo` when it is a safe internal path (r54 E7: an email confirmed on
 * another device restarts the account; the booking slot is kept in the
 * return address).
 */
export function finishSetupUrl(returnTo?: string | null): string {
  const safe = safeInternalRedirect(returnTo ?? null, "");
  return safe ? `/customer?finish=1&redirect=${encodeURIComponent(safe)}` : "/customer?finish=1";
}

export function safeInternalRedirect(value: string | null, fallback: string): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  try {
    const parsed = new URL(value, "https://turkanabla.local");
    if (parsed.origin !== "https://turkanabla.local") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
