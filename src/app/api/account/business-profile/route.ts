import { NextResponse } from "next/server";
import { addressMoved, cleanCoordinates, ukFullPostcode } from "@/lib/geocode";
import { resolveBusinessCoordinates } from "@/lib/geocodeServer";
import { normalisePostcodesInText } from "@/lib/postcode";
import { MAX_STORED_IMAGE_CHARS, isAllowedStoredImage } from "@/lib/businessImages";
import { MAX_OFF_PEAK_RULES } from "@/lib/offPeakDiscounts";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { isValidGooglePlaceId, sanitizeDayHoursInput } from "@/lib/googlePlaces";
import { safeHttpUrl } from "@/lib/validation";
import { normalizeSocialLink } from "@/lib/socialLinks";
import { hoursProblems } from "@/lib/hoursValidation";
import { publicErrorMessage } from "@/lib/publicError";
import { resolveGooglePlaceRecord } from "@/lib/googlePlacesServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { categoryName } from "@/lib/searchCategories";
import { IDENTITY_ERROR_CODES, OTHER_CATEGORY, canonicalPhone, isBusinessPhoneConflict } from "@/lib/accountIdentity";
import { isBusinessPhoneTaken } from "@/lib/businessIdentityServer";
import { FIELD_ERRORS, blankRequiredFields, cleanEmail, cleanPhone, cleanWebsite, type FieldErrors } from "@/lib/businessFields";
import { COUNTRY_NOT_SUPPORTED, checkSubmittedBusinessCountry } from "@/lib/markets";

/**
 * The dashboard Business Profile editor's write path.
 *
 * Deliberately NOT a client-side `supabase.from("businesses").update(...)`:
 * migration 0003 dropped the businesses owner-write policy so a browser cannot
 * flip privileged columns (listing_status, trust_state, plan_id) or grant
 * itself promotion (extra.searchBoost / extra.placements). This route lets the
 * owner edit exactly the presentation fields below and nothing else.
 *
 * PATCH semantics: only keys present in the body are written. Fields without a
 * dedicated column merge into businesses.extra - the same keys the public
 * listing (/api/businesses) reads back out.
 */

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

// Hours sanitising moved to googlePlaces.ts (sanitizeDayHoursInput) - the
// onboarding route's Google-hours import writes the same column, so the two
// writers must share one sanitiser.

// Handles and URLs are normalised by the same function the editor runs
// (src/lib/socialLinks.ts). An entry that cannot be made into a safe link for
// its platform is REFUSED with its index - it used to be stored as "" behind
// a success message (QA C3). Empty rows are dropped.
function sanitizeSocials(value: unknown): { socials: Record<string, unknown>[]; invalid: number[] } | null {
  if (!Array.isArray(value)) return null;
  const invalid: number[] = [];
  const socials: Record<string, unknown>[] = [];
  value.slice(0, 10).forEach((entry, index) => {
    const s = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const platform = text(s.platform, 40);
    const result = normalizeSocialLink(platform, s.url);
    if (!result.ok) { invalid.push(index); return; }
    if (!result.url) return;
    // Still passed through safeHttpUrl: these render as <a href> on the PUBLIC
    // profile, so only absolute http(s) may ever be stored.
    socials.push({ platform, url: safeHttpUrl(result.url), isCustom: s.isCustom === true, customName: text(s.customName, 60) });
  });
  return { socials, invalid };
}

function sanitizeOffPeak(value: unknown) {
  if (!Array.isArray(value)) return null;
  return value.slice(0, MAX_OFF_PEAK_RULES).map((entry) => {
    const r = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    return {
      id: text(r.id, 40) || `offpeak-${Date.now()}`,
      label: text(r.label, 80),
      discountPercent: Math.min(90, Math.max(1, Math.round(Number(r.discountPercent) || 0))),
      days: (Array.isArray(r.days) ? r.days : []).slice(0, 7).map((d) => text(d, 10)),
      startTime: text(r.startTime, 5),
      endTime: text(r.endTime, 5),
    };
  });
}

export async function PATCH(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    // Same budget as /api/account/profile. Also throttles the "number already
    // linked to another account" answer below.
    await enforceDurableRateLimit(`business-profile-save:${user.uid}`, 60, 60 * 60 * 1000);
    const rawBody = await request.json().catch(() => null);
    // A non-object body (literal null/number/string/array) would make the
    // `"key" in body` checks below throw a raw TypeError that leaks to the
    // client - reject it cleanly first (same guard as /api/reviews).
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json({ error: t("common.nothingToUpdate") }, { status: 400 });
    }
    const body = rawBody as Record<string, unknown>;

    // r28: the business name is required: sent empty (or only spaces) it is
    // refused, not stored blank behind a 200.
    const missing = blankRequiredFields(body, ["businessName"]);
    if (Object.keys(missing).length > 0) {
      return NextResponse.json({ error: t("common.requiredFields"), code: "invalid_fields", fields: missing }, { status: 400 });
    }

    // The country is never changed here (it is locked: src/lib/countryLock.ts),
    // but something that is not a real country code (src/lib/markets.ts) is
    // refused by name, the same answer every business route gives.
    if ("country" in body && body.country !== undefined && body.country !== null && body.country !== "") {
      const { data: storedRow } = await getSupabaseAdmin().from("businesses").select("matching_profile").eq("id", user.uid).maybeSingle();
      const storedCountry = (storedRow?.matching_profile as Record<string, unknown> | null)?.country;
      if (checkSubmittedBusinessCountry(body.country, storedCountry) === "unsupported") {
        return NextResponse.json({ error: t("account.countryNotSupported"), code: COUNTRY_NOT_SUPPORTED }, { status: 400 });
      }
    }

    // Contact fields are validated, not just trimmed: these show on the
    // public page and in booking emails. "" clears a field.
    const fieldErrors: FieldErrors = {};
    // The business's own country decides how a local number ("0532 ...") reads.
    let phoneCountry = "GB";
    if ("phone" in body) {
      const { data: countryRow } = await getSupabaseAdmin().from("businesses").select("matching_profile").eq("id", user.uid).maybeSingle();
      phoneCountry = String((countryRow?.matching_profile as Record<string, unknown> | null)?.country || "GB");
    }
    const phoneCheck = "phone" in body ? cleanPhone(body.phone, phoneCountry) : null;
    if (phoneCheck && !phoneCheck.ok) fieldErrors.phone = phoneCheck.error;
    const websiteCheck = "website" in body ? cleanWebsite(body.website) : null;
    if (websiteCheck && !websiteCheck.ok) fieldErrors.website = websiteCheck.error;
    const emailCheck = "businessEmail" in body ? cleanEmail(body.businessEmail) : null;
    if (emailCheck && !emailCheck.ok) fieldErrors.businessEmail = emailCheck.error;
    if (Object.keys(fieldErrors).length > 0) {
      // The profile editor shows `error` as one line, so name the field.
      const message = fieldErrors.phone ? t("profile.invalidPhone") : fieldErrors.website ? t("profile.invalidWebsite") : t("profile.invalidEmail");
      return NextResponse.json({ error: message, code: "invalid_fields", fields: fieldErrors }, { status: 400 });
    }

    // Dedicated columns.
    const columns: Record<string, unknown> = {};
    if ("businessName" in body) columns.business_name = text(body.businessName, 120);
    if (phoneCheck?.ok) columns.business_phone = phoneCheck.value;
    if ("headerImage" in body) columns.header_image = text(body.headerImage, 1000);
    // Logos arrive as data URLs from the uploader, which resizes them in the
    // browser first (src/lib/imageResize.ts, ~30-80 KB). r39: anything over
    // MAX_STORED_IMAGE_CHARS is REFUSED - it used to be cut at 2 MB, and one
    // 1.2 MB logo was copied into the page HTML twice. An old oversized logo
    // re-sent unchanged by the editor is simply not rewritten.
    if ("logo" in body) {
      const logo = text(body.logo, 3_000_000);
      if (logo.length > MAX_STORED_IMAGE_CHARS) {
        const { data: current } = await getSupabaseAdmin().from("businesses").select("logo").eq("id", user.uid).maybeSingle();
        if (String(current?.logo ?? "").trim() !== logo) {
          return NextResponse.json({ error: t("account.imageTooLarge"), code: "image_too_large", field: "logo" }, { status: 400 });
        }
      } else {
        columns.logo = logo;
      }
    }
    // Rendered as <img src> on public pages: only site paths, raster data
    // URLs or this business's own Blob uploads (no javascript:, http:, SVG,
    // no third-party https host - security S1). A truncated data URL fails too.
    // The editor re-sends both images on every save, so a legacy value that is
    // re-sent UNCHANGED is simply not rewritten rather than refused.
    const imageKeys = (["header_image", "logo"] as const).filter((key) => key in columns && !isAllowedStoredImage(columns[key], user.uid));
    if (imageKeys.length > 0) {
      const { data: currentImages } = await getSupabaseAdmin().from("businesses").select("logo, header_image").eq("id", user.uid).maybeSingle();
      for (const key of imageKeys) {
        if (String(currentImages?.[key] ?? "").trim() !== String(columns[key] ?? "").trim()) {
          return NextResponse.json({ error: t("account.imageInvalid") }, { status: 400 });
        }
        delete columns[key];
      }
    }
    if ("hours" in body) {
      const hours = sanitizeDayHoursInput(body.hours);
      // Closing after opening on every open day; overnight is not supported
      // by the booking engine, so it is refused, not saved as "closed" (QA H2).
      const problems = hours ? hoursProblems(hours, "isClosed") : [];
      if (problems.length > 0) {
        // Same shape as every other field refusal here and in the checklist
        // (`fields`: key -> FIELD_ERRORS code), keyed `hours.<Day>` like the
        // sign-up / checklist hours grid.
        const fields: FieldErrors = Object.fromEntries(problems.map((p) => [`hours.${p.day}`, FIELD_ERRORS.hours]));
        return NextResponse.json({ error: t("hours.invalid"), code: "hours_invalid", fields, days: problems.map((p) => p.day) }, { status: 400 });
      }
      if (hours) columns.hours = hours;
    }

    // Everything else lives in businesses.extra.
    const extraPatch: Record<string, unknown> = {};
    if ("businessAddress" in body) extraPatch.businessAddress = normalisePostcodesInText(text(body.businessAddress, 240));
    if ("description" in body) extraPatch.description = text(body.description, 2000);
    if (websiteCheck?.ok) extraPatch.website = websiteCheck.value;
    if ("primaryCategory" in body) extraPatch.primaryCategory = text(body.primaryCategory, 80);
    // The owner's explicit choice, which the catalogue sync never rewrites (QA H4).
    if ("primaryCategory" in body && text(body.primaryCategory, 80)) extraPatch.ownerPrimaryCategory = text(body.primaryCategory, 80);
    // Validated against the chosen category below, once the stored one is known.
    if ("otherCategory" in body) extraPatch.otherCategory = categoryName(body.otherCategory) || null;
    if ("secondaryCategories" in body) {
      extraPatch.secondaryCategories = (Array.isArray(body.secondaryCategories) ? body.secondaryCategories : [])
        .slice(0, 3)
        .map((category) => text(category, 80))
        .filter(Boolean);
    }
    if ("socials" in body) {
      const socials = sanitizeSocials(body.socials);
      if (socials && socials.invalid.length > 0) {
        const fields: FieldErrors = Object.fromEntries(socials.invalid.map((index) => [`socials.${index}`, FIELD_ERRORS.social]));
        return NextResponse.json({ error: t("account.socialInvalid"), code: "social_invalid", fields, invalid: socials.invalid }, { status: 400 });
      }
      if (socials) extraPatch.socials = socials.socials;
    }
    if ("offPeakDiscounts" in body) {
      const rules = sanitizeOffPeak(body.offPeakDiscounts);
      if (rules) extraPatch.offPeakDiscounts = rules;
    }
    // The editor sends this only when the owner changed the notice field
    // (r54 E8: a hidden default of 2 used to be written on every save and
    // overrode the set-up choice). An explicit number is the owner's latest
    // choice, so it wins over the set-up preset from now on.
    if ("rescheduleDaysAllowed" in body && body.rescheduleDaysAllowed !== null && body.rescheduleDaysAllowed !== undefined && Number.isFinite(Number(body.rescheduleDaysAllowed))) {
      extraPatch.rescheduleDaysAllowed = Math.min(30, Math.max(0, Math.round(Number(body.rescheduleDaysAllowed))));
      extraPatch.noticeDaysSource = "profile";
    }
    if ("defaultDepositTerms" in body) extraPatch.defaultDepositTerms = text(body.defaultDepositTerms, 2000);
    // Contact-publication toggles. Onboarding sets these once; the profile
    // editor must be able to change them later - the booking-confirmation
    // email only shows address/phone/email when the matching flag is true.
    if ("publishAddress" in body) extraPatch.publishAddress = body.publishAddress === true;
    if ("publishPhone" in body) extraPatch.publishPhone = body.publishPhone === true;
    if ("publishEmail" in body) extraPatch.publishEmail = body.publishEmail === true;
    if (emailCheck?.ok) extraPatch.businessEmail = emailCheck.value;
    // Private account-holder contact details (never published; the listing
    // only exposes extra keys it explicitly picks).
    if ("ownerFirstName" in body) extraPatch.ownerFirstName = text(body.ownerFirstName, 60);
    if ("ownerLastName" in body) extraPatch.ownerLastName = text(body.ownerLastName, 60);
    if ("ownerMobile" in body) extraPatch.ownerMobile = text(body.ownerMobile, 40);

    // The Google listing link. ONLY the place_id is accepted from the client -
    // rating numbers are server-fetched (a client-sourced rating is a curl
    // away from fake five stars). "" unlinks; a malformed id is a 400.
    let googlePlaceAction: { kind: "none" } | { kind: "unlink" } | { kind: "link"; placeId: string } = { kind: "none" };
    if ("googlePlaceId" in body) {
      if (body.googlePlaceId === "" || body.googlePlaceId === null) {
        googlePlaceAction = { kind: "unlink" };
      } else if (isValidGooglePlaceId(body.googlePlaceId)) {
        googlePlaceAction = { kind: "link", placeId: body.googlePlaceId };
      } else {
        return NextResponse.json({ error: t("account.googlePlaceInvalid") }, { status: 400 });
      }
    }

    if (Object.keys(columns).length === 0 && Object.keys(extraPatch).length === 0 && googlePlaceAction.kind === "none") {
      return NextResponse.json({ error: t("common.nothingToUpdate") }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    if (Object.keys(extraPatch).length > 0 || googlePlaceAction.kind !== "none") {
      // Merge against the RAW extra column - user.profile has business fields
      // stripped and extra spread, so it must never be the merge base.
      const { data: existing, error: readError } = await admin
        .from("businesses").select("extra, matching_profile").eq("id", user.uid).maybeSingle();
      if (readError) throw new Error(readError.message);
      if (!existing) return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });
      const baseExtra = (existing.extra && typeof existing.extra === "object" ? existing.extra : {}) as Record<string, unknown>;
      const merged: Record<string, unknown> = { ...baseExtra, ...extraPatch };

      // "Other" as the business type needs the owner's own description of
      // what they do. Preserve a separately selected custom treatment on routine saves.
      if ("primaryCategory" in extraPatch || "otherCategory" in body) {
        const nextCategory = String(merged.primaryCategory ?? "");
        if (nextCategory === OTHER_CATEGORY) {
          const typed = "otherCategory" in body ? categoryName(body.otherCategory) : categoryName(baseExtra.otherCategory);
          if (!typed) {
            return NextResponse.json({ error: t("account.otherCategoryRequired"), code: IDENTITY_ERROR_CODES.otherCategoryRequired }, { status: 400 });
          }
          merged.otherCategory = typed;
        } else {
          if (Array.isArray(baseExtra.signupCategories) && baseExtra.signupCategories.includes(OTHER_CATEGORY)
              && baseExtra.signupCategories[0] !== OTHER_CATEGORY && baseExtra.ownerPrimaryCategory !== OTHER_CATEGORY) {
            merged.otherCategory = baseExtra.otherCategory;
          } else {
            merged.otherCategory = null;
          }
        }
      }

      // The account holder's mobile. One phone number per business account -
      // the same rule as sign-up - so a CHANGED number is put into canonical
      // form, checked against the other business accounts and mirrored onto
      // the owner's profile, where the unique index (migration 0041) settles
      // any race. An unchanged value is left exactly as it is, so an account
      // with an old, oddly formatted number can still save its profile.
      if (typeof extraPatch.ownerMobile === "string") {
        const typed = extraPatch.ownerMobile.trim();
        const stored = String(baseExtra.ownerMobile ?? user.profile.phoneNumber ?? "");
        if (typed !== stored.trim()) {
          const country = String(((existing as Record<string, unknown>).matching_profile as Record<string, unknown> | null)?.country || "GB");
          const canonical = canonicalPhone(typed, country);
          if (typed && !canonical) {
            return NextResponse.json({ error: t("account.invalidMobile") }, { status: 400 });
          }
          if (canonical && canonical !== user.profile.phoneNumber && await isBusinessPhoneTaken(admin, canonical, user.uid)) {
            return NextResponse.json({ error: t("account.phoneTaken"), code: IDENTITY_ERROR_CODES.phoneTaken }, { status: 409 });
          }
          const { error: phoneError } = await admin.from("profiles").update({ phone_number: canonical || null }).eq("id", user.uid);
          if (phoneError) {
            if (isBusinessPhoneConflict(phoneError)) {
              return NextResponse.json({ error: t("account.phoneTaken"), code: IDENTITY_ERROR_CODES.phoneTaken }, { status: 409 });
            }
            throw new Error(phoneError.message);
          }
          merged.ownerMobile = canonical;
        }
      }
      // r54 E17: the map pin. When the address changed (or there is no pin
      // yet), use the browser's Mapbox result if it passes the check, else a
      // UK postcode in the address, else - for a changed address - no pin
      // (an old pin must not stay on a new address). Never blocks the save.
      if (typeof extraPatch.businessAddress === "string") {
        const matching = ((existing as Record<string, unknown>).matching_profile && typeof (existing as Record<string, unknown>).matching_profile === "object"
          ? (existing as Record<string, unknown>).matching_profile
          : {}) as Record<string, unknown>;
        const country = String(matching.country || "GB");
        const newAddress = extraPatch.businessAddress.trim();
        const oldAddress = String(baseExtra.businessAddress || "").trim();
        // The editor shows "street, town, postcode" where sign-up stored the
        // street alone: the same address written out in full is not a move.
        // Only that exact expansion counts ("1 Main Road" -> "21 Main Road,
        // Leeds" is a move).
        const addressChanged = addressMoved(oldAddress, newAddress, matching.city, matching.postcode);
        const hasPin = typeof matching.latitude === "number" && typeof matching.longitude === "number";
        if (newAddress && (addressChanged || !hasPin)) {
          const pin = await resolveBusinessCoordinates({
            fromBrowser: cleanCoordinates(body.latitude, body.longitude, country),
            country,
            postcode: ukFullPostcode(newAddress) || (addressChanged ? "" : String(matching.postcode || "")),
          });
          if (pin) columns.matching_profile = { ...matching, latitude: pin.latitude, longitude: pin.longitude };
          else if (addressChanged && hasPin) columns.matching_profile = { ...matching, latitude: null, longitude: null };
        } else if (!newAddress && addressChanged && hasPin) {
          columns.matching_profile = { ...matching, latitude: null, longitude: null };
        }
      }
      if (googlePlaceAction.kind === "unlink") {
        // A keyed delete - `undefined` would not survive the jsonb write.
        delete merged.googlePlace;
      } else if (googlePlaceAction.kind === "link") {
        // Never throws; throttled to one Google call per 24h per business.
        merged.googlePlace = await resolveGooglePlaceRecord(baseExtra.googlePlace, googlePlaceAction.placeId);
      }
      columns.extra = merged;
    }

    const { error } = await admin.from("businesses").update(columns).eq("id", user.uid);
    if (error) throw new Error(error.message);

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    // publicErrorMessage: real copy passes, Postgres/PostgREST internals don't.
    const message = publicErrorMessage(error, t("account.businessProfileSaveFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
