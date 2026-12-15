/**
 * Business sign-up, version 2: six named steps, one topic each.
 *
 *   1 account   who you are     (country, name, email, mobile, 18+, terms;
 *                                then the emailed code)  - /api/account/bootstrap
 *   2 business  your business   (name, kind, team size)
 *   3 offer     what you offer  (categories, who you serve)
 *   4 where     where you work  (address / travel area)       - skippable
 *   5 hours     when you're open (opening hours, pre-filled)  - skippable
 *   6 payments  how customers pay (cash / card / both - src/lib/paymentMethods.ts;
 *                                Turkey: cash only, explained)
 *
 * After step 6 the dashboard opens with the set-up checklist; the listing
 * stays a draft until the owner presses "Go live" (src/lib/goLive.ts).
 *
 * This module is the CONTRACT both sides share: step names and order, what
 * each step accepts, the field rules (as error codes), the resume rules
 * (including accounts left half-way through the old six-step wizard), and a
 * pure planner that turns one step's answers into the database patch. The
 * route (/api/account/onboarding -> src/lib/businessOnboardingServer.ts) only
 * reads the rows, calls the planner and writes what it returns - so every rule
 * here is unit-tested without a database.
 *
 * Dependency-free apart from relative .ts imports, for `node --test`.
 */

import { categoryName } from "./searchCategories.ts";
import { OTHER_CATEGORY } from "./accountIdentity.ts";
import { currencyForCountry, normalizeCountry, postcodeRequiredIn, timezoneForCountry } from "./markets.ts";
import { checkPaymentMethodsChoice } from "./paymentMethods.ts";
import { serviceCategories } from "./constants.ts";
import { normalisePostcodesInText } from "./postcode.ts";
import { cleanCoordinates } from "./geocode.ts";
import {
  FIELD_ERRORS,
  cleanOpeningHours,
  cleanPostcode,
  cleanPostcodeDistrict,
  cleanRequiredText,
  defaultOpeningHours,
  plainText,
  type FieldErrors,
  type OpeningDay,
} from "./businessFields.ts";

export const BUSINESS_ONBOARDING_SCHEMA_VERSION = 2 as const;

export const BUSINESS_STEPS = ["account", "business", "offer", "where", "hours", "payments"] as const;
export type BusinessStepName = (typeof BUSINESS_STEPS)[number];
export const SKIPPABLE_STEPS: readonly BusinessStepName[] = ["where", "hours"];
/** The step that finishes sign-up. */
export const LAST_BUSINESS_STEP: BusinessStepName = BUSINESS_STEPS[BUSINESS_STEPS.length - 1];

export function isBusinessStep(value: unknown): value is BusinessStepName {
  return typeof value === "string" && (BUSINESS_STEPS as readonly string[]).includes(value);
}

/** 1-based position, for "Step 2 of 5". */
export function stepNumber(step: BusinessStepName): number {
  return BUSINESS_STEPS.indexOf(step) + 1;
}

/** `?step=3` (or `?step=offer`) -> "offer". Anything else -> null. */
export function stepFromParam(value: string | null | undefined): BusinessStepName | null {
  if (!value) return null;
  if (isBusinessStep(value)) return value;
  const index = Number(value);
  return Number.isInteger(index) && index >= 1 && index <= BUSINESS_STEPS.length ? BUSINESS_STEPS[index - 1] : null;
}

// ---------------------------------------------------------------------------
// Answers (stored values - the English ids are data, labels are translated)
// ---------------------------------------------------------------------------

export const BUSINESS_KINDS = ["salon", "chair_renter", "mobile", "home", "other"] as const;
export type BusinessKind = (typeof BUSINESS_KINDS)[number];

export const TEAM_SIZES = ["solo", "small", "large"] as const; // just me / 2-5 / 6 or more
export type TeamSize = (typeof TEAM_SIZES)[number];

export const AUDIENCES = ["women_only", "everyone", "men_only"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** How far a mobile business travels: miles in the UK, km elsewhere. Stored in km. */
export const TRAVEL_RADII_MILES = [5, 10, 15, 25] as const;
export const TRAVEL_RADII_KM = [5, 10, 25, 40] as const;
export const MILE_IN_KM = 1.609344;

export function usesMiles(country: string): boolean {
  return normalizeCountry(country) === "GB";
}

/** The radius options shown for a country, with their stored km value. */
export function travelRadiusOptions(country: string): { label: number; km: number }[] {
  return usesMiles(country)
    ? TRAVEL_RADII_MILES.map((miles) => ({ label: miles, km: Math.round(miles * MILE_IN_KM) }))
    : TRAVEL_RADII_KM.map((km) => ({ label: km, km }));
}

/** The category chips on step 3, grouped. Values are the stored categories (constants.ts). */
export const CATEGORY_GROUPS: { id: string; categories: string[] }[] = [
  { id: "hair", categories: ["Hair Styling", "Hair Color", "Hair Extensions", "Barbering"] },
  { id: "nails", categories: ["Nails", "Manicure", "Pedicure"] },
  { id: "face", categories: ["Facials & Skin", "Makeup", "Lashes & Brows"] },
  { id: "removal", categories: ["Waxing", "Threading", "Laser Hair Removal"] },
  { id: "aesthetics", categories: ["Aesthetics", "Botox & Fillers", "Teeth Whitening"] },
  { id: "body", categories: ["Spa & Massage", "Tanning"] },
  { id: "ink", categories: ["Tattoo", "Piercing"] },
  { id: "other", categories: [OTHER_CATEGORY] },
];

/** Does the kind of business have fixed premises customers come to? */
export function hasPremises(kind: unknown): boolean {
  return kind !== "mobile";
}

// ---------------------------------------------------------------------------
// The onboarding state on profiles.extra.onboarding
// ---------------------------------------------------------------------------

export interface BusinessOnboardingStateV2 {
  schemaVersion: 2;
  accountType: "business";
  /** The step to open next. */
  stepName: BusinessStepName;
  /** Kept numeric for older readers (1-6). */
  currentStep: number;
  /** Steps saved OR skipped. */
  completedStepNames: BusinessStepName[];
  skippedStepNames: BusinessStepName[];
  completed: boolean;
  updatedAt: number;
}

/**
 * Where an account at the OLD six-step wizard (schemaVersion 1) carries on:
 *   v1 1-3 (sign-up, code, identity) -> business
 *   v1 4   (categories, location)    -> offer
 *   v1 5-6 (policies, payouts)       -> hours
 * Its answers are already on the business row, so the new steps open filled
 * in; legal details, insurance and policies move to the dashboard checklist.
 */
export function mapLegacyStep(currentStep: unknown): BusinessStepName {
  const step = Number(currentStep);
  if (!Number.isFinite(step) || step <= 3) return "business";
  if (step === 4) return "offer";
  return "hours";
}

/**
 * Has the owner actually CHOSEN the business country? New sign-ups choose it
 * on step 1 (stored by /api/account/bootstrap). Accounts left half-way
 * through the OLD wizard chose it on its step 4 - before that, their row
 * only carried the "GB" default. Those are asked once on step 1 (and the
 * country then locks, src/lib/countryLock.ts).
 */
export function countryConfirmed(input: { profileExtra: Record<string, unknown>; onboardingCompleted?: boolean }): boolean {
  if (input.onboardingCompleted === true) return true;
  const extra = input.profileExtra;
  if (extra.countryConfirmedAt || (typeof extra.country === "string" && extra.country)) return true;
  const onboarding = extra.onboarding && typeof extra.onboarding === "object" ? (extra.onboarding as Record<string, unknown>) : {};
  if (Number(onboarding.schemaVersion) === 2) return true;
  const completedSteps = Array.isArray(onboarding.completedSteps) ? (onboarding.completedSteps as unknown[]).map(Number) : [];
  return Number(onboarding.currentStep) >= 5 || completedSteps.includes(4);
}

/**
 * The step to resume at. Signed-in accounts never land on step 1's form (the
 * account exists); they land on the first step not yet saved or skipped.
 * `needsAge`: an account made before the 18+ check existed is sent to step 1,
 * where the date of birth is asked (nothing else can be saved without it).
 */
export function resumeStep(input: {
  onboarding: unknown;
  onboardingCompleted?: boolean;
  hasBusinessRow?: boolean;
  needsAge?: boolean;
  /** An old-wizard account that never chose its country (see countryConfirmed). */
  needsCountry?: boolean;
}): BusinessStepName | "done" {
  if (input.onboardingCompleted === true) return "done";
  if (input.needsAge || input.needsCountry) return "account";
  const state = input.onboarding && typeof input.onboarding === "object" ? (input.onboarding as Record<string, unknown>) : {};
  if (Number(state.schemaVersion) === 2) {
    const done = new Set(Array.isArray(state.completedStepNames) ? (state.completedStepNames as unknown[]).map(String) : []);
    done.add("account");
    const next = BUSINESS_STEPS.find((step) => !done.has(step));
    if (!next) return LAST_BUSINESS_STEP;
    if (next !== "business" && !input.hasBusinessRow) return "business";
    return next;
  }
  if (!input.hasBusinessRow) return "business";
  return mapLegacyStep(state.currentStep);
}

/** The state after saving (or skipping) `step`. */
export function nextOnboardingState(previous: unknown, step: BusinessStepName, skipped: boolean, now: number, deferDetails = false): BusinessOnboardingStateV2 {
  const prev = previous && typeof previous === "object" ? (previous as Record<string, unknown>) : {};
  const wasV2 = Number(prev.schemaVersion) === 2;
  const completed = new Set<BusinessStepName>(wasV2 && Array.isArray(prev.completedStepNames) ? (prev.completedStepNames as unknown[]).filter(isBusinessStep) : []);
  const skippedSet = new Set<BusinessStepName>(wasV2 && Array.isArray(prev.skippedStepNames) ? (prev.skippedStepNames as unknown[]).filter(isBusinessStep) : []);
  if (!wasV2) {
    // Carry the old wizard's progress over: the account exists, and the
    // steps before the mapped one were answered there.
    const mapped = mapLegacyStep(prev.currentStep);
    for (const name of BUSINESS_STEPS.slice(0, BUSINESS_STEPS.indexOf(mapped))) completed.add(name);
  }
  completed.add("account");
  completed.add(step);
  if (skipped) skippedSet.add(step);
  else skippedSet.delete(step);
  // Defer only unanswered optional steps. Revisiting the offer should never
  // turn a saved address or weekly schedule into a skipped answer.
  const defer = step === "offer" && deferDetails;
  if (defer) {
    for (const optional of SKIPPABLE_STEPS) {
      if (!completed.has(optional)) skippedSet.add(optional);
      completed.add(optional);
    }
  }
  const nextIndex = defer ? BUSINESS_STEPS.indexOf("payments") : Math.min(BUSINESS_STEPS.length - 1, BUSINESS_STEPS.indexOf(step) + 1);
  // Sign-up is finished only when the LAST step is saved AND every step that
  // cannot be skipped has been answered. Posting the last step straight after
  // "business" (skipping "what you offer" by calling the API) used to finish
  // sign-up with no categories and no "who you serve".
  const missingRequired = BUSINESS_STEPS.find((name) => !SKIPPABLE_STEPS.includes(name) && !completed.has(name));
  const finished = step === LAST_BUSINESS_STEP && !missingRequired;
  const stepName = finished ? LAST_BUSINESS_STEP : step === LAST_BUSINESS_STEP && missingRequired ? missingRequired : BUSINESS_STEPS[nextIndex];
  return {
    schemaVersion: BUSINESS_ONBOARDING_SCHEMA_VERSION,
    accountType: "business",
    stepName,
    currentStep: stepNumber(stepName),
    completedStepNames: BUSINESS_STEPS.filter((name) => completed.has(name)),
    skippedStepNames: BUSINESS_STEPS.filter((name) => skippedSet.has(name)),
    completed: finished,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// The planner
// ---------------------------------------------------------------------------

/** What the planner needs to know about the rows already there. */
export interface PlannerContext {
  /** The business row, or null before step 2 first saves. */
  business: {
    business_name?: unknown;
    business_phone?: unknown;
    matching_profile?: unknown;
    extra?: unknown;
    settings?: unknown;
    hours?: unknown;
    listing_status?: unknown;
  } | null;
  /** The account (profile) side. */
  profile: {
    country?: unknown;
    displayName?: unknown;
    email?: unknown;
    phoneNumber?: unknown;
  };
  now: number;
}

/**
 * The write the route performs. `insert` is a whole new row (step 2's first
 * save); otherwise `columns` / `extra` / `matching` / `settings` are MERGED
 * into the existing row. Nothing here ever sets `listing_status`,
 * `trust_state` or the country of an existing row.
 */
export interface StepPlan {
  insert: Record<string, unknown> | null;
  columns: Record<string, unknown>;
  extra: Record<string, unknown>;
  matching: Record<string, unknown>;
  settings: Record<string, unknown>;
}

export type PlanResult = { ok: true; plan: StepPlan } | { ok: false; errors: FieldErrors; code?: "business_first" };

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const oneOf = <T extends string>(value: unknown, list: readonly T[]): T | null =>
  typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : null;

function emptyPlan(): StepPlan {
  return { insert: null, columns: {}, extra: {}, matching: {}, settings: {} };
}

/**
 * The new business row (written once, at step 2). Draft, unreviewed, with
 * Mon-Sat 09:00-18:00 opening hours and the country the account signed up
 * with - which is LOCKED from here on (src/lib/countryLock.ts).
 */
export function newBusinessRow(ownerId: string, ctx: PlannerContext): Record<string, unknown> {
  const country = normalizeCountry(ctx.profile.country);
  return {
    id: ownerId,
    owner_id: ownerId,
    listing_status: "draft",
    trust_state: "contact_pending",
    business_phone: typeof ctx.profile.phoneNumber === "string" ? ctx.profile.phoneNumber : "",
    hours: defaultOpeningHours(),
    matching_profile: {
      schemaVersion: 1,
      services: [],
      country,
      city: "",
      localArea: "",
      postcode: "",
      latitude: null,
      longitude: null,
      serviceRadiusKm: 15,
      deliveryModes: ["physical"],
      currency: currencyForCountry(country),
      timezone: timezoneForCountry(country),
      languages: [country === "TR" ? "Turkish" : "English"],
      accessibility: [],
      availability: { sameDay: false, evenings: false, weekends: true, maxAdvanceDays: 90 },
    },
    settings: {},
    extra: {
      businessEmail: typeof ctx.profile.email === "string" ? ctx.profile.email : "",
      publishEmail: false,
      publishPhone: false,
      publishAddress: false,
      onboardingVersion: BUSINESS_ONBOARDING_SCHEMA_VERSION,
    },
  };
}

/** Category placeholders merged with the real (priced) services already on the row. */
export function mergeCategoryPlaceholders(existingServices: unknown, categories: string[], country: string, deliveryModes: string[]): Record<string, unknown>[] {
  const services = Array.isArray(existingServices) ? existingServices.map(record) : [];
  const real = services.filter((service) => service.placeholder !== true);
  const realCategories = new Set(real.map((service) => String(service.category || "")));
  const placeholders = categories
    .filter((category) => !realCategories.has(category))
    .map((category) => ({
      category,
      name: category,
      durationMinutes: 60,
      price: 0,
      currency: currencyForCountry(country),
      deliveryModes: deliveryModes.length > 0 ? deliveryModes : ["physical"],
      leadTimeHours: 24,
      placeholder: true,
    }));
  return [...real, ...placeholders].slice(0, 60);
}

/**
 * One step's answers -> the patch to write, or the field errors to show.
 * `data` is the raw request body for that step.
 */
export function planBusinessStep(step: BusinessStepName, data: Record<string, unknown>, skip: boolean, ownerId: string, ctx: PlannerContext): PlanResult {
  const plan = emptyPlan();
  const errors: FieldErrors = {};
  const existingExtra = record(ctx.business?.extra);
  const existingMatching = record(ctx.business?.matching_profile);
  // The business's own country - never anything in the request.
  const country = ctx.business ? normalizeCountry(existingMatching.country ?? ctx.profile.country) : normalizeCountry(ctx.profile.country);

  if (step === "account") return { ok: true, plan };

  if (step !== "business" && !ctx.business) return { ok: false, errors: {}, code: "business_first" };

  if (skip && !SKIPPABLE_STEPS.includes(step)) return { ok: false, errors: { step: FIELD_ERRORS.required } };

  if (step === "business") {
    const name = cleanRequiredText(data.businessName, 2, 120);
    if (!name.ok) errors.businessName = name.error;
    const kind = oneOf(data.businessKind, BUSINESS_KINDS);
    if (!kind) errors.businessKind = FIELD_ERRORS.required;
    const kindOther = kind === "other" ? categoryName(data.businessKindOther) : "";
    if (kind === "other" && !kindOther) errors.businessKindOther = FIELD_ERRORS.tooShort;
    const team = oneOf(data.teamSize, TEAM_SIZES);
    if (!team) errors.teamSize = FIELD_ERRORS.required;
    if (Object.keys(errors).length > 0) return { ok: false, errors };

    if (!ctx.business) {
      plan.insert = newBusinessRow(ownerId, ctx);
    }
    plan.columns.business_name = name.ok ? name.value : "";
    plan.extra.businessKind = kind;
    plan.extra.publicBusinessKind = kind === "other";
    plan.extra.businessKindOther = kind === "other" ? kindOther : null;
    plan.extra.teamSize = team;
    // "Just me" replaces the old "I work alone" task; 2+ keeps the team item.
    plan.settings.soloOperator = team === "solo";
    // "Just me" is always bookable; a team answer leaves the owner's own
    // "I take appointments myself" choice (default on) as it is.
    if (team === "solo") plan.settings.ownerTakesAppointments = true;
    // Default delivery: a mobile business travels; everyone else has premises.
    // Step 4 refines it ("I also travel to customers").
    const modes = Array.isArray(existingMatching.deliveryModes) ? (existingMatching.deliveryModes as unknown[]).map(String) : [];
    if (kind === "mobile") plan.matching.deliveryModes = ["mobile"];
    else if (modes.length === 0 || (modes.length === 1 && modes[0] === "mobile") || modes.includes("online")) plan.matching.deliveryModes = ["physical"];
    // A home address is hidden by default; a salon's is shown. Only decided
    // here while step 4 has not been answered (it owns the choice after).
    if (!existingExtra.whereConfirmedAt) plan.extra.publishAddress = kind === "salon" || kind === "chair_renter" || kind === "other";
    return { ok: true, plan };
  }

  if (step === "offer") {
    const raw = Array.isArray(data.categories) ? data.categories : [];
    const allowed = new Set<string>(serviceCategories);
    const categories = [...new Set(raw.filter((value): value is string => typeof value === "string" && allowed.has(value)))].slice(0, 20);
    if (categories.length === 0) errors.categories = FIELD_ERRORS.required;
    const other = categories.includes(OTHER_CATEGORY) ? categoryName(data.otherCategory) : "";
    if (categories.includes(OTHER_CATEGORY) && !other) errors.otherCategory = FIELD_ERRORS.tooShort;
    const audience = oneOf(data.audience, AUDIENCES);
    if (!audience) errors.audience = FIELD_ERRORS.required;
    if (Object.keys(errors).length > 0) return { ok: false, errors };

    const modes = Array.isArray(existingMatching.deliveryModes) ? (existingMatching.deliveryModes as unknown[]).map(String) : ["physical"];
    plan.matching.services = mergeCategoryPlaceholders(existingMatching.services, categories, country, modes);
    plan.matching.audience = audience;
    plan.extra.signupCategories = categories;
    // The owner's explicit choice from Dashboard > Profile wins over these
    // picks (chosenPrimaryCategory) - but not once it is no longer one of them.
    const ownerChoice = typeof existingExtra.ownerPrimaryCategory === "string" ? existingExtra.ownerPrimaryCategory : "";
    if (ownerChoice && !categories.includes(ownerChoice)) plan.extra.ownerPrimaryCategory = null;
    const real = (Array.isArray(existingMatching.services) ? existingMatching.services.map(record) : []).filter((service) => service.placeholder !== true);
    const order = [...new Set([...real.map((service) => String(service.category || "")).filter(Boolean), ...categories])];
    plan.extra.primaryCategory = order[0] ?? "";
    plan.extra.secondaryCategories = order.slice(1, 4);
    plan.extra.otherCategory = categories.includes(OTHER_CATEGORY) ? other : null;
    // r39: languages spoken, shown on the public page. Optional; sent by the
    // new wizard only (an older client leaves the stored list as it is).
    if (Array.isArray(data.languages)) {
      plan.matching.languages = [...new Set(data.languages.map((value) => plainText(value, 40)).filter(Boolean))].slice(0, 12);
    }
    return { ok: true, plan };
  }

  if (step === "where") {
    if (skip) {
      plan.extra.whereSkippedAt = ctx.now;
      return { ok: true, plan };
    }
    const kind = String(existingExtra.businessKind || "salon");
    const premises = hasPremises(kind);
    const travels = !premises || data.travelsToo === true;
    const isTr = country === "TR";

    let city = "";
    let localArea = "";
    let postcode = "";
    let addressLine = "";
    if (premises) {
      const town = cleanRequiredText(data.city, 2, 80);
      if (!town.ok) errors.city = town.error;
      else city = town.value;
      const line = cleanRequiredText(data.addressLine, 3, 240);
      if (!line.ok) errors.addressLine = line.error;
      else addressLine = line.value;
      if (isTr) {
        const district = cleanRequiredText(data.localArea, 2, 80);
        if (!district.ok) errors.localArea = district.error;
        else localArea = district.value;
      } else {
        localArea = plainText(data.localArea, 80);
      }
      // A postcode is required (and must be well formed) in the UK and the
      // European countries; in Türkiye il/ilçe decide the area, and in many
      // other countries there are no postcodes at all - optional there.
      const pc = cleanPostcode(data.postcode, country, postcodeRequiredIn(country));
      if (!pc.ok) errors.postcode = pc.error;
      else postcode = pc.value;
    }

    let radiusKm = Number(existingMatching.serviceRadiusKm) || 15;
    let baseTown = "";
    const districts: string[] = [];
    if (travels) {
      const options = travelRadiusOptions(country).map((option) => option.km);
      const radius = Number(data.travelRadiusKm);
      if (!options.includes(radius)) errors.travelRadiusKm = FIELD_ERRORS.radius;
      else radiusKm = radius;
      if (!premises) {
        const base = cleanRequiredText(data.baseTown, 2, 80);
        if (!base.ok) errors.baseTown = base.error;
        else baseTown = base.value;
      } else {
        baseTown = city;
      }
      const list = Array.isArray(data.travelPostcodes) ? data.travelPostcodes.slice(0, 10) : [];
      for (const entry of list) {
        const clean = cleanPostcodeDistrict(entry, country);
        if (clean.ok) districts.push(clean.value);
        else errors.travelPostcodes = clean.error;
      }
    }
    if (Object.keys(errors).length > 0) return { ok: false, errors };

    const deliveryModes = premises ? (travels ? ["physical", "mobile"] : ["physical"]) : ["mobile"];
    plan.matching.deliveryModes = deliveryModes;
    plan.matching.serviceRadiusKm = radiusKm;
    plan.matching.city = premises ? city : baseTown;
    plan.matching.localArea = localArea;
    plan.matching.postcode = postcode;
    // A changed address must not keep the old pin. The browser sends the
    // pin it geocoded for THIS address (r54 E17); it is kept only when it
    // passes cleanCoordinates (numbers, in range, inside the country). The
    // save route may still fill it from a UK postcode (geocodeServer.ts).
    const pin = premises ? cleanCoordinates(data.latitude, data.longitude, country) : null;
    plan.matching.latitude = pin ? pin.latitude : null;
    plan.matching.longitude = pin ? pin.longitude : null;
    if (travels) plan.matching.serviceArea = { city: baseTown, area: localArea, postcodes: [...new Set(districts)] };
    else plan.matching.serviceArea = undefined;
    // Re-point the category placeholders at the new delivery modes.
    if (Array.isArray(existingMatching.services)) {
      plan.matching.services = (existingMatching.services as unknown[]).map(record).map((service) => (service.placeholder === true ? { ...service, deliveryModes } : service));
    }
    plan.extra.businessAddress = premises ? normalisePostcodesInText(addressLine) : "";
    // Home-based: "Show only my area until a customer books" is ticked by
    // default, i.e. the exact address is NOT published.
    plan.extra.publishAddress = premises ? (kind === "home" ? data.showOnlyArea === false : data.showOnlyArea !== true) : false;
    plan.extra.whereConfirmedAt = ctx.now;
    plan.extra.whereSkippedAt = null;
    return { ok: true, plan };
  }

  if (step === "payments") {
    // "How will your customers pay?" Card is refused where Stripe accounts
    // do not exist for businesses (Turkey): the screen only offers cash there.
    const check = checkPaymentMethodsChoice(data.paymentMethods, country);
    if (!check.ok) return { ok: false, errors: { paymentMethods: check.code === "card_unavailable" ? FIELD_ERRORS.choice : FIELD_ERRORS.required } };
    plan.columns.payment_methods = check.value;
    plan.extra.paymentMethodsChosenAt = ctx.now;
    return { ok: true, plan };
  }

  // hours
  if (skip) {
    // Skipped: the pre-filled hours stay (written when the row was made).
    if (!Array.isArray(ctx.business?.hours) || (ctx.business?.hours as unknown[]).length === 0) plan.columns.hours = defaultOpeningHours();
    plan.extra.hoursSkippedAt = ctx.now;
    return { ok: true, plan };
  }
  const hours = cleanOpeningHours(data.hours);
  if (!hours.ok) return { ok: false, errors: hours.errors };
  plan.columns.hours = hours.value as OpeningDay[];
  plan.extra.hoursConfirmedAt = ctx.now;
  plan.extra.hoursSkippedAt = null;
  return { ok: true, plan };
}

/** Applies a plan to row values (pure) - what the server writes for an update. */
export function applyPlan(business: PlannerContext["business"], plan: StepPlan): Record<string, unknown> {
  const update: Record<string, unknown> = { ...plan.columns };
  if (Object.keys(plan.extra).length > 0) update.extra = { ...record(business?.extra), ...plan.extra };
  if (Object.keys(plan.matching).length > 0) {
    const merged: Record<string, unknown> = { ...record(business?.matching_profile), ...plan.matching };
    for (const [key, value] of Object.entries(merged)) if (value === undefined) delete merged[key];
    update.matching_profile = merged;
  }
  if (Object.keys(plan.settings).length > 0) update.settings = { ...record(business?.settings), ...plan.settings };
  return update;
}
