import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { MAX_STORED_IMAGE_CHARS, isAllowedStoredImage } from "@/lib/businessImages";
import { maskIdentifier, type FieldErrors } from "@/lib/businessFields";
import { applyPlan, planBusinessStep } from "@/lib/businessOnboarding";
import { fillPinFromPostcode } from "@/lib/geocodeServer";
import { offeredCategories } from "@/lib/setupChecklist";
import { readLicence, regulatedCategoriesIn, needsPrescriber, validateLicence } from "@/lib/regulatedCategories";
import {
  detailsForOwner,
  instagramForForm,
  todayIso,
  validateDescription,
  validateDetails,
  validateExtras,
  validateHeard,
  validateInsurance,
} from "@/lib/setupSections";
import { hiddenReason, loadSetupSnapshot, publiclyVisible } from "@/lib/businessSetupServer";
import { profileToRow } from "@/lib/profileMapping";
import { creditReferrerOnce, type ReferralAdmin } from "@/lib/referralCredit";

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const SECTIONS = new Set(["photo", "details", "insurance", "licence", "extras", "heard", "where", "hours", "plan", "marketing", "dismiss"]);
const DISMISSIBLE = new Set(["team", "extras", "plan", "marketing", "heard", "discounts", "giftcards"]);

/**
 * The dashboard set-up checklist.
 *
 * GET   what the card needs: the business's checklist inputs (computed with
 *       the service role), whether the page is publicly visible, and the
 *       current answers for each short form - the Turkish tax number only
 *       MASKED (a sole trader's may be their T.C. kimlik number).
 * PATCH { section, data }: one short form. Validated by the shared rules in
 *       src/lib/setupSections.ts / regulatedCategories.ts /
 *       businessOnboarding.ts; field errors come back as codes. Never touches
 *       listing_status, trust_state or the country (Go live and admins do).
 *
 * Nothing sent here is logged.
 */
export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    const user = await requireServerRole(request, ["business"]);
    const snapshot = await loadSetupSnapshot(user.uid);
    if (!snapshot) return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });
    const { row, input } = snapshot;
    const extra = input.extra;
    const categories = offeredCategories({ ...input, services: input.services });
    return NextResponse.json({
      listingStatus: row.listing_status,
      trustState: row.trust_state,
      publiclyVisible: publiclyVisible(row),
      hiddenReason: hiddenReason(row),
      wentLiveAt: extra.wentLiveAt ?? null,
      pageHref: `/business/${encodeURIComponent(String(row.slug || row.id))}`,
      dismissed: snapshot.dismissed,
      checklistInput: {
        // The inputs describeChecklist reads - with private fields reduced to
        // what the rules need (never the tax number itself).
        matching: {
          country: input.matching.country, services: input.matching.services, deliveryModes: input.matching.deliveryModes,
          city: input.matching.city, localArea: input.matching.localArea, postcode: input.matching.postcode,
          serviceArea: input.matching.serviceArea, serviceRadiusKm: input.matching.serviceRadiusKm,
        },
        extra: {
          onboardingVersion: extra.onboardingVersion, signupCategories: extra.signupCategories, primaryCategory: extra.primaryCategory,
          whereConfirmedAt: extra.whereConfirmedAt, hoursConfirmedAt: extra.hoursConfirmedAt, hoursSkippedAt: extra.hoursSkippedAt,
          businessAddress: extra.businessAddress ?? "", businessAddressText: extra.businessAddress ?? "",
          businessKind: extra.businessKind, publishAddress: extra.publishAddress, description: extra.description ?? "", teamSize: extra.teamSize,
          legalStructure: extra.legalStructure, legalName: extra.legalName, registrationNumber: extra.registrationNumber,
          taxNumber: extra.taxNumber ? "set" : "", taxOffice: extra.taxOffice, mersis: extra.mersis, vatRegistered: extra.vatRegistered,
          vatNumber: extra.vatNumber, rightToTradeConfirmedAt: extra.rightToTradeConfirmedAt, authorizedRepresentative: extra.authorizedRepresentative,
          insuranceConfirmed: extra.insuranceConfirmed, policies: extra.policies, licence: extra.licence,
          extrasSavedAt: extra.extrasSavedAt, planReviewedAt: extra.planReviewedAt, heardAbout: extra.heardAbout, marketingAnsweredAt: extra.marketingAnsweredAt,
        },
        hours: input.hours,
        logo: input.logo ? "1" : "",
        headerImage: input.headerImage ? "1" : "",
        services: input.services,
        payoutsReady: input.payoutsReady,
        paymentMethods: input.paymentMethods,
        storeIncluded: input.storeIncluded,
        paidPlan: input.paidPlan,
        marketingAnswered: input.marketingAnswered,
      },
      values: {
        photo: { description: extra.description ?? "", headerImage: row.header_image ?? "", hasLogo: Boolean(row.logo) },
        details: detailsForOwner(extra, maskIdentifier),
        insurance: {
          insuranceConfirmed: extra.insuranceConfirmed === true,
          insuranceExpiresOn: extra.insuranceExpiresOn ?? "",
          cancellationPreset: record(extra.policies).cancellationPreset ?? (String(record(extra.policies).cancellation || "").trim() ? "custom" : ""),
          cancellationText: record(extra.policies).cancellation ?? "",
        },
        licence: { ...readLicence(extra.licence), categories: regulatedCategoriesIn(categories), needsPrescriber: needsPrescriber(categories) },
        extras: {
          instagram: instagramForForm(extra.socials),
          website: extra.website ?? "",
          languages: input.matching.languages ?? [],
          accessibility: input.matching.accessibility ?? [],
          paymentMethods: extra.paymentMethodsToday ?? [],
        },
        heard: { heardAbout: extra.heardAbout ?? "" },
      },
    });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("setup.loadFailed"), localeFromRequest(request)) }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`business-setup:${user.uid}`, 120, 60 * 60 * 1000);
    const body = record(await request.json().catch(() => null));
    const section = String(body.section || "");
    const data = record(body.data);
    if (!SECTIONS.has(section)) return NextResponse.json({ error: t("common.nothingToUpdate") }, { status: 400 });

    const admin = getSupabaseAdmin();
    const { data: row, error: readError } = await admin
      .from("businesses")
      .select("business_name, logo, header_image, hours, matching_profile, extra, settings")
      .eq("id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!row) return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });
    const extra = record(row.extra);
    const matching = record(row.matching_profile);
    const now = Date.now();
    const update: Record<string, unknown> = {};
    const fail = (errors: FieldErrors) => NextResponse.json({ error: t("onboarding.fixFields"), code: "invalid_fields", fields: errors }, { status: 400 });

    if (section === "photo") {
      const errors: FieldErrors = {};
      const description = validateDescription(data.description);
      if (!description.ok) errors.description = description.error;
      const header = typeof data.headerImage === "string" ? data.headerImage.trim().slice(0, 1000) : String(row.header_image || "");
      // r39: the same size rule as /api/account/business-profile - the form
      // resizes in the browser first, so anything over MAX_STORED_IMAGE_CHARS
      // did not come from it. Refused, never cut (a cut data URL is a broken
      // image that still matches the base64 pattern).
      const logo = typeof data.logo === "string" ? data.logo.trim() : null;
      if (logo && logo.length > MAX_STORED_IMAGE_CHARS) {
        return NextResponse.json({ error: t("account.imageTooLarge"), code: "image_too_large", field: "logo" }, { status: 400 });
      }
      // Security S1: https only for this business's own Blob uploads. A legacy
      // header re-sent unchanged is kept as it is, not refused.
      if (header && header.trim() !== String(row.header_image || "").trim() && !isAllowedStoredImage(header, user.uid)) errors.photo = "invalid_choice";
      if (logo && !isAllowedStoredImage(logo, user.uid)) errors.photo = "invalid_choice";
      if (!header && !logo && !row.logo) errors.photo = "required";
      if (Object.keys(errors).length > 0) return fail(errors);
      update.header_image = header || null;
      if (logo) update.logo = logo;
      update.extra = { ...extra, description: description.ok ? description.value : "" };
    } else if (section === "details") {
      const result = validateDetails(data, String(matching.country || "GB"), extra, now);
      if (!result.ok) return fail(result.errors);
      update.extra = { ...extra, ...result.extra };
    } else if (section === "insurance") {
      const result = validateInsurance(data, extra, todayIso(now), now);
      if (!result.ok) return fail(result.errors);
      update.extra = { ...extra, ...result.extra };
    } else if (section === "licence") {
      const categories = offeredCategories({ extra, matching, services: [] });
      const result = validateLicence(data, categories, extra.licence, now);
      if (!result.ok) return fail(result.errors as FieldErrors);
      update.extra = { ...extra, licence: result.value };
    } else if (section === "extras") {
      const result = validateExtras(data, extra, now);
      if (!result.ok) return fail(result.errors);
      update.extra = { ...extra, ...result.extra };
      update.matching_profile = { ...matching, ...result.matching };
    } else if (section === "heard") {
      const result = validateHeard(data, String(user.profile.referralCode || ""), now);
      if (!result.ok) return fail(result.errors);
      update.extra = { ...extra, ...result.extra };
      // A referral code is only taken when none is on record, and only for
      // an account that has not been credited yet.
      let referredBy = String(user.profile.referredByCode || "");
      if (result.referralCode && !referredBy) {
        const { data: rawProfile } = await admin.from("profiles").select("extra").eq("id", user.uid).maybeSingle();
        const profileExtra = record(rawProfile?.extra);
        await admin.from("profiles").update(profileToRow({ referredByCode: result.referralCode, referralRewardClaimed: false }, profileExtra)).eq("id", user.uid);
        referredBy = result.referralCode;
      }
      // Sign-up credits the referrer only on FIRST completion, which has
      // already happened for an owner on the dashboard - so a code entered
      // here was saved but never credited. Credit it now, exactly once
      // (creditReferrerOnce claims first, conditionally). Bookkeeping: never
      // fails the save.
      if (referredBy && user.profile.onboardingCompleted === true && user.profile.referralRewardClaimed !== true) {
        await creditReferrerOnce(admin as unknown as ReferralAdmin, user.uid, referredBy).catch(() => false);
      }
    } else if (section === "where" || section === "hours") {
      const result = planBusinessStep(section, data, false, user.uid, { business: row, profile: { country: matching.country }, now });
      if (!result.ok) return fail(result.errors);
      // r54 E17: a UK address with no pin from the browser gets its postcode's.
      if (section === "where") await fillPinFromPostcode(result.plan.matching, String(matching.country || ""));
      Object.assign(update, applyPlan(row, result.plan));
    } else if (section === "plan") {
      update.extra = { ...extra, planReviewedAt: now };
    } else if (section === "marketing") {
      // The choice itself is saved by /api/account/marketing-consent (with
      // its server timestamps); this only marks the item as answered.
      update.extra = { ...extra, marketingAnsweredAt: now };
    } else if (section === "dismiss") {
      const ids = (Array.isArray(data.ids) ? data.ids : []).map(String).filter((id) => DISMISSIBLE.has(id));
      const settings = record(row.settings);
      const current = Array.isArray(settings.dismissedSetupSteps) ? (settings.dismissedSetupSteps as unknown[]).map(String) : [];
      update.settings = { ...settings, dismissedSetupSteps: [...new Set([...current, ...ids])].slice(0, 20) };
    }

    const { error } = await admin.from("businesses").update(update).eq("id", user.uid);
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true, section });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("setup.saveFailed"), locale) }, { status: serverErrorStatus(error) });
  }
}
