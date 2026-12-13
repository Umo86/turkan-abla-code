import { decideCountry } from "@/lib/countryLock";
import { isAllowedAvatar, normaliseAvatar } from "@/lib/avatars";
import { NextResponse } from "next/server";
import { COUNTRY_NOT_SUPPORTED, checkSubmittedBusinessCountry, isSupportedCountry, normalizeCountry } from "@/lib/markets";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { profileToRow } from "@/lib/profileMapping";
import { invalidSentPostcode, mergeRecommendationPreferences } from "@/lib/recommendationPreferences";
import { checkCustomerPostcode } from "@/lib/postcode";
import { dobInvalidMessage, sanitizeAndFormatPhone, sanitizeText, underAgeMessage } from "@/lib/validation";
import { AGE_ERROR_CODES, CUSTOMER_MIN_AGE, checkMinimumAge, parseDateOfBirth } from "@/lib/ageCheck";
import { IDENTITY_ERROR_CODES, canonicalPhone, isBusinessPhoneConflict } from "@/lib/accountIdentity";
import { isBusinessPhoneTaken } from "@/lib/businessIdentityServer";
import { isAllowedContactPhone } from "@/lib/smsDestinations";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { blankRequiredFields } from "@/lib/businessFields";

/**
 * Self-service profile save.
 *
 * public.profiles has NO client write policy (RLS is select-only since the
 * security lockdown), so a browser-side `profiles.update()` returns 200 with
 * an empty result and saves nothing. This route is the allowlisted,
 * service-role path ProfilePage saves through instead - the profile-side
 * sibling of PATCH /api/account/business-profile.
 *
 * Only cosmetic/preference fields are accepted. Identity and authorization
 * fields (role, email, verification flags, isAdmin...) are deliberately not
 * in the allowlist; profileToRow would route unknown keys into `extra`, so
 * the allowlist runs FIRST.
 */

const TEXT_FIELDS: Record<string, number> = {
  displayName: 120,
  nickname: 60,
  addressLine: 240,
  area: 120,
  location: 120,
  localArea: 120,
  postcode: 16,
  sex: 24,
};

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    await enforceDurableRateLimit(`profile-save:${user.uid}`, 60, 60 * 60 * 1000);
    const body = (await request.json()) as Record<string, unknown>;

    // r28: the name is required wherever it is edited; a blank one is refused.
    const missing = blankRequiredFields(body, ["displayName"]);
    if (Object.keys(missing).length > 0) return NextResponse.json({ error: t("common.requiredFields"), code: "invalid_fields", fields: missing }, { status: 400 });

    const patch: Record<string, unknown> = {};
    for (const [field, maxLength] of Object.entries(TEXT_FIELDS)) {
      if (typeof body[field] === "string") patch[field] = sanitizeText(body[field] as string, maxLength);
    }
    // Email-only app: the phone number is plain contact info (never verified,
    // no SMS is ever sent), so it is self-serviceable here. Verification flags
    // stay owned by the auth triggers and are not writable.
    if (typeof body.phoneNumber === "string") {
      // Canonical E.164, so the same number typed differently compares equal.
      const formatted = canonicalPhone(body.phoneNumber) || sanitizeAndFormatPhone(body.phoneNumber);
      // Only numbers in the markets we serve, never premium/special ranges:
      // these numbers are later texted at the platform's expense.
      if (!formatted || !isAllowedContactPhone(formatted)) {
        return NextResponse.json({ error: t("account.invalidMobile") }, { status: 400 });
      }
      // One phone number per business account - the same rule as sign-up.
      // Only checked when the number actually changes, and the answer never
      // says anything about the other account.
      if (user.role === "business" && formatted !== user.profile.phoneNumber && await isBusinessPhoneTaken(getSupabaseAdmin(), formatted, user.uid)) {
        return NextResponse.json({ error: t("account.phoneTaken"), code: IDENTITY_ERROR_CODES.phoneTaken }, { status: 409 });
      }
      patch.phoneNumber = formatted;
    }
    // The account holder's country (Settings > Personal details). Only a
    // country the platform operates in; anything else is ignored.
    // A BUSINESS account's country decides what it pays and is locked once on
    // record (src/lib/countryLock.ts): a different one is ignored here, so it
    // cannot be switched between sign-up and the business row being made.
    // A business may not SUBMIT something that is not a real country code
    // (any country in the world is fine).
    if (user.role === "business" && checkSubmittedBusinessCountry(body.country, user.profile.country) === "unsupported") {
      return NextResponse.json({ error: t("account.countryNotSupported"), code: COUNTRY_NOT_SUPPORTED }, { status: 400 });
    }
    if (typeof body.country === "string" && isSupportedCountry(body.country)) {
      const decision = user.role === "business" ? decideCountry(user.profile.country, body.country) : { country: normalizeCountry(body.country), refused: false };
      if (!decision.refused) patch.country = decision.country;
    }
    // An unchanged picture is kept as stored (even an old oversized one).
    if (typeof body.avatar === "string") {
      // Same rule as onboarding: refused, never truncated (src/lib/avatars.ts).
      if (body.avatar !== user.profile.avatar && !isAllowedAvatar(body.avatar)) return NextResponse.json({ error: t("account.imageTooLarge"), field: "avatar" }, { status: 400 });
      patch.avatar = (body.avatar === user.profile.avatar ? body.avatar : normaliseAvatar(body.avatar));
    }
    if (typeof body.dateOfBirth === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dateOfBirth)) {
      if (user.role === "customer") {
        // A customer cannot edit their way under the sign-up age limit: the
        // same rule as registration, and a refused date is not saved.
        const ageResult = checkMinimumAge(body.dateOfBirth, CUSTOMER_MIN_AGE);
        if (ageResult === "invalid") return NextResponse.json({ error: dobInvalidMessage(locale), code: AGE_ERROR_CODES.invalid }, { status: 400 });
        if (ageResult === "under_age") return NextResponse.json({ error: underAgeMessage(CUSTOMER_MIN_AGE, locale), code: AGE_ERROR_CODES.underAge, minimumAge: CUSTOMER_MIN_AGE }, { status: 403 });
        patch.dateOfBirth = body.dateOfBirth;
      } else if (parseDateOfBirth(body.dateOfBirth)) {
        patch.dateOfBirth = body.dateOfBirth;
      }
    } else if (body.dateOfBirth === null && user.role !== "customer") patch.dateOfBirth = null;
    if (Array.isArray(body.interests)) {
      patch.interests = body.interests
        .filter((value): value is string => typeof value === "string")
        .map((value) => sanitizeText(value, 60))
        .slice(0, 30);
    }
    // Optional, but a postcode that is sent must be one for the account's
    // country, and it is stored in its normal form ("e8 3dl" -> "E8 3DL").
    // The same rule as the browser (src/lib/postcode.ts).
    if (typeof patch.postcode === "string" && patch.postcode) {
      const storedPostcode = String(user.profile.postcode || "").trim().toUpperCase();
      const checked = checkCustomerPostcode(String(patch.country || user.profile.country || "GB"), patch.postcode);
      if (checked.ok) patch.postcode = checked.value;
      else if ((patch.postcode as string).trim().toUpperCase() === storedPostcode) delete patch.postcode;
      else return NextResponse.json({ error: t("account.invalidPostcode"), field: "postcode" }, { status: 400 });
    }
    if (body.recommendationPreferences && typeof body.recommendationPreferences === "object") {
      if (invalidSentPostcode(user.profile.recommendation_preferences ?? user.profile.recommendationPreferences, body.recommendationPreferences)) {
        return NextResponse.json({ error: t("account.invalidPostcode"), field: "postcode" }, { status: 400 });
      }
      // Validated and MERGED with the stored preferences (QA C2): this form
      // does not own radius, coordinates, budgets or the sensitive-preferences
      // consent, and replacing the whole object used to wipe them.
      patch.recommendationPreferences = mergeRecommendationPreferences(
        user.profile.recommendation_preferences ?? user.profile.recommendationPreferences,
        body.recommendationPreferences
      );
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: t("account.noValidFields") }, { status: 400 });
    }

    // Merge-writes must re-select the RAW extra column - user.profile has it
    // spread and the key itself dropped (see profileMapping).
    const admin = getSupabaseAdmin();
    const { data: current } = await admin.from("profiles").select("extra").eq("id", user.uid).maybeSingle();
    const baseExtra = (current?.extra && typeof current.extra === "object" ? current.extra : {}) as Record<string, unknown>;

    const { error } = await admin.from("profiles").update(profileToRow(patch, baseExtra)).eq("id", user.uid);
    if (error) {
      // Lost a race with another business account taking the same number.
      if (isBusinessPhoneConflict(error)) {
        return NextResponse.json({ error: t("account.phoneTaken"), code: IDENTITY_ERROR_CODES.phoneTaken }, { status: 409 });
      }
      throw new Error(error.message);
    }

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("account.profileSaveFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
