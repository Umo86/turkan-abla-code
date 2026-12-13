/**
 * "What's left before this business is actually usable?"
 *
 * The sibling of profileCompletion.ts, which only knows about personal details.
 * This one drives the Get Started checklist a fresh business sees on the
 * dashboard. Five steps, in the order a non-technical owner should do them:
 *
 *   1. profile   - description + a logo/cover, so the public card isn't blank
 *   2. staff     - OPTIONAL: team members are included in the plan (5 on Free
 *                  and Small, unlimited on Big) and a solo owner has nobody to
 *                  invite, so "I work alone" skips it honestly
 *   3. services  - REQUIRED: /api/bookings rejects every booking until at least
 *                  one service exists
 *   4. discounts - OPTIONAL + dismissible: nice for launch promos, not vital
 *   5. giftcards - OPTIONAL + dismissible: extra revenue, not vital
 *
 * Staff before services because a service can be assigned to staff at the
 * moment it is created - the other way round means editing every service again.
 *
 * This module carries NO display copy. The step ids below are data - they are
 * persisted in businesses.settings.dismissedSetupSteps and compared byte for
 * byte - while the label, detail and button copy live in
 * src/lib/i18n/messages/dashboard.ts, keyed by those same ids
 * (SETUP_STEP_LABEL_KEYS / SETUP_STEP_DETAIL_KEYS / SETUP_STEP_CTA_KEYS).
 */

import { hasOpenDay } from "./businessFields.ts";
import { isOfferableService } from "./serviceValidation.ts";

export type BusinessSetupStepId = "profile" | "hours" | "staff" | "services" | "discounts" | "giftcards";

export type BusinessSetupStep = {
  id: BusinessSetupStepId;
  /** False for steps the business can legitimately skip. */
  required: boolean;
  /** True for steps that show a "Not now" dismiss link. */
  dismissible: boolean;
};

export type BusinessSetupStatus = BusinessSetupStep & {
  /** The step's goal is met (or deliberately skipped, for staff/solo). */
  done: boolean;
  /** Hidden via "Not now" - counts as handled, shown struck-through. */
  dismissed: boolean;
};

export type BusinessSetupInput = {
  staffCount: number;
  serviceCount: number;
  /** Set once the owner says "I work alone", so the staff step stops nagging. */
  soloOperator?: boolean;
  /** Business profile has a description and a logo or cover image. */
  profileComplete?: boolean;
  discountCount?: number;
  /** Gift-card products for sale OR already-issued cards. */
  giftCardCount?: number;
  /** Step ids the owner dismissed with "Not now" (businesses.settings). */
  dismissedSteps?: string[];
  /**
   * False for a market with no online payments (Turkey: customers pay at the
   * salon). Gift cards are sold online, so that step is not offered there.
   */
  onlinePayments?: boolean;
  /**
   * False when the plan has no online shop (Bronze): gift cards are sold
   * through the shop, so the step would only lead to a locked page. Unset =
   * not known, which keeps the step (the historical behaviour).
   */
  storeIncluded?: boolean;
  /** At least one day open in the opening hours (bookings are checked against them). */
  hoursOpen?: boolean;
};

const STEPS: BusinessSetupStep[] = [
  { id: "profile", required: false, dismissible: false },
  // Required: /api/bookings refuses every slot outside the opening hours, so a
  // week of "Closed" means no customer can ever book.
  { id: "hours", required: true, dismissible: false },
  { id: "staff", required: false, dismissible: false },
  { id: "services", required: true, dismissible: false },
  { id: "discounts", required: false, dismissible: true },
  { id: "giftcards", required: false, dismissible: true },
];

/** Every step with its done/dismissed state - what the checklist renders. */
export function describeBusinessSetup(input: BusinessSetupInput): BusinessSetupStatus[] {
  const dismissed = new Set(Array.isArray(input.dismissedSteps) ? input.dismissedSteps : []);
  const doneById: Record<BusinessSetupStepId, boolean> = {
    profile: input.profileComplete === true,
    hours: input.hoursOpen === true,
    // "I work alone" counts as done: the goal (bookable people exist) is met by
    // the owner themselves.
    staff: input.staffCount > 0 || input.soloOperator === true,
    services: input.serviceCount > 0,
    discounts: (input.discountCount ?? 0) > 0,
    giftcards: (input.giftCardCount ?? 0) > 0,
  };
  return STEPS.filter((step) => step.id !== "giftcards" || (input.onlinePayments !== false && input.storeIncluded !== false)).map((step) => ({
    ...step,
    done: doneById[step.id],
    dismissed: step.dismissible && !doneById[step.id] && dismissed.has(step.id),
  }));
}

/** Steps still needing attention - empty means the checklist disappears. */
export function getMissingBusinessSetup(input: BusinessSetupInput): BusinessSetupStep[] {
  return describeBusinessSetup(input)
    .filter((step) => !step.done && !step.dismissed)
    .map(({ done: _done, dismissed: _dismissed, ...step }) => step);
}

/**
 * Can a customer actually book this business? At least one active service
 * with a price above zero, and at least one open day in the opening hours
 * (/api/bookings refuses a slot outside them).
 */
export function isBookable(input: { hours: unknown; services: readonly { price_minor?: unknown; priceMinor?: unknown; active?: unknown; free?: unknown; extra?: unknown }[] }): boolean {
  const priced = input.services.some((service) => isOfferableService(service));
  return priced && hasOpenDay(input.hours);
}

/**
 * The sign-up categories to keep: `extra.signupCategories` (written by
 * onboarding), or - for businesses onboarded before that key existed - the
 * primary and secondary categories on record.
 */
export function keptSignupCategories(extra: Record<string, unknown>): string[] {
  const listed = Array.isArray(extra.signupCategories) ? (extra.signupCategories as unknown[]) : [];
  const fallback = [extra.primaryCategory, ...(Array.isArray(extra.secondaryCategories) ? (extra.secondaryCategories as unknown[]) : [])];
  const source = listed.length > 0 ? listed : fallback;
  return [...new Set(source.filter((value): value is string => typeof value === "string" && value.trim() !== "").map((value) => value.trim()))].slice(0, 20);
}
