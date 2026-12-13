import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { defaultOnboardingState } from "@/lib/onboarding";
import { dobIncompleteMessage, dobInvalidMessage, sanitizeAndFormatPhone, sanitizeText, underAgeMessage } from "@/lib/validation";
import { AGE_ERROR_CODES, checkMinimumAge, minimumAgeFor, parseDateOfBirth } from "@/lib/ageCheck";
import { IDENTITY_ERROR_CODES, OTHER_CATEGORY, canonicalPhone, cleanOtherCategory, isBusinessPhoneConflict } from "@/lib/accountIdentity";
import { isBusinessPhoneTaken } from "@/lib/businessIdentityServer";
import { clearedDraftCookie, deleteDraftPhotos, draftTokenFrom, findJobDraft } from "@/lib/jobDraftServer";
import { isAllowedContactPhone } from "@/lib/smsDestinations";
import { serviceCategories } from "@/lib/constants";
import { callingCodeForCountry, cleanMobileWithCallingCode } from "@/lib/businessFields";
import { COUNTRY_NOT_SUPPORTED, checkSubmittedBusinessCountry, isSupportedCountry, normalizeCountry } from "@/lib/markets";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { profileToRow, rowToProfile } from "@/lib/profileMapping";
import { withoutExistingIdentity } from "@/lib/bootstrapIdentity";
import { acceptedWordingVersion, applyMarketingConsentUpdate, readMarketingConsent } from "@/lib/marketingConsent";
import { syncMarketingConsentToBrevo } from "@/lib/brevo";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { publicErrorMessage } from "@/lib/publicError";
import { apiMessages } from "@/lib/i18n/messages/api";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { clientIp } from "@/lib/serverAuth";
import { SESSION_ENDED_CODE, SESSION_REFRESH_CODE, UNVERIFIED_LIMITS, firstProfileBindingApplies } from "@/lib/verifyLater";
import { SessionEndedError, SessionRefreshError, ageRefusalMayRemove, bindFirstProfile, deviceCookie, registerUnverifiedCustomer } from "@/lib/verifyLaterServer";

const ACCOUNT_TYPES = new Set(["customer", "business"]);

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    // Per account AND connection: before her proof is bound to one session,
    // whoever registered the address holds working tokens for the same
    // account. A per-account limit alone let him spend her allowance from his
    // own connection, so her bootstrap - the step that ends his sessions -
    // was refused for as long as he kept doing it.
    await enforceDurableRateLimit(`account-bootstrap:${user.uid}:${clientIp(request)}`, 5, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const accountType = typeof body.accountType === "string" ? body.accountType : "";
    const displayName = sanitizeText(typeof body.displayName === "string" ? body.displayName : "", 80);
    const nickname = sanitizeText(typeof body.nickname === "string" ? body.nickname : "", 40);
    // The two name fields exactly as typed, so the dashboard never has to
    // guess where the first name ends inside displayName.
    const firstName = sanitizeText(typeof body.firstName === "string" ? body.firstName : "", 60).trim();
    const lastName = sanitizeText(typeof body.lastName === "string" ? body.lastName : "", 60).trim();
    const referredByCode = sanitizeText(typeof body.referredByCode === "string" ? body.referredByCode : "", 8).toUpperCase();

    if (!ACCOUNT_TYPES.has(accountType) || !displayName || body.acceptedTerms !== true) {
      return NextResponse.json({ error: t("account.detailsRequired") }, { status: 400 });
    }

    // Business sign-up extras. Kept in profiles.extra so onboarding can open
    // pre-filled; the businesses row is only created at onboarding itself.
    const signupBusinessName = accountType === "business" ? sanitizeText(typeof body.businessName === "string" ? body.businessName : "", 120) : "";
    const signupCategory = accountType === "business" && typeof body.primaryCategory === "string" && (serviceCategories as readonly string[]).includes(body.primaryCategory)
      ? body.primaryCategory
      : "";
    // "Other" at sign-up comes with the owner's own description of what they
    // do; without one the category is not accepted at all.
    const signupOtherCategory = signupCategory === OTHER_CATEGORY ? cleanOtherCategory(body.otherCategory) : "";
    if (signupCategory === OTHER_CATEGORY && !signupOtherCategory) {
      return NextResponse.json({ error: t("account.otherCategoryRequired"), code: IDENTITY_ERROR_CODES.otherCategoryRequired }, { status: 400 });
    }

    // Stored only when it is a number in our markets and not a premium range
    // (it is later texted at the platform's expense); anything else is dropped
    // rather than failing signup - the profile editor will ask again.
    // Canonical E.164 either way, so the same number typed differently is the
    // same number to the one-phone-per-business-account rule below.
    const typedPhone = typeof body.phoneNumber === "string" ? body.phoneNumber.trim() : "";
    // ---- BUSINESS ONLY (r22): explicit calling code, never a guessed GB ----
    // The business sign-up sends the calling code chosen beside the number
    // (default: the business country's own code). The number must be valid
    // for THAT code - a Turkish national number is never stored as +44...,
    // which would let the same real number exist twice (one per account).
    const businessCountry = accountType === "business" && isSupportedCountry(body.country) ? normalizeCountry(body.country) : "";
    const businessMobile = accountType === "business"
      ? cleanMobileWithCallingCode(typedPhone, typeof body.phoneCallingCode === "string" ? body.phoneCallingCode : callingCodeForCountry(businessCountry), false)
      : null;
    // ---- end BUSINESS ONLY ----
    const rawPhone = businessMobile
      ? (businessMobile.ok ? businessMobile.value : null)
      : typedPhone ? canonicalPhone(typedPhone) || sanitizeAndFormatPhone(typedPhone) : null;
    const phoneNumber = rawPhone && isAllowedContactPhone(rawPhone) ? rawPhone : "";

    const admin = getSupabaseAdmin();
    const { data: existingRow } = await admin.from("profiles").select("*").eq("id", user.uid).maybeSingle();
    const existing = rowToProfile(existingRow as Record<string, unknown> | null);
    const existingRole = existing.role;
    if (existingRole && existingRole !== accountType) {
      return NextResponse.json({ error: t("account.typeConflict") }, { status: 409 });
    }

    // -----------------------------------------------------------------------
    // MINIMUM AGE - the real gate (the forms only check for a fast message).
    // Business owners must be 18 or over, customers 16 or over. A new account
    // cannot be created without a valid date of birth that passes.
    //
    // This runs BEFORE anything is written, and a refusal returns straight
    // away: nothing about a refused applicant is stored or logged - no date of
    // birth, no "under age" flag, no log line.
    //
    // A profile that already exists is not asked again here (existing accounts
    // are never locked out by this route); one still without a confirmation is
    // asked by the onboarding wizard, which applies the same rule.
    // -----------------------------------------------------------------------
    const now = Date.now();
    const isBusiness = accountType === "business";
    const minimumAge = minimumAgeFor(isBusiness ? "business" : "customer");
    const ageAlreadyConfirmed = isBusiness
      ? Boolean(existing.ownerAgeVerifiedAt)
      : Boolean(existing.ageVerifiedAt) || Boolean(existing.dateOfBirth);
    const dateOfBirth = typeof body.dateOfBirth === "string" ? body.dateOfBirth.trim() : "";
    let ageConfirmedNow = false;
    if (!ageAlreadyConfirmed && (dateOfBirth || !existingRow)) {
      if (!dateOfBirth) {
        return NextResponse.json({ error: dobIncompleteMessage(locale), code: AGE_ERROR_CODES.required }, { status: 400 });
      }
      const ageResult = checkMinimumAge(dateOfBirth, minimumAge);
      if (ageResult === "invalid") {
        return NextResponse.json({ error: dobInvalidMessage(locale), code: AGE_ERROR_CODES.invalid }, { status: 400 });
      }
      if (ageResult === "under_age") {
        const refused = NextResponse.json({ error: underAgeMessage(minimumAge, locale), code: AGE_ERROR_CODES.underAge, minimumAge }, { status: 403 });
        // The sign-in identity was made in the browser before this check, so
        // it is removed here: no email of a refused applicant stays behind.
        // Only when there is no profile (nothing else hangs off it). Any
        // "Post a job" draft and its photos go with it. Silent and unlogged.
        // A VERIFIED account is removed only for a request from a session made
        // by proving the inbox (ageRefusalMayRemove): a token from before her
        // proof must not delete her account. Same answer either way.
        if (!existingRow) await forgetRefusedApplicant(admin, user.uid, request, refused, await ageRefusalMayRemove(admin, user));
        return refused;
      }
      ageConfirmedNow = true;
    }

    // ---- BUSINESS ONLY (r22 business sign-up) -------------------------------
    // After the age gate on purpose, so a refused applicant is always cleaned
    // up first. A new business account needs a valid mobile (owner decision:
    // required at sign-up, one per business account) and a country. An
    // existing account is never locked out by this.
    if (isBusiness && !existingRow && !phoneNumber) {
      return NextResponse.json({ error: t("account.invalidMobile"), code: typedPhone ? "invalid_phone" : "phone_required" }, { status: 400 });
    }
    // Any real country code (src/lib/worldCountries.ts - anyone in any
    // country may sign up). Junk is refused by name rather than dropped.
    if (isBusiness && checkSubmittedBusinessCountry(body.country, existing.country) === "unsupported") {
      return NextResponse.json({ error: t("account.countryNotSupported"), code: COUNTRY_NOT_SUPPORTED }, { status: 400 });
    }
    if (isBusiness && !existingRow && !businessCountry) {
      return NextResponse.json({ error: t("account.detailsRequired"), code: "country_required" }, { status: 400 });
    }
    // ---- end BUSINESS ONLY ----------------------------------------------------

    // One phone number per business account. Checked here for a clear message;
    // the partial unique index from migration 0041 is what makes two
    // simultaneous sign-ups unable to both succeed (see the upsert below).
    // The answer never says anything about the other account.
    if (isBusiness && phoneNumber && phoneNumber !== existing.phoneNumber && await isBusinessPhoneTaken(admin, phoneNumber, user.uid)) {
      return NextResponse.json({ error: t("account.phoneTaken"), code: IDENTITY_ERROR_CODES.phoneTaken }, { status: 409 });
    }

    const localBypass = isLocalContactVerificationBypassEnabled();

    // STRICT RULE: only save customer/business details once the EMAIL is
    // verified. Supabase Auth is the sole authority here: the profile flags are
    // just a mirror written by the auth trigger. The app is email-only (no SMS
    // is ever sent), so the phone number is plain contact info, not a
    // verification factor.
    const isEmailVerified = localBypass || Boolean(user.email_confirmed_at);

    // VERIFY LATER (src/lib/verifyLater.ts): a NEW customer account is created
    // straight away with an unverified email; she confirms it afterwards and
    // the capability table keeps the risky actions closed until then.
    // Businesses still verify first - unchanged.
    const verifyLaterSignup = !isEmailVerified && !isBusiness;
    if (!isEmailVerified && isBusiness) {
      return NextResponse.json(
        { error: t("account.verifyEmailFirst") },
        { status: 403 }
      );
    }
    if (verifyLaterSignup && !existingRow) {
      // Tighter than verified sign-ups: an unverified account costs nothing to
      // make, so cap how many one connection can create in a day.
      try {
        await enforceDurableRateLimit(`unverified-register-ip:${clientIp(request)}`, UNVERIFIED_LIMITS.registrationsPerIpPerDay, 24 * 60 * 60 * 1000);
      } catch {
        return NextResponse.json({ error: makeT(verifyMessages, locale)("api.registerLimit") }, { status: 429 });
      }
    }
    // FIRST PROFILE of a VERIFIED account - customer or BUSINESS. The auth
    // user was made before the address was proved (by her, by someone else
    // typing her address into our forms, or straight through Neon's API with
    // a password of his choosing), so before anything is created every session
    // made before her proof ends, the credential password goes and tokens
    // minted before now are refused (verifyLater.ts, passwordClearAllowed).
    // Bound to ONE session (verifyLater.ts, "Session binding"): the request
    // must name it (authedFetch); if a password could have opened any session
    // after she proved the inbox, every session ends and she signs in again
    // with a new code. Her browser refreshes its token and retries; the retry
    // finds the verification row and carries on. Runs AFTER the age gate and
    // the business mobile/country/phone checks (all read-only) so a refused
    // applicant is still forgotten before anything is written.
    // Business accounts have no profile data before this point, so there is
    // nothing to keep or wipe and no device cookie (customer-only, phase 2).
    if (firstProfileBindingApplies({ emailVerified: isEmailVerified, hasProfile: Boolean(existingRow), hasVerifyRow: user.verifyLater.hasRow, localBypass })) {
      const tv = makeT(verifyMessages, locale);
      const bound = await bindFirstProfile(admin, user);
      if (bound.outcome === "refresh") {
        return NextResponse.json({ error: tv("api.sessionRefresh"), code: SESSION_REFRESH_CODE, ...(bound.reason ? { reason: bound.reason } : {}), ...(typeof bound.retryAfterMs === "number" ? { retryAfterMs: bound.retryAfterMs } : {}) }, { status: 401 });
      }
      if (bound.outcome === "ended") {
        return NextResponse.json({ error: tv("api.sessionEnded"), code: SESSION_ENDED_CODE }, { status: 401 });
      }
    }
    const referralCode = user.uid.slice(0, 8).toUpperCase();
    const isNewAccount = !existingRow;
    const baseExtra = (existingRow?.extra && typeof existingRow.extra === "object" ? existingRow.extra : {}) as Record<string, unknown>;

    // An existing profile RESUMES (bootstrapIdentity.ts): the name, phone,
    // date of birth and country it already has are never replaced here.
    const patch: Record<string, unknown> = withoutExistingIdentity({
      id: user.uid,
      email: user.email,
      displayName,
      nickname,
      ...(firstName || lastName ? { firstName, lastName } : {}),
      ...(phoneNumber ? { phoneNumber, businessPhone: phoneNumber } : {}),
      ...(signupBusinessName && !baseExtra.businessName ? { businessName: signupBusinessName } : {}),
      ...(signupCategory && !baseExtra.primaryCategory ? { primaryCategory: signupCategory } : {}),
      ...(signupOtherCategory && !baseExtra.primaryCategory ? { otherCategory: signupOtherCategory } : {}),
      // The age check passed just above. Business owners: ONLY the fact and
      // the time are kept - the date of birth itself is discarded. Customers:
      // the date of birth is a profile field they already had (birthday treat,
      // editable under their profile), so it is saved once, here, instead of
      // being asked for again during onboarding.
      ...(ageConfirmedNow && isBusiness ? { ownerAgeVerifiedAt: now } : {}),
      ...(ageConfirmedNow && !isBusiness ? customerBirthdayPatch(dateOfBirth, now) : {}),
      role: accountType,
      // ---- BUSINESS ONLY (r22): the country the business signs up in. Kept
      // once on record (it decides the price model) - see countryLock.ts.
      ...(isBusiness && businessCountry && !existing.country ? { country: businessCountry } : {}),
      createdAt: (existing.createdAt as number | undefined) ?? now,
      acceptedTerms: true,
      termsVersion: "2026-07-15",
      termsAcceptedAt: (existing.termsAcceptedAt as number | undefined) ?? now,
      onboarding: existing.onboarding ?? defaultOnboardingState(accountType as "customer" | "business"),
      onboardingCompleted: existing.onboardingCompleted === true,
      // Mirror the (already required) verification onto the new row. On
      // Supabase an auth trigger did this; neon_auth has no triggers of ours.
      // Mirror the auth state. A verify-later customer starts unverified;
      // finishVerification (verifyLaterServer.ts) flips it once she confirms.
      emailVerified: !verifyLaterSignup,
      emailVerifiedAt: verifyLaterSignup ? null : ((existing.emailVerifiedAt as number | undefined) ?? now),
      ...(localBypass ? { localEmulatorProfile: true } : {}),
      ...(accountType === "business" ? {
        trustState: existing.trustState ?? "contact_pending",
        listingStatus: existing.listingStatus ?? "draft",
      } : {}),
      referralCode: existing.referralCode ?? referralCode,
      ...(isNewAccount && referredByCode && referredByCode !== referralCode ? { referredByCode, referralRewardClaimed: false } : {}),
    }, existingRow ? existing : null);

    // Marketing consent given on the signup form. Written only when a channel
    // was actually ticked: no consent means NO record, not a recorded refusal.
    // Timestamps and the accepted wording version are stamped server-side.
    const marketingRaw = body.marketing;
    if (marketingRaw && typeof marketingRaw === "object") {
      const m = marketingRaw as Record<string, unknown>;
      if (m.email === true || m.sms === true) {
        patch.marketing = applyMarketingConsentUpdate(
          readMarketingConsent(baseExtra),
          { email: m.email === true, sms: m.sms === true },
          "signup",
          new Date().toISOString(),
          acceptedWordingVersion(m.wordingVersion)
        );
      }
    }

    // The verify-later record goes in BEFORE the profile, so the database
    // already treats anything she creates (a job) as unverified.
    const deviceToken = verifyLaterSignup ? await registerUnverifiedCustomer(admin, user.uid, user.email, request) : null;

    const { error } = await admin.from("profiles").upsert(profileToRow(patch, baseExtra), { onConflict: "id" });
    if (error) {
      // Lost a race with another sign-up using the same phone number.
      if (isBusinessPhoneConflict(error)) {
        return NextResponse.json({ error: t("account.phoneTaken"), code: IDENTITY_ERROR_CODES.phoneTaken }, { status: 409 });
      }
      throw new Error(error.message);
    }

    // Mirror fresh signup consent to Brevo (role list + SMS attribute when
    // that channel was ticked). Awaited: post-response work is killed on
    // Vercel, and the sync never throws, so this cannot fail the signup.
    // Never for an unverified address: that would subscribe whatever address
    // was typed. finishVerification mirrors it once the address is proved.
    if (patch.marketing && !verifyLaterSignup && (accountType === "customer" || accountType === "business")) {
      await syncMarketingConsentToBrevo({
        email: String(user.email || ""),
        // What the profile holds (a resumed profile keeps its own name/phone).
        displayName: String(patch.displayName ?? existing.displayName ?? displayName),
        phone: String(patch.phoneNumber ?? existing.phoneNumber ?? ""),
        role: accountType,
        consent: patch.marketing as import("@/lib/marketingConsent").MarketingConsent,
      });
    }

    // `resumed`: the profile was already there, so the wizard reloads what it
    // holds and carries on from the step it had reached.
    const response = NextResponse.json({ success: true, accountType, refreshToken: true, emailVerified: !verifyLaterSignup, resumed: !isNewAccount });
    // The registering browser's device cookie: proving the email from THIS
    // browser keeps what she added meanwhile (see verifyLater.ts).
    if (deviceToken) response.headers.append("Set-Cookie", deviceCookie(deviceToken));
    return response;
  } catch (error: unknown) {
    // Verify later: keep the refresh / signed-out codes so authedFetch can act on them.
    const code = error instanceof SessionRefreshError || error instanceof SessionEndedError ? error.code : undefined;
    const reason = error instanceof SessionRefreshError ? error.reason : undefined;
    const retryAfterMs = error instanceof SessionRefreshError ? error.retryAfterMs : undefined;
    return NextResponse.json(
      { error: publicErrorMessage(error, t("account.setupFailed"), localeFromRequest(request)), ...(code ? { code } : {}), ...(reason ? { reason } : {}), ...(typeof retryAfterMs === "number" ? { retryAfterMs } : {}) },
      { status: serverErrorStatus(error) }
    );
  }
}

/**
 * Removes what a registration refused for age left behind: the visitor's
 * unposted job draft with its photos and - when `removeAccount` (see
 * ageRefusalMayRemove) - the Neon Auth user (email, name, sessions). Best effort and silent - it must never turn a refusal into an error,
 * and nothing about the applicant is logged.
 */
async function forgetRefusedApplicant(admin: ReturnType<typeof getSupabaseAdmin>, uid: string, request: Request, response: NextResponse, removeAccount: boolean): Promise<void> {
  try {
    const draft = await findJobDraft(admin, request);
    if (draft && !draft.jobId) {
      await deleteDraftPhotos(draft.id);
      await admin.from("job_drafts").delete().eq("id", draft.id).is("job_id", null);
    }
    if (draftTokenFrom(request)) response.headers.append("Set-Cookie", clearedDraftCookie());
  } catch {
    /* the daily cleanup removes an abandoned draft within 7 days */
  }
  // The draft above is this browser's own (its cookie); the account may not be.
  if (!removeAccount) return;
  try {
    await admin.auth.admin.deleteUser(uid);
  } catch {
    /* nothing to report: the refusal itself stands */
  }
}

/** The customer birthday fields, exactly as the onboarding route writes them. */
function customerBirthdayPatch(dateOfBirth: string, now: number): Record<string, unknown> {
  const dob = parseDateOfBirth(dateOfBirth);
  if (!dob) return {};
  return {
    dateOfBirth,
    birthdayDay: dob.day,
    birthdayMonth: dob.month,
    birthdayConfirmed: true,
    ageVerifiedAt: now,
  };
}
