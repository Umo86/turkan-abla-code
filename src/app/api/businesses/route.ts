import { NextResponse } from "next/server";
import { isOwnOfferImageUrl } from "@/lib/offerRules";
import { cancellationNoticeDays } from "@/lib/bookingRules";
import { chosenPrimaryCategory } from "@/lib/businessCategory";
import { effectiveStaffHours, ownerTakesAppointments } from "@/lib/bookableTeam";
import { resolveOwnerName } from "@/lib/ownerName";
import { currencyForCountry } from "@/lib/markets";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { canUseStore } from "@/lib/plans";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import type { BusinessMatchingProfile } from "@/lib/onboarding";
import { effectivePaymentMethodsForRow } from "@/lib/paymentMethods";
import { withOwnCardState } from "@/lib/businessStripeKeysServer";
import type { OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { normalisePostcodesInText } from "@/lib/postcode";
import { isPublishedBusinessRow, publicCoordinate, publicHiddenReason, publicMatchingProfile, publicPostcode } from "@/lib/publicDataSafety.mjs";
import { requireServerUser } from "@/lib/serverAuth";
import { googleRatingBadge } from "@/lib/googlePlaces";
import { hasActiveSearchBoost } from "@/lib/boostServer";
import { activePlacementsForListing, type ListingPlacement } from "@/lib/placementSlotsServer";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { customSearchCategories } from "@/lib/searchCategories";
import { OTHER_CATEGORY, cleanOtherCategory } from "@/lib/accountIdentity";
import { listImageUrl, parseListPage } from "@/lib/businessImages";
import { unreviewedRegulatedCategories } from "@/lib/regulatedCategories";
import { offeredCategories } from "@/lib/setupChecklist";

export const dynamic = "force-dynamic";

/**
 * The public marketplace listing, served from `public.businesses` with the
 * service role (RLS/grants bypassed - migration 0008 revoked anon SELECT on the
 * base table, so this route is the only public reader of the full row).
 *
 * The response shape is pinned by the Firestore-era consumers (/discover,
 * business/[id], FeaturedPartners): camelCase fields, prices in major units on
 * services, publish* flags already applied so private contact details never
 * leave the server.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BUSINESS_COLUMNS =
  "id, business_name, company_name, slug, business_phone, borough, header_image, logo, listing_status, trust_state, rating_sum, rating_count, hours, matching_profile, extra, payment_methods, stripe_connect_charges_enabled";

/** The list query leaves the (possibly base64) images out; the page fetches them. */
const LIST_COLUMNS = BUSINESS_COLUMNS.replace(", header_image, logo", "");

interface BusinessListingRow {
  id: string;
  business_name: string | null;
  company_name: string | null;
  slug: string | null;
  business_phone: string | null;
  borough: string | null;
  header_image: string | null;
  logo: string | null;
  listing_status: string;
  trust_state: string;
  rating_sum: number | null;
  rating_count: number | null;
  hours: unknown;
  matching_profile: unknown;
  extra: Record<string, unknown> | null;
  payment_methods?: string | null;
  stripe_connect_charges_enabled?: boolean | null;
  own_stripe_charges_enabled?: boolean | null;
}

function availabilityLabel(profile: BusinessMatchingProfile | null) {
  if (profile?.availability?.sameDay) return "Same-day appointments";
  if (profile?.availability?.weekends) return "Weekend appointments";
  if (profile?.availability?.evenings) return "Evening appointments";
  return "View available times";
}

function publicBusiness(row: BusinessListingRow, placement?: ListingPlacement) {
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  const matchingProfile =
    row.matching_profile && typeof row.matching_profile === "object"
      ? (row.matching_profile as BusinessMatchingProfile)
      : null;
  const services = Array.isArray(matchingProfile?.services) ? matchingProfile.services : [];
  const publicServiceCategories = [...new Set(services.map((service) => service.category).filter((category): category is string => typeof category === "string" && category.length > 0))];
  // Category placeholders (a sign-up category with no priced service yet)
  // keep the business findable under that category, but are not services:
  // never a "from £0" price, never counted.
  const pricedServices = services.filter((service) => service.placeholder !== true);
  const lowestPriceService = pricedServices.reduce<(typeof services)[number] | null>((lowest, service) => {
    if (typeof service.price !== "number" || service.price < 0) return lowest;
    return !lowest || service.price < lowest.price ? service : lowest;
  }, null);

  const publishAddress = extra.publishAddress === true;

  const ratingSum = typeof row.rating_sum === "number" ? row.rating_sum : 0;
  const ratingCount = typeof row.rating_count === "number" ? row.rating_count : 0;

  return {
    id: row.id,
    slug: row.slug || "",
    businessName: row.business_name || row.company_name || "Beauty Business",
    // The owner's chosen category, not the cheapest service's (QA H4).
    primaryCategory: chosenPrimaryCategory(extra),
    // The owner's own words when the type is "Other" - display only, never a
    // filter. Cleaned again on the way out: it is owner-typed text.
    otherCategory: chosenPrimaryCategory(extra) === OTHER_CATEGORY ? cleanOtherCategory(extra.otherCategory) : "",
    secondaryCategories: Array.isArray(extra.secondaryCategories) ? (extra.secondaryCategories as string[]) : [],
    serviceCategories: publicServiceCategories,
    customCategories: customSearchCategories(extra),
    // Higher-risk treatments whose licence details an admin has not reviewed
    // yet: the page shows a neutral "not yet checked" note for them. Only the
    // category NAMES leave the server - never the licence details themselves.
    licenceNotCheckedCategories: unreviewedRegulatedCategories(offeredCategories({ extra, matching: (matchingProfile ?? {}) as Record<string, unknown>, services: [] }), extra.licence),
    // Who the business serves (a business attribute, chosen at sign-up).
    audience: typeof (matchingProfile as Record<string, unknown> | null)?.audience === "string" ? String((matchingProfile as Record<string, unknown>).audience) : "",
    // The publish* flags are applied HERE, before anything leaves the server -
    // an unpublished address/phone/email must never be in the payload at all.
    // A postcode typed in lower case ("e8 3dl") is shown in its normal form.
    businessAddress: extra.publishAddress === true ? normalisePostcodesInText(String(extra.businessAddress || extra.serviceLocation || "")) : "",
    // Legacy free-text location: gated like the address it can contain.
    serviceLocation: publishAddress ? normalisePostcodesInText(String(extra.serviceLocation || "")) : "",
    borough: matchingProfile?.city || row.borough || "",
    area: matchingProfile?.localArea || String(extra.localArea || ""),
    // Only the outward/district part unless the address is published: the
    // full postcode pins the salon to a few houses (Discover showed "E1 6AN"
    // for a business that unticked "show my address").
    postcode: publicPostcode(matchingProfile?.postcode || String(extra.postcode || ""), publishAddress),
    headerImage: row.header_image || "",
    logo: row.logo || "",
    description: String(extra.description || ""),
    phone: extra.publishPhone === true ? String(row.business_phone || extra.phone || "") : "",
    email: extra.publishEmail === true ? String(extra.businessEmail || "") : "",
    // What the business wrote FOR customers (QA M3): the cancellation policy
    // the booking dialog asks them to accept, its deposit terms, and its
    // qualifications summary. Plain text; the page renders it as text.
    policies: {
      cancellation: String((extra.policies as Record<string, unknown> | undefined)?.cancellation || "").slice(0, 2000),
      deposit: String((extra.policies as Record<string, unknown> | undefined)?.deposit || "").slice(0, 2000),
      // A preset chosen in the dashboard checklist (its text is "" then): only
      // the id leaves the server; the page words it in the reader's language.
      cancellationPreset: ["24h", "48h", "free"].includes(String((extra.policies as Record<string, unknown> | undefined)?.cancellationPreset)) ? String((extra.policies as Record<string, unknown>).cancellationPreset) : "",
    },
    qualificationsSummary: String(extra.qualificationsSummary || "").slice(0, 1000),
    // The notice period for moving or cancelling, in days (0 = none), so the
    // customer is told up front rather than after picking a slot (QA M4).
    // N1: the same number the server enforces (profile setting or set-up preset).
    noticeDays: cancellationNoticeDays(extra),
    website: String(extra.website || ""),
    hours: Array.isArray(row.hours) ? row.hours : [],
    socials: Array.isArray(extra.socials) ? extra.socials : [],
    offPeakDiscounts: Array.isArray(extra.offPeakDiscounts) ? (extra.offPeakDiscounts as OffPeakDiscountRule[]) : [],
    // Exact only when the address is published; otherwise ~1 km (map pin in
    // the right district, distance sort still works).
    latitude: publicCoordinate(typeof matchingProfile?.latitude === "number" ? matchingProfile.latitude : extra.latitude, publishAddress),
    longitude: publicCoordinate(typeof matchingProfile?.longitude === "number" ? matchingProfile.longitude : extra.longitude, publishAddress),
    ratingSum,
    ratingCount,
    rating: ratingCount > 0 ? ratingSum / ratingCount : 0,
    // Server-derived badge, never the raw jsonb: googleRatingBadge applies
    // the one display rule (platform reviews win; stale snapshots hide).
    googleRating: googleRatingBadge(extra, ratingCount),
    country: matchingProfile?.country || "GB",
    // How customers can pay RIGHT NOW (src/lib/paymentMethods.ts): the
    // owner's choice, limited by the country and by whether the business's
    // own Stripe account can take charges. Two booleans only - never the
    // account id or its state.
    paymentMethods: (() => {
      const methods = effectivePaymentMethodsForRow(row);
      return { cash: methods.cash, card: methods.card };
    })(),
    city: matchingProfile?.city || row.borough || "",
    // Whitelisted, with postcode/coordinates under the same publish rule.
    matchingProfile: publicMatchingProfile(matchingProfile, publishAddress) as BusinessMatchingProfile | null,
    trustState: row.trust_state || "contact_pending",
    verified: row.trust_state === "verified",
    currency: lowestPriceService?.currency || matchingProfile?.currency || currencyForCountry(matchingProfile?.country),
    startingPriceMinor: lowestPriceService ? Math.round(lowestPriceService.price * 100) : null,
    startingServiceName: lowestPriceService?.name || "",
    serviceCount: pricedServices.length,
    deliveryModes: matchingProfile?.deliveryModes || [],
    nextAvailabilityLabel: availabilityLabel(matchingProfile),
    // Paid promotion. Exposed so listings can label it as promoted, which is
    // required wherever payment influences ranking.
    isPromoted: hasActiveSearchBoost(extra) || Boolean(placement?.homepage) || Boolean(placement?.category),
    promotedSince: Number((extra.searchBoost as { startedAt?: number } | undefined)?.startedAt || 0),
    // Capped placement slots (placement_slots, 0020), sold separately from the
    // search subscription. `promotedCategory` is empty unless a category slot is
    // live, so a category-filtered view can rank its buyer first without
    // affecting other categories.
    homepagePlacement: Boolean(placement?.homepage),
    promotedCategory: placement?.category?.name ?? "",
  };
}

/**
 * The shareable booking link uses a human-readable slug (business name), not
 * the raw row id. Try a direct id lookup first (fast path, also keeps old
 * raw-id links working), then the slug column, then `extra.slugAliases` -
 * older slugs replaced by a cleaner one live on as aliases, so previously
 * printed QR codes and shared links keep working.
 */
/**
 * r58 round 5 (G1/G3): own_stripe_charges_enabled is never selected - it
 * comes from the business's USABLE own keys (withOwnCardState), so this route
 * works before migration 0069 and never advertises a card route this server
 * cannot charge.
 */
async function resolveBusinessRow(id: string): Promise<BusinessListingRow | null> {
  const row = await findBusinessRow(id);
  return row ? (await withOwnCardState([row]))[0] : null;
}

async function findBusinessRow(id: string): Promise<BusinessListingRow | null> {
  const admin = getSupabaseAdmin();

  if (UUID_RE.test(id)) {
    const { data, error } = await admin.from("businesses").select(BUSINESS_COLUMNS).eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return data as BusinessListingRow;
  }

  const { data: bySlug, error: slugError } = await admin
    .from("businesses").select(BUSINESS_COLUMNS).eq("slug", id).limit(1).maybeSingle();
  if (slugError) throw new Error(slugError.message);
  if (bySlug) return bySlug as BusinessListingRow;

  const { data: byAlias, error: aliasError } = await admin
    .from("businesses").select(BUSINESS_COLUMNS)
    .contains("extra->slugAliases", JSON.stringify([id]))
    .limit(1).maybeSingle();
  if (aliasError) throw new Error(aliasError.message);
  return (byAlias as BusinessListingRow | null) ?? null;
}

/** Maps a `public.services` row to the camelCase shape the booking UIs use. */
function publicService(row: Record<string, unknown>) {
  const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
  const priceMinor = Number(row.price_minor || 0);
  const durationMinutes = Number(row.duration_minutes || 0);
  return {
    ...extra,
    id: row.id,
    name: row.name,
    category: row.category || "",
    durationMinutes,
    duration: durationMinutes,
    priceMinor,
    price: priceMinor / 100,
    currency: row.currency || "GBP",
    deliveryModes: Array.isArray(row.delivery_modes) ? row.delivery_modes : [],
    leadTimeHours: Number(row.lead_time_hours || 0),
    staffIds: Array.isArray(row.staff_ids) ? (row.staff_ids as string[]) : [],
    active: row.active === true,
  };
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const id = new URL(request.url).searchParams.get("id");
    const admin = getSupabaseAdmin();

    if (id) {
      const row = await resolveBusinessRow(id);
      // The OWNER may preview their own page before it is live. They used to get the
      // same "business not found" 404 as everyone else, from the very links
      // the dashboard tells them to share. Never for anyone else.
      let preview = false;
      if (row && !isPublishedBusinessRow(row) && request.headers.get("authorization")) {
        const viewer = await requireServerUser(request).catch(() => null);
        preview = Boolean(viewer && viewer.uid === row.id && viewer.role === "business");
      }
      if (!row || (!isPublishedBusinessRow(row) && !preview)) {
        return NextResponse.json({ error: t("common.businessNotFound") }, { status: 404 });
      }
      const businessId = row.id;
      // r28: one business's answer reached 2.4 MB. Logos (and header images)
      // are stored inline as base64 data: URLs (up to 2 MB each, see
      // /api/account/business-profile), and the logo went out up to THREE
      // times: as business.logo, and again as the avatar of the owner entry
      // and of the solo "Any available professional" entry. Those avatar
      // copies now point at the logo's own URL (/api/businesses/<id>/logo,
      // which serves the bytes with caching) - for a published business,
      // which is the only kind that route serves; an owner previewing an
      // unpublished page keeps the inline copy.
      const logoForAvatar = isPublishedBusinessRow(row) ? listImageUrl(row.logo, businessId, "logo") : row.logo || "";

      // Today onwards only: past leave cannot affect a bookable date, and the
      // booking window is 14 days, so there is no reason to ship history.
      const todayStr = new Date().toISOString().slice(0, 10);
      const [staffRes, serviceRes, productRes, shippingRes, timeOffRes, ownerRes, settingsRes] = await Promise.all([
        admin.from("profiles").select("id, display_name, avatar, extra").eq("role", "staff").eq("extra->>businessId", businessId),
        admin.from("services").select("*").eq("business_id", businessId).eq("active", true),
        admin.from("products").select("*").eq("business_id", businessId).eq("active", true),
        admin.from("shipping_settings").select("*").eq("business_id", businessId).maybeSingle(),
        admin.from("staff_time_off").select("staff_id, start_date, end_date").eq("business_id", businessId).gte("end_date", todayStr),
        // The owner as a bookable person (QA H1): first name only, and their
        // "I take appointments myself" setting. Neither leaves the server raw.
        admin.from("profiles").select("display_name, avatar, extra").eq("id", businessId).maybeSingle(),
        admin.from("businesses").select("settings").eq("id", businessId).maybeSingle(),
      ]);
      for (const res of [staffRes, serviceRes, productRes, shippingRes]) {
        if (res.error) throw new Error(res.error.message);
      }
      // A missing staff_time_off table (migration 0016 not yet applied) must
      // not take the whole public profile down - the salon simply shows no
      // leave until it is applied.
      if (timeOffRes.error) console.warn("staff time off unavailable:", timeOffRes.error.message);

      // DATES ONLY. The kind ("sick") and the note are personal to the staff
      // member and never leave the dashboard - customers only need to know a
      // day is unavailable, not why.
      const timeOffFor = (staffId: string) =>
        (timeOffRes.data ?? [])
          .filter((entry) => String(entry.staff_id) === staffId)
          .map((entry) => ({ startDate: String(entry.start_date), endDate: String(entry.end_date) }));

      const centralServices = (serviceRes.data ?? []).map((serviceRow) => publicService(serviceRow as Record<string, unknown>));
      const servicesForStaff = (staffId: string) =>
        centralServices.filter((service) => !Array.isArray(service.staffIds) || service.staffIds.length === 0 || service.staffIds.includes(staffId));

      const listedStaff = (staffRes.data ?? []).map((staffRow) => {
        const staffExtra = (staffRow.extra && typeof staffRow.extra === "object" ? staffRow.extra : {}) as Record<string, unknown>;
        const assigned = servicesForStaff(staffRow.id as string);
        return {
          id: staffRow.id as string,
          name: (staffRow.display_name as string) || `${staffExtra.firstName || ""} ${staffExtra.lastName || ""}`.trim() || "Staff",
          role: (staffExtra.roleTitle as string) || "Staff",
          avatar: (staffRow.avatar as string) || "",
          hideFromProfile: staffExtra.hideFromProfile === true,
          services: assigned.length > 0 ? assigned : (Array.isArray(staffExtra.services) ? staffExtra.services : []),
          // [] = "Same as business hours" (the dialog then uses the
          // business's), so later changes to the business hours reach them.
          hours: effectiveStaffHours(staffExtra) ?? [],
          timeOff: timeOffFor(staffRow.id as string),
        };
      });

      // The owner stays bookable once staff join, unless they turned off
      // "I take appointments myself" (QA H1, owner decision).
      const ownerRow = (ownerRes.data ?? null) as Record<string, unknown> | null;
      const ownerExtra = (ownerRow?.extra && typeof ownerRow.extra === "object" ? ownerRow.extra : {}) as Record<string, unknown>;
      const businessExtra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
      const ownerFirstName = resolveOwnerName({
        savedFirst: businessExtra.ownerFirstName,
        savedLast: businessExtra.ownerLastName,
        signupFirst: ownerExtra.firstName,
        signupLast: ownerExtra.lastName,
        displayName: ownerRow?.display_name,
      }).firstName;
      const ownerServices = servicesForStaff(businessId);
      const ownerEntry =
        listedStaff.length > 0 && ownerServices.length > 0 && ownerTakesAppointments((settingsRes.data as Record<string, unknown> | null)?.settings as Record<string, unknown> | null)
          ? [{
              id: businessId,
              name: ownerFirstName || String(row.business_name || "").slice(0, 60) || "Owner",
              // Display default; the page translates this exact string.
              role: "Owner",
              avatar: (ownerRow?.avatar as string) || logoForAvatar,
              hideFromProfile: false,
              services: ownerServices,
              hours: [],
              timeOff: timeOffFor(businessId),
            }]
          : [];

      // A solo business with no staff records still needs a bookable "team"
      // entry carrying the central catalogue.
      const staff = listedStaff.length > 0 || centralServices.length === 0 ? [...ownerEntry, ...listedStaff] : [{
        id: businessId,
        // Display defaults; the page translates these two exact strings.
        name: "Any available professional",
        role: "Business team",
        avatar: logoForAvatar,
        hideFromProfile: false,
        services: centralServices,
        hours: Array.isArray(row.hours) ? row.hours : [],
        // A solo operator books leave against their own uid, which is the
        // business id - so their holidays close the diary here too.
        timeOff: timeOffFor(businessId),
      }];

      const products = (productRes.data ?? []).map((productRow) => {
        const data = productRow as Record<string, unknown>;
        const priceMinor = Number(data.price_minor || 0);
        // Same validity rule as rowToProduct: an offer only counts while it
        // genuinely undercuts the list price.
        const productExtra = (data.extra && typeof data.extra === "object" ? data.extra : {}) as Record<string, unknown>;
        const offerPriceMinor = Math.max(0, Math.round(Number(productExtra.offerPriceMinor) || 0));
        const isOnOffer = productExtra.isOnOffer === true && offerPriceMinor > 0 && offerPriceMinor < priceMinor;
        // Only the business's own uploads are shown publicly (M6).
        const ownImages = Array.isArray(data.images) ? (data.images as unknown[]).filter((url): url is string => isOwnOfferImageUrl(url, businessId)) : [];
        return {
          id: data.id,
          name: data.name,
          description: data.description || "",
          sku: data.sku || "",
          price: priceMinor / 100,
          priceMinor,
          currency: data.currency || "GBP",
          quantity: data.kind === "gift_card" ? 999999 : Math.max(0, Number(data.stock || 0) - Number(data.stock_reserved || 0)),
          image: ownImages[0] || "",
          images: ownImages,
          isGiftCard: data.kind === "gift_card",
          kind: data.kind,
          isOnOffer,
          offerPrice: (isOnOffer ? offerPriceMinor : priceMinor) / 100,
          fulfillmentModes: data.fulfillment_modes || [],
        };
      });

      // Consumers expect the camelCase shape the Firestore settings doc had.
      const shippingRow = shippingRes.data as Record<string, unknown> | null;
      const shippingSettings = shippingRow
        ? {
            businessId,
            currency: shippingRow.currency || "GBP",
            collectionEnabled: shippingRow.collection_enabled === true,
            shippingEnabled: shippingRow.shipping_enabled === true,
            supportedCountries: Array.isArray(shippingRow.supported_countries) ? shippingRow.supported_countries : [],
            flatRateMinor: Number(shippingRow.flat_rate_minor || 0),
            freeShippingThresholdMinor:
              shippingRow.free_shipping_threshold_minor === null || shippingRow.free_shipping_threshold_minor === undefined
                ? null
                : Number(shippingRow.free_shipping_threshold_minor),
          }
        : null;

      // The shop is a paid feature, so a Free salon's products never reach the
      // public profile at all. Suppressed here rather than in the page, so a
      // direct call to this API cannot enumerate them either - and so a
      // business that lapses to Free has its shop disappear from the site
      // without anything needing to be deleted.
      const plan = await resolveBusinessPlan(businessId);
      const visibleProducts = canUseStore(plan) ? products : [];

      const placement = (await activePlacementsForListing()).get(businessId);
      return NextResponse.json(
        {
          business: {
            ...publicBusiness(row, placement),
            // r39: the logo and header image by URL, never inline. A logo
            // stored as a 1.2 MB data: URL went into the page HTML twice
            // (this payload, server-rendered, and the share-image tag).
            // /api/businesses/<id>/logo serves the bytes with caching; only
            // the owner's preview of an unpublished page (which that route
            // does not serve) keeps the inline copy.
            ...(preview ? {} : { logo: listImageUrl(row.logo, businessId, "logo"), headerImage: listImageUrl(row.header_image, businessId, "header") }),
            staff,
            products: visibleProducts,
            shippingSettings,
          },
          // The real reason, so the owner is not told to finish an onboarding
          // they finished (QA H8).
          ...(preview
            ? {
                preview: true,
                previewReason:
                  publicHiddenReason(row) === "test"
                    ? "testRecord"
                    : // Not live: the dashboard checklist / Go live.
                      "onboarding",
              }
            : {}),
        },
        // r34: an anonymous read of a published business is the same for
        // everyone, so the CDN may hold it briefly (as the list does). Any
        // request that carried a token - and every owner preview - stays private.
        preview || request.headers.get("authorization")
          ? { headers: { "Cache-Control": "private, no-store" } }
          : { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=120" } }
      );
    }

    // Paged (?limit=&offset=, default 100, max 200) AFTER the ranking below,
    // so the paid order is the same on every page.
    const { limit, offset } = parseListPage(new URL(request.url).searchParams);
    const { data: rows, error } = await admin
      .from("businesses")
      .select(LIST_COLUMNS)
      .eq("listing_status", "published")
      // A total order, so the page boundaries are the same on every request
      // (the paid-placement sort below is stable and keeps this as tiebreak).
      .order("id", { ascending: true });
    if (error) throw new Error(error.message);

    // ONE placements query for the whole listing - each row folds in its own
    // live slots (homepagePlacement / promotedCategory / isPromoted).
    const placementMap = await activePlacementsForListing();
    const businesses = (await withOwnCardState(((rows ?? []) as unknown as BusinessListingRow[]).filter((row) => isPublishedBusinessRow(row))))
      .map((row) => publicBusiness({ ...row, logo: null, header_image: null }, placementMap.get(row.id)));

    // Businesses paying for priority placement rank first, most recently
    // purchased on top; everything else keeps its existing relative order.
    // A homepage slot outranks a search-boost subscription because it is the
    // more expensive, more specific purchase.
    businesses.sort((a, b) => {
      if (a.homepagePlacement !== b.homepagePlacement) return a.homepagePlacement ? -1 : 1;
      if (a.isPromoted !== b.isPromoted) return a.isPromoted ? -1 : 1;
      if (a.isPromoted && b.isPromoted) return b.promotedSince - a.promotedSince;
      return 0;
    });

    const total = businesses.length;
    const page = businesses.slice(offset, offset + limit);
    // Images for this page only, and never inline: a data: URL becomes the
    // /api/businesses/<id>/logo URL that serves it.
    if (page.length > 0) {
      const { data: imageRows, error: imageError } = await admin
        .from("businesses")
        .select("id, logo, header_image")
        .in("id", page.map((business) => business.id));
      if (imageError) throw new Error(imageError.message);
      const images = new Map((imageRows ?? []).map((row) => [String(row.id), row]));
      for (const business of page) {
        const image = images.get(business.id);
        business.logo = listImageUrl(image?.logo, business.id, "logo");
        business.headerImage = listImageUrl(image?.header_image, business.id, "header");
      }
    }

    return NextResponse.json(
      { businesses: page, total, limit, offset, hasMore: offset + page.length < total },
      { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=120" } },
    );
  } catch (error: unknown) {
    console.error("public businesses error:", error);
    return NextResponse.json(
      { error: t("businesses.temporarilyUnavailable"), retryable: true },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } },
    );
  }
}
