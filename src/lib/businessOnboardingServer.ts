import "server-only";
import { fillPinFromPostcode } from "@/lib/geocodeServer";
import { NextResponse } from "next/server";
import type { AuthenticatedServerUser } from "@/lib/serverAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { profileToRow } from "@/lib/profileMapping";
import { AGE_ERROR_CODES, OWNER_MIN_AGE, checkMinimumAge } from "@/lib/ageCheck";
import { dobIncompleteMessage, dobInvalidMessage, underAgeMessage } from "@/lib/validation";
import { syncMarketingConsentToBrevo } from "@/lib/brevo";
import type { MarketingConsent } from "@/lib/marketingConsent";
import { assignSlugIfMissing } from "@/lib/slugServer";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { settingsWithLocale } from "@/lib/businessLocale";
import { COUNTRY_NOT_SUPPORTED, checkSubmittedBusinessCountry, currencyForCountry, normalizeCountry, timezoneForCountry } from "@/lib/markets";
import {
  applyPlan,
  countryConfirmed,
  isBusinessStep,
  nextOnboardingState,
  planBusinessStep,
} from "@/lib/businessOnboarding";

type Translate = (key: "onboarding.invalidStep" | "onboarding.fixFields" | "onboarding.ageRequired" | "onboarding.saveFailed" | "account.countryNotSupported") => string;

/**
 * The business half of POST /api/account/onboarding, version 2 (named steps).
 * All the rules are in src/lib/businessOnboarding.ts; this only reads the
 * rows, asks the planner, and writes what it returns.
 *
 * Write order, as before: the business row first, the profile (with the
 * onboarding flag) last, so a failure leaves the account in the wizard.
 */
export async function handleBusinessOnboardingStep(args: {
  user: AuthenticatedServerUser;
  body: Record<string, unknown>;
  data: Record<string, unknown>;
  locale: Locale;
  t: Translate;
  baseExtra: Record<string, unknown>;
  profilePatch: Record<string, unknown>;
}): Promise<NextResponse> {
  const { user, body, data, locale, t, baseExtra, profilePatch } = args;
  const step = body.stepName;
  if (!isBusinessStep(step)) return NextResponse.json({ error: t("onboarding.invalidStep") }, { status: 400 });
  const skip = body.skip === true;
  const admin = getSupabaseAdmin();
  const now = Date.now();

  // 18+ - the same rule as sign-up. Accounts made before the check existed
  // are asked on step 1; nothing else can be saved until they answer. Owners
  // who already finished onboarding are left alone. Only the fact and the
  // time are kept; a refused date is neither stored nor logged.
  const needsAge = !user.profile.ownerAgeVerifiedAt && user.profile.onboardingCompleted !== true;
  if (needsAge) {
    if (step !== "account") {
      return NextResponse.json({ error: t("onboarding.ageRequired"), code: AGE_ERROR_CODES.required }, { status: 400 });
    }
    const dob = typeof data.ownerDateOfBirth === "string" ? data.ownerDateOfBirth.trim() : "";
    if (!dob) return NextResponse.json({ error: dobIncompleteMessage(locale), code: AGE_ERROR_CODES.required }, { status: 400 });
    const result = checkMinimumAge(dob, OWNER_MIN_AGE);
    if (result === "invalid") return NextResponse.json({ error: dobInvalidMessage(locale), code: AGE_ERROR_CODES.invalid }, { status: 400 });
    if (result === "under_age") return NextResponse.json({ error: underAgeMessage(OWNER_MIN_AGE, locale), code: AGE_ERROR_CODES.underAge, minimumAge: OWNER_MIN_AGE }, { status: 403 });
    profilePatch.ownerAgeVerifiedAt = now;
  }

  // An old-wizard account that never chose its country answers it on step 1
  // (once). Until then nothing else is saved; afterwards it is locked.
  const needsCountry = !countryConfirmed({ profileExtra: baseExtra, onboardingCompleted: user.profile.onboardingCompleted === true });
  let chosenCountry = "";
  if (needsCountry) {
    if (step !== "account") {
      return NextResponse.json({ error: t("onboarding.fixFields"), code: "country_required", nextStep: "account" }, { status: 409 });
    }
    // Any real country code (src/lib/markets.ts). Nothing sent is the
    // field-level "required"; junk is refused by name.
    const countryCheck = checkSubmittedBusinessCountry(data.country);
    if (countryCheck === "absent") {
      return NextResponse.json({ error: t("onboarding.fixFields"), code: "invalid_fields", fields: { country: "required" } }, { status: 400 });
    }
    if (countryCheck === "unsupported") {
      return NextResponse.json({ error: t("account.countryNotSupported"), code: COUNTRY_NOT_SUPPORTED }, { status: 400 });
    }
    chosenCountry = normalizeCountry(data.country);
    profilePatch.country = chosenCountry;
    profilePatch.countryConfirmedAt = now;
  }

  const { data: business, error: readError } = await admin
    .from("businesses")
    .select("id, business_name, business_phone, slug, matching_profile, extra, settings, hours, listing_status")
    .eq("id", user.uid)
    .maybeSingle();
  if (readError) throw new Error(readError.message);

  const result = planBusinessStep(step, data, skip, user.uid, {
    business: business ?? null,
    profile: {
      country: user.profile.country,
      displayName: user.profile.displayName,
      email: user.email ?? user.profile.email,
      phoneNumber: user.profile.phoneNumber,
    },
    now,
  });
  if (!result.ok) {
    if (result.code === "business_first") {
      return NextResponse.json({ error: t("onboarding.fixFields"), code: "business_first", nextStep: "business" }, { status: 409 });
    }
    return NextResponse.json({ error: t("onboarding.fixFields"), code: "invalid_fields", fields: result.errors }, { status: 400 });
  }

  const { plan } = result;
  const onboarding = nextOnboardingState(user.profile.onboarding, step, skip, now, body.deferDetails === true);
  // Apply the same defaults and checklist markers as the individual Skip buttons.
  if (step === "offer" && body.deferDetails === true) {
    for (const optional of onboarding.skippedStepNames) {
      if (optional !== "where" && optional !== "hours") continue;
      const deferred = planBusinessStep(optional, {}, true, user.uid, { business, profile: user.profile, now });
      if (deferred.ok) {
        Object.assign(plan.columns, deferred.plan.columns);
        Object.assign(plan.extra, deferred.plan.extra);
      }
    }
  }
  // r54 E17: no pin from the browser for a UK address - the postcode's
  // (postcodes.io). Never blocks the save; null when it cannot be had.
  if (step === "where" && !skip) await fillPinFromPostcode(plan.matching, String(chosenCountry || (business?.matching_profile as Record<string, unknown> | null)?.country || user.profile.country || ""));
  if (chosenCountry && business) {
    // The old wizard wrote a default "GB" before the owner chose: correct it now (once).
    const matching = (business.matching_profile && typeof business.matching_profile === "object" ? business.matching_profile : {}) as Record<string, unknown>;
    const { error } = await admin.from("businesses").update({
      matching_profile: { ...matching, country: chosenCountry, currency: currencyForCountry(chosenCountry), timezone: timezoneForCountry(chosenCountry) },
    }).eq("id", user.uid);
    if (error) throw new Error(error.message);
  }
  if (plan.insert) {
    const row: Record<string, unknown> = { ...plan.insert, ...applyPlan(plan.insert as never, plan) };
    // r58 round 7 (J3): the business's emails are in the owner's language -
    // the one they chose on the site (profile), else the one they signed up in.
    const settings = settingsWithLocale(row.settings, isLocale(baseExtra.locale) ? baseExtra.locale : locale);
    if (settings) row.settings = settings;
    const { error } = await admin.from("businesses").insert(row);
    if (error) throw new Error(error.message);
  } else {
    const update = applyPlan(business ?? null, plan);
    if (Object.keys(update).length > 0) {
      const { error } = await admin.from("businesses").update(update).eq("id", user.uid);
      if (error) throw new Error(error.message);
    }
  }
  // A readable web address as soon as there is a name (never replaces one).
  const name = typeof plan.columns.business_name === "string" ? plan.columns.business_name : String(business?.business_name || "");
  if (name && !business?.slug) await assignSlugIfMissing(admin, user.uid, name).catch(() => "");

  profilePatch.onboarding = onboarding;
  if (onboarding.completed) {
    profilePatch.onboardingCompleted = true;
    if (!user.profile.onboardingCompletedAt) profilePatch.onboardingCompletedAt = now;
  }
  // The referral is credited in the same profile write (a second write
  // merged against the old extra would undo the onboarding state).
  const firstCompletion = onboarding.completed && !user.profile.onboardingCompletedAt;
  if (firstCompletion && await rewardReferrer(user)) profilePatch.referralRewardClaimed = true;
  const { error: profileError } = await admin.from("profiles").update(profileToRow(profilePatch, baseExtra)).eq("id", user.uid);
  if (profileError) throw new Error(profileError.message);

  if (profilePatch.marketing) {
    await syncMarketingConsentToBrevo({
      email: String(user.email || ""),
      displayName: String(user.profile?.displayName || ""),
      phone: String(user.profile?.phoneNumber || ""),
      role: "business",
      consent: profilePatch.marketing as MarketingConsent,
    });
  }

  return NextResponse.json({ success: true, step, nextStep: onboarding.completed ? "done" : onboarding.stepName, completed: onboarding.completed });
}

/**
 * Refer-a-salon: the referring business is credited once, when a referred
 * business first finishes sign-up. Bookkeeping, never a gate. True when the
 * referrer was credited (the caller then records the claim).
 */
async function rewardReferrer(user: AuthenticatedServerUser): Promise<boolean> {
  if (!user.profile.referredByCode || user.profile.referralRewardClaimed !== false) return false;
  const admin = getSupabaseAdmin();
  try {
    const { data: referrers } = await admin
      .from("profiles")
      .select("id, extra")
      .filter("extra->>referralCode", "eq", String(user.profile.referredByCode))
      .limit(1);
    const referrer = referrers?.[0];
    if (!referrer || referrer.id === user.uid) return false;
    const refExtra = (referrer.extra && typeof referrer.extra === "object" ? referrer.extra : {}) as Record<string, unknown>;
    const { error } = await admin.from("profiles").update({ extra: { ...refExtra, referralsCount: (Number(refExtra.referralsCount) || 0) + 1 } }).eq("id", referrer.id);
    return !error;
  } catch {
    console.error("Business referral tracking failed");
    return false;
  }
}
