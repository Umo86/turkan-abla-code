/**
 * The dashboard set-up checklist and the "Go live" rule - ONE place.
 *
 * After sign-up a business lands on its dashboard with its page NOT public
 * (owner decision 2026-11-29): it goes live only when every item marked
 * "Needed to go live" is done AND the owner presses "Go live". The same
 * function answers the dashboard card (GET /api/account/business-setup) and
 * re-checks everything on the server when "Go live" is pressed
 * (POST /api/account/go-live), so the button can never get ahead of the rule.
 *
 * Payments: connecting Stripe is "needed to take card payments", never to go
 * live, and is listed only when the business chose card payments (or both)
 * and its country can have a Stripe account (src/lib/paymentMethods.ts).
 * Nothing about the plan or a fee is ever needed to go live - Bronze is free
 * in every country.
 *
 * Businesses that were already published are not affected (nothing here
 * unpublishes anyone). This module carries no display copy - item ids are
 * keys into src/lib/i18n/messages/businessChecklist.ts.
 *
 * Dependency-free apart from relative .ts imports, for `node --test`.
 */

import { hasOpenDay } from "./businessFields.ts";
import { isOfferableService } from "./serviceValidation.ts";
import { pricingModelFor } from "./pricingModel.ts";
import { choiceIncludesCard } from "./paymentMethods.ts";
import { licenceDetailsComplete, regulatedCategoriesIn } from "./regulatedCategories.ts";
import { legalDetailsComplete, insurancePoliciesComplete, photoDescriptionComplete } from "./setupSections.ts";

export type ChecklistItemId =
  | "services"
  | "hours"
  | "where"
  | "photo"
  | "details"
  | "insurance"
  | "licence"
  | "payouts"
  | "team"
  | "extras"
  | "plan"
  | "marketing"
  | "heard"
  | "discounts"
  | "giftcards";

/** "live" = needed to go live; "payments" = needed to take online payments; null = optional. */
export type RequiredFor = "live" | "payments" | null;

export interface ChecklistItem {
  id: ChecklistItemId;
  requiredFor: RequiredFor;
  done: boolean;
  /** Optional items can be put aside with "Not now". */
  dismissible: boolean;
  dismissed: boolean;
}

export interface ChecklistInput {
  /** businesses.matching_profile */
  matching: Record<string, unknown>;
  /** businesses.extra */
  extra: Record<string, unknown>;
  /** businesses.settings */
  settings?: Record<string, unknown>;
  hours: unknown;
  logo?: unknown;
  headerImage?: unknown;
  /** Active services with their price in minor units; `free` = marked "This service is free". */
  services: readonly { category?: unknown; price_minor?: unknown; priceMinor?: unknown; active?: unknown; free?: unknown }[];
  staffCount: number;
  /** The business's Stripe account can take charges. */
  payoutsReady?: boolean;
  /** businesses.payment_methods ("cash" | "card" | "both"). */
  paymentMethods?: unknown;
  /** The plan has the online shop (gift cards are sold there). */
  storeIncluded?: boolean;
  /** Paid plan in force (Silver/Gold). */
  paidPlan?: boolean;
  discountCount?: number;
  giftCardCount?: number;
  /** A marketing choice is on record (ticked or not, from the checklist or before). */
  marketingAnswered?: boolean;
}

/** Every category the business offers: sign-up picks plus real services. */
export function offeredCategories(input: Pick<ChecklistInput, "extra" | "matching" | "services">): string[] {
  const signup = Array.isArray(input.extra.signupCategories) ? (input.extra.signupCategories as unknown[]) : [];
  const listed = Array.isArray(input.matching.services) ? (input.matching.services as unknown[]).map((service) => (service as Record<string, unknown>)?.category) : [];
  const real = input.services.map((service) => service.category);
  return [...new Set([...signup, ...listed, ...real, input.extra.primaryCategory].filter((value): value is string => typeof value === "string" && value !== ""))];
}

/**
 * At least one active service with a price above zero, or one the owner
 * explicitly marked "This service is free" (see isOfferableService).
 */
export function hasPricedService(services: ChecklistInput["services"]): boolean {
  return services.some((service) => isOfferableService(service));
}

/** Did this business sign up through the five-step flow (vs the old wizard)? */
export function isV2Business(extra: Record<string, unknown>): boolean {
  return Number(extra.onboardingVersion) >= 2;
}

function whereDone(matching: Record<string, unknown>, extra: Record<string, unknown>): boolean {
  if (extra.whereConfirmedAt) return true;
  if (isV2Business(extra)) return false;
  // Old wizard: a town plus a street address or a travel area counted.
  const modes = Array.isArray(matching.deliveryModes) ? (matching.deliveryModes as unknown[]).map(String) : [];
  const area = (matching.serviceArea ?? {}) as Record<string, unknown>;
  const hasPlace = Boolean(String(matching.city || "").trim());
  return hasPlace && (Boolean(String(extra.businessAddress || "").trim()) || (modes.includes("mobile") && Boolean(String(area.city || "").trim())));
}

function hoursDone(hours: unknown, extra: Record<string, unknown>): boolean {
  if (!hasOpenDay(hours)) return false;
  if (extra.hoursConfirmedAt) return true;
  // Five-step sign-up: done unless step 5 was skipped (then: confirm them).
  if (isV2Business(extra)) return !extra.hoursSkippedAt;
  return true;
}

const LIVE_ORDER: ChecklistItemId[] = ["services", "hours", "where", "photo", "details", "insurance", "licence"];

/** Every item for this business, in the order the card shows them. */
export function describeChecklist(input: ChecklistInput, dismissedIds: readonly string[] = []): ChecklistItem[] {
  const model = pricingModelFor({ matching_profile: input.matching });
  const dismissed = new Set(dismissedIds);
  const categories = offeredCategories(input);
  const items: ChecklistItem[] = [];
  const add = (id: ChecklistItemId, requiredFor: RequiredFor, done: boolean) => {
    const dismissible = requiredFor === null;
    items.push({ id, requiredFor, done, dismissible, dismissed: dismissible && !done && dismissed.has(id) });
  };

  add("services", "live", hasPricedService(input.services));
  add("hours", "live", hoursDone(input.hours, input.extra));
  add("where", "live", whereDone(input.matching, input.extra));
  add("photo", "live", photoDescriptionComplete({ description: input.extra.description, logo: input.logo, headerImage: input.headerImage }));
  add("details", "live", legalDetailsComplete(input.extra, model.country));
  add("insurance", "live", insurancePoliciesComplete(input.extra));
  if (regulatedCategoriesIn(categories).length > 0) add("licence", "live", licenceDetailsComplete(input.extra.licence, categories));
  if (model.onlinePayments && choiceIncludesCard(input.paymentMethods)) add("payouts", "payments", input.payoutsReady === true);

  // Optional. "Add your team" only when step 2 said 2 or more (the owner
  // stays bookable either way - a team is in addition, never instead).
  const teamSize = String(input.extra.teamSize || "");
  if (teamSize === "small" || teamSize === "large") add("team", null, input.staffCount > 0);
  add("extras", null, Boolean(input.extra.extrasSavedAt));
  add("plan", null, input.paidPlan === true || Boolean(input.extra.planReviewedAt));
  add("marketing", null, input.marketingAnswered === true);
  add("heard", null, Boolean(input.extra.heardAbout));
  add("discounts", null, (input.discountCount ?? 0) > 0);
  // Gift cards are sold through the online shop, which Bronze does not have
  // and which needs card payments (not in Türkiye) - no nag for something
  // they cannot use.
  if (model.onlinePayments && input.storeIncluded === true) add("giftcards", null, (input.giftCardCount ?? 0) > 0);
  return items;
}

export interface GoLiveReadiness {
  ready: boolean;
  /** "Needed to go live" items still to do, in checklist order. */
  missing: ChecklistItemId[];
}

export function goLiveReadiness(items: readonly ChecklistItem[]): GoLiveReadiness {
  const missing = items.filter((item) => item.requiredFor === "live" && !item.done).map((item) => item.id);
  missing.sort((a, b) => LIVE_ORDER.indexOf(a) - LIVE_ORDER.indexOf(b));
  return { ready: missing.length === 0, missing };
}

export type GoLiveDecision =
  | { kind: "publish" }
  | { kind: "already_live" }
  | { kind: "not_ready"; missing: ChecklistItemId[] }
  | { kind: "blocked" };

/**
 * What POST /api/account/go-live does. A suspended or rejected business is
 * never published by its owner; an already-published one is left alone.
 */
export function decideGoLive(row: { listing_status?: unknown; trust_state?: unknown }, items: readonly ChecklistItem[]): GoLiveDecision {
  if (row.listing_status === "suspended" || ["rejected", "suspended"].includes(String(row.trust_state || ""))) return { kind: "blocked" };
  if (row.listing_status === "published") return { kind: "already_live" };
  const readiness = goLiveReadiness(items);
  return readiness.ready ? { kind: "publish" } : { kind: "not_ready", missing: readiness.missing };
}
