import { NextResponse } from "next/server";
import { isAllowedAvatar, normaliseAvatar } from "@/lib/avatars";
import { currencyForCountry, normalizeCountry } from "@/lib/markets";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { ONBOARDING_SCHEMA_VERSION } from "@/lib/onboarding";
import { invalidSentPostcode, mergeRecommendationPreferences } from "@/lib/recommendationPreferences";
import { dobInvalidMessage, sanitizeAndFormatPhone, underAgeMessage } from "@/lib/validation";
import { AGE_ERROR_CODES, CUSTOMER_MIN_AGE, checkMinimumAge, parseDateOfBirth } from "@/lib/ageCheck";
import { canonicalPhone } from "@/lib/accountIdentity";
import { isAllowedContactPhone } from "@/lib/smsDestinations";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { profileToRow } from "@/lib/profileMapping";
import { acceptedWordingVersion, applyMarketingConsentUpdate, readMarketingConsent } from "@/lib/marketingConsent";
import { syncMarketingConsentToBrevo } from "@/lib/brevo";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { publicErrorMessage } from "@/lib/publicError";
import { apiMessages } from "@/lib/i18n/messages/api";
import { handleBusinessOnboardingStep } from "@/lib/businessOnboardingServer";

function stringArray(value: unknown, max = 20): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 80)).filter(Boolean).slice(0, max);
}

function cleanRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["customer", "business"]);
    await enforceDurableRateLimit(`onboarding:${user.uid}`, 60, 60 * 60 * 1000);
    const body = (await request.json()) as Record<string, unknown>;
    const step = Number(body.step);
    const completed = body.completed === true;
    if (!Number.isInteger(step) || step < 1 || step > 10) {
      return NextResponse.json({ error: t("onboarding.invalidStep") }, { status: 400 });
    }

    // Supabase Auth owns email verification; read the flags off the profile.
    // Email-only app: the phone number is contact info, never a gate.
    const localBypass = isLocalContactVerificationBypassEnabled();
    const emailVerified = localBypass || Boolean(user.email_confirmed_at) || Boolean(user.profile.emailVerified) || Boolean(user.profile.email_verified);

    // Verify later: a CUSTOMER may complete onboarding before confirming her
    // email (requireServerUser already applied the capability table). A
    // business account still needs a verified email - unchanged.
    const unverifiedCustomer = !emailVerified && user.role === "customer" && user.verifyLater.unverified;
    if (!emailVerified && !unverifiedCustomer) {
      return NextResponse.json(
        { error: t("onboarding.verifyEmail") },
        { status: 403 }
      );
    }
    const data = cleanRecord(body.data);
    const completedStepsInput = Array.isArray(body.completedSteps)
      ? body.completedSteps.map(Number).filter((value) => Number.isInteger(value) && value >= 1 && value <= 10)
      : [];

    const prevOnboarding = cleanRecord(user.profile.onboarding);
    const prevCompletedSteps = Array.isArray(prevOnboarding.completedSteps) ? (prevOnboarding.completedSteps as number[]) : [];
    const onboarding: Record<string, unknown> = {
      ...prevOnboarding,
      schemaVersion: ONBOARDING_SCHEMA_VERSION,
      accountType: user.role,
      currentStep: step,
      completed,
      updatedAt: Date.now(),
      completedSteps: [...new Set([...prevCompletedSteps, ...completedStepsInput])],
    };

    const admin = getSupabaseAdmin();
    // Raw extra for merge-safe jsonb writes.
    const { data: rawProfile } = await admin.from("profiles").select("extra").eq("id", user.uid).maybeSingle();
    const baseExtra = (rawProfile?.extra && typeof rawProfile.extra === "object" ? rawProfile.extra : {}) as Record<string, unknown>;

    const profilePatch: Record<string, unknown> = { onboarding };

    // Marketing consent, shared by BOTH roles (the business wizard's final
    // step sends it too, and this runs before the role split). Only written
    // when the client sends the key, so a save that omits it can never
    // silently change a recorded choice. Timestamps are stamped HERE - a
    // consent record whose clock the browser controls proves nothing.
    if ("marketing" in data) {
      const m = cleanRecord(data.marketing);
      profilePatch.marketing = applyMarketingConsentUpdate(
        readMarketingConsent(baseExtra),
        { email: m.email === true, sms: m.sms === true },
        "onboarding",
        new Date().toISOString(),
        acceptedWordingVersion(m.wordingVersion)
      );
    }

    if (user.role === "customer") {
      const preferences = cleanRecord(data.recommendationPreferences);
      // The same rule as the browser (src/lib/postcode.ts): optional, but a
      // postcode she sends must be one ("ZZZZ99999" was saved as her main one).
      const storedPreferences = user.profile.recommendation_preferences ?? user.profile.recommendationPreferences;
      if (invalidSentPostcode(storedPreferences, preferences)) {
        return NextResponse.json({ error: t("account.invalidPostcode"), field: "postcode" }, { status: 400 });
      }
      // Merged with what is stored (QA C2): keys this save does not send
      // (radius, coordinates, budgets, sensitive-preferences consent) are kept.
      // No default for `services` on completion (r19): empty is honest, the
      // dashboard invites her to choose; delivery modes default to physical.
      const recommendationPreferences = mergeRecommendationPreferences(storedPreferences, preferences, { completed });
      const services = recommendationPreferences.services;
      profilePatch.displayName = typeof data.displayName === "string" ? data.displayName.trim().slice(0, 80) : user.profile.displayName;
      // First / last name and mobile moved here from the registration screen.
      // All optional; sent only by the new step 1.
      if (typeof data.firstName === "string") profilePatch.firstName = data.firstName.replace(/[<>{}]/g, "").trim().slice(0, 60);
      if (typeof data.lastName === "string") profilePatch.lastName = data.lastName.replace(/[<>{}]/g, "").trim().slice(0, 60);
      if (typeof data.phoneNumber === "string" && data.phoneNumber.trim()) {
        const formatted = canonicalPhone(data.phoneNumber) || sanitizeAndFormatPhone(data.phoneNumber);
        if (!formatted || !isAllowedContactPhone(formatted)) {
          return NextResponse.json({ error: t("account.invalidMobile"), field: "phoneNumber" }, { status: 400 });
        }
        profilePatch.phoneNumber = formatted;
      }
      profilePatch.nickname = typeof data.nickname === "string" ? data.nickname.trim().slice(0, 40) : user.profile.nickname ?? "";
      // A preset, nothing, or a photo the browser already resized: anything
      // else (an oversized or foreign value) is refused, never truncated
      // into a broken image (src/lib/avatars.ts).
      if (typeof data.avatar === "string" && data.avatar !== user.profile.avatar && !isAllowedAvatar(data.avatar)) {
        return NextResponse.json({ error: t("account.imageTooLarge"), field: "avatar" }, { status: 400 });
      }
      profilePatch.avatar = typeof data.avatar === "string" ? (data.avatar === user.profile.avatar ? data.avatar : normaliseAvatar(data.avatar)) : user.profile.avatar ?? "";
      const dateOfBirth = typeof data.dateOfBirth === "string" ? data.dateOfBirth : "";
      if (dateOfBirth) {
        // The same rule as sign-up (/api/account/bootstrap). Nothing is
        // written or logged for a refused date.
        const ageResult = checkMinimumAge(dateOfBirth, CUSTOMER_MIN_AGE);
        if (ageResult === "invalid") return NextResponse.json({ error: dobInvalidMessage(locale), code: AGE_ERROR_CODES.invalid }, { status: 400 });
        if (ageResult === "under_age") return NextResponse.json({ error: underAgeMessage(CUSTOMER_MIN_AGE, locale), code: AGE_ERROR_CODES.underAge, minimumAge: CUSTOMER_MIN_AGE }, { status: 403 });
        const birthDate = parseDateOfBirth(dateOfBirth)!;
        profilePatch.birthdayDay = birthDate.day;
        profilePatch.birthdayMonth = birthDate.month;
        profilePatch.ageVerifiedAt = Date.now();
        // Persist the full date and the confirmation too. Only day/month were
        // stored, but the wizard reads `date_of_birth` and `birthday_confirmed`
        // back when you navigate to step 1 - so going Back blanked both fields
        // and step-1 validation then refused to let you continue. Both are
        // mapped columns in profileMapping.ts; they were simply never written.
        profilePatch.dateOfBirth = dateOfBirth;
        // Only write when the client actually sent the key. This used to be an
        // unconditional `=== true`, so a ProfilePage save that carried a DOB but
        // no `birthdayConfirmed` silently set the flag FALSE - editing your name
        // in settings un-confirmed your birthday.
        if ("birthdayConfirmed" in data) profilePatch.birthdayConfirmed = data.birthdayConfirmed === true;
      } else if (completed && !user.profile.ageVerifiedAt && !user.profile.dateOfBirth) {
        // Omitting dateOfBirth used to fall through to `ageVerifiedAt = Date.now()`,
        // which MANUFACTURED the evidence this gate is supposed to check - and it
        // was reachable with an ordinary two-request sequence (save step 1 with no
        // DOB, then complete). Mirrors the business branch's 18+ guard below.
        // `date_of_birth` is accepted as well as `age_verified_at` because
        // accounts onboarded before that column was written have only the latter.
        return NextResponse.json({ error: t("onboarding.ageRequired"), code: AGE_ERROR_CODES.required }, { status: 400 });
      }

      // Enforce the birthday confirmation the wizard collects. The stored value
      // counts too: ProfilePage's payload omits the key entirely, so checking
      // only `data.birthdayConfirmed` would 400 every existing customer on every
      // profile save.
      if (completed && data.birthdayConfirmed !== true && user.profile.birthdayConfirmed !== true) {
        return NextResponse.json({ error: t("onboarding.confirmBirthday") }, { status: 400 });
      }
      profilePatch.recommendationPreferences = recommendationPreferences;
      profilePatch.location = recommendationPreferences.city;
      profilePatch.postcode = recommendationPreferences.postcode;
      profilePatch.interests = services;
      profilePatch.onboardingCompleted = completed;
      // LEGACY key, kept only for clients deployed before the consent rework.
      // Those clients rendered a PRE-TICKED box, so this value must never be
      // promoted to fresh consent - readers map it to source
      // "legacy_soft_optin" (see src/lib/marketingConsent.ts) and the campaign
      // audience excludes it by default. New clients send `marketing` above.
      if ("marketingOptIn" in data) profilePatch.marketingOptIn = data.marketingOptIn !== false;

      const { error } = await admin.from("profiles").update(profileToRow(profilePatch, baseExtra)).eq("id", user.uid);
      if (error) throw new Error(error.message);
      // Brevo mirror - after the DB write, never blocking the response. Not
      // for an unverified address (finishVerification mirrors it later).
      if (profilePatch.marketing && !unverifiedCustomer) {
        await syncMarketingConsentToBrevo({
          email: String(user.email || ""),
          displayName: String(profilePatch.displayName || user.profile?.displayName || ""),
          phone: String(user.profile?.phoneNumber || ""),
          role: "customer",
          consent: profilePatch.marketing as import("@/lib/marketingConsent").MarketingConsent,
        });
      }
      return NextResponse.json({ success: true, completed, currentStep: step });
    }

    // ---- BUSINESS BRANCH (r22 business sign-up, version 2) -----------------
    // Five named steps (account, business, offer, where, hours), each saved
    // on its own and validated on its own. Every rule lives in
    // src/lib/businessOnboarding.ts; src/lib/businessOnboardingServer.ts
    // reads the rows, asks the planner and writes the result. The country of
    // an existing business is never taken from the request (it is locked).
    //
    // A browser still running the OLD six-step wizard (deployed before this)
    // sends the whole form without `version: 2`: it is asked to reload,
    // rather than having a half-understood payload written.
    if (body.version !== 2) {
      return NextResponse.json({ error: t("onboarding.outdated"), code: "onboarding_outdated" }, { status: 409 });
    }
    return await handleBusinessOnboardingStep({ user, body, data, locale, t, baseExtra, profilePatch });
    // ---- end BUSINESS BRANCH -------------------------------------------------
  } catch (error: unknown) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("onboarding.saveFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}
