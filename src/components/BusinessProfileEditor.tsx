"use client";

import { AVAILABLE_HEADER_IMAGES } from "@/lib/businessCovers";
import { useState, useEffect } from "react";
import { useBusinessContext } from "@/context/BusinessContext";
import Monogram from "@/components/Monogram";
import { createClient } from "@/utils/supabase/client";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { Upload } from "lucide-react";
import { Plus, Trash2, Image as ImageIcon, Zap, Star } from "lucide-react";
import { downscaleImage } from "@/lib/imageResize";
import GoogleBusinessLookup, { type GoogleBusinessDetails } from "@/components/GoogleBusinessLookup";
import { DAY_NAMES, type OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { peopleMessages } from "@/lib/i18n/messages/people";
// weekday.short.* is owned by the booking namespace, so the three-letter day
// chips here read the same words as the diary and the public profile.
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { useCategoryLabel } from "@/hooks/useCategoryLabel";
import FieldError from "@/components/FieldError";
import { OTHER_CATEGORY, OTHER_CATEGORY_MAX, cleanOtherCategory } from "@/lib/accountIdentity";
import { takesOnlinePayments } from "@/lib/markets";
import { cancellationNoticeDays } from "@/lib/bookingRules";
import { geocodeAddressInBrowser } from "@/lib/geocodeClient";
import { CUSTOM_SOCIAL_PLATFORM, SOCIAL_PLATFORM_RULES, normalizeSocialLink } from "@/lib/socialLinks";
import { hoursProblems } from "@/lib/hoursValidation";
import { cleanWebsite, isBlankRequiredText } from "@/lib/businessFields";

const messages = mergeMessages(mergeMessages(commonMessages, peopleMessages), bookingMessages);

// The cover photos are shared with the dashboard checklist's photo form.

/**
 * Platform names are STORED in `profile.socials[].platform`, and "Custom..." is
 * compared with equality to switch on the free-text field - so the values stay
 * English and only the "Custom…" option carries a translated label.
 */
const POPULAR_SOCIALS = ["Instagram", "Facebook", "TikTok", "Twitter", "LinkedIn", "Custom..."];
const CUSTOM_SOCIAL = "Custom...";

type WeekdayShortKey =
  | "weekday.short.mon"
  | "weekday.short.tue"
  | "weekday.short.wed"
  | "weekday.short.thu"
  | "weekday.short.fri"
  | "weekday.short.sat"
  | "weekday.short.sun";

type WeekdayLongKey =
  | "weekday.long.monday"
  | "weekday.long.tuesday"
  | "weekday.long.wednesday"
  | "weekday.long.thursday"
  | "weekday.long.friday"
  | "weekday.long.saturday"
  | "weekday.long.sunday";

/**
 * The English weekday names in `hours[].day` and `offPeakDiscounts[].days` are
 * availability lookup keys - the booking engine matches them byte for byte.
 * These maps translate the LABEL only.
 */
const WEEKDAY_SHORT_KEYS: Record<string, WeekdayShortKey> = {
  Monday: "weekday.short.mon",
  Tuesday: "weekday.short.tue",
  Wednesday: "weekday.short.wed",
  Thursday: "weekday.short.thu",
  Friday: "weekday.short.fri",
  Saturday: "weekday.short.sat",
  Sunday: "weekday.short.sun",
};

const WEEKDAY_LONG_KEYS: Record<string, WeekdayLongKey> = {
  Monday: "weekday.long.monday",
  Tuesday: "weekday.long.tuesday",
  Wednesday: "weekday.long.wednesday",
  Thursday: "weekday.long.thursday",
  Friday: "weekday.long.friday",
  Saturday: "weekday.long.saturday",
  Sunday: "weekday.long.sunday",
};

export default function BusinessProfileEditor() {
  const { businessName, setBusinessName, publicProfile: profile, setPublicProfile: setProfile, ownerInfo, setOwnerInfo, globalCategories, setGlobalCategories, rescheduleDaysAllowed, setRescheduleDaysAllowed, defaultDepositTerms, setDefaultDepositTerms, country } = useBusinessContext();
  const t = useT(messages);
  const categoryLabel = useCategoryLabel();

  const [isSaved, setIsSaved] = useState(false);
  // Replaces the native alert() on a failed save.
  const [saveError, setSaveError] = useState("");
  const [otherCategoryError, setOtherCategoryError] = useState("");
  const [socialErrors, setSocialErrors] = useState<Record<number, string>>({});
  // Phone / website refused by the server (or the shared website rule here).
  const [contactErrors, setContactErrors] = useState<{ phone?: string; website?: string }>({});
  // Shown as soon as a row is wrong (and on save), so a reversed range is
  // seen before pressing Save.
  const [showHoursErrors, setShowHoursErrors] = useState(false);
  const [logoError, setLogoError] = useState("");
  // Map pin (r54 E17): geocode the address in the browser when it changed
  // in this visit, or when the business has no pin yet.
  const [hasPin, setHasPin] = useState(true);
  const [addressAtLoad, setAddressAtLoad] = useState<string | null>(null);
  useEffect(() => {
    if (addressAtLoad === null && profile.address) setAddressAtLoad(profile.address);
  }, [addressAtLoad, profile.address]);
  // Did the owner change the notice field in this visit? (r54 E8)
  const [noticeTouched, setNoticeTouched] = useState(false);
  const [referralCode, setReferralCode] = useState("");
  const [referralsCount, setReferralsCount] = useState(0);
  // Google listing link. `null` = untouched this session (PATCH omits the
  // key); "" = unlink; an id = link. The snapshot is display-only here - the
  // server owns the numbers.
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);
  const [googleSnapshot, setGoogleSnapshot] = useState<Record<string, unknown> | null>(null);

  // Load persisted policy settings on mount. Both reads are covered by RLS:
  // "businesses owner read" and "profiles self read" (SELECT only - writes go
  // through the service-role route below).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data: authData } = await supabase.auth.getUser();
        const uid = authData.user?.id;
        if (!uid || cancelled) return;
        const [{ data: business }, { data: me }] = await Promise.all([
          supabase.from("businesses").select("extra, matching_profile").eq("id", uid).maybeSingle(),
          supabase.from("profiles").select("extra").eq("id", uid).maybeSingle(),
        ]);
        if (cancelled) return;
        const bizExtra = (business?.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
        const bizMatching = (business?.matching_profile && typeof business.matching_profile === "object" ? business.matching_profile : {}) as Record<string, unknown>;
        setHasPin(typeof bizMatching.latitude === "number" && typeof bizMatching.longitude === "number");
        const profExtra = (me?.extra && typeof me.extra === "object" ? me.extra : {}) as Record<string, unknown>;
        // The number the server enforces (set-up preset or this field,
        // whichever the owner chose last) - r54 E8.
        setRescheduleDaysAllowed(cancellationNoticeDays(bizExtra));
        if (typeof bizExtra.defaultDepositTerms === "string") setDefaultDepositTerms(bizExtra.defaultDepositTerms);
        if (typeof profExtra.referralCode === "string") setReferralCode(profExtra.referralCode);
        if (profExtra.referralsCount) setReferralsCount(Number(profExtra.referralsCount) || 0);
      } catch (err) {
        console.error("Failed to load policy settings:", err);
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Opportunistic Google-rating refresh: the endpoint takes no input, reads
  // the stored place link, and re-fetches only when the snapshot is older
  // than a day. Owner visits are what keep the badge inside Google's 30-day
  // display window - no cron needed. Best-effort: a failure just means the
  // linked line stays hidden this visit.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token || cancelled) return;
        const response = await fetch("/api/account/google-rating", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
        });
        if (!response.ok || cancelled) return;
        const result = await response.json();
        if (!cancelled && result?.googlePlace && typeof result.googlePlace === "object") {
          setGoogleSnapshot(result.googlePlace as Record<string, unknown>);
        }
      } catch {
        // Silent - the link UI is progressive enhancement.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Prefill from a selected Google listing - same non-empty-wins rule as the
  // onboarding wizard: a partial Google record never blanks a typed value.
  const applyFromGoogle = (details: GoogleBusinessDetails) => {
    if (details.name) setBusinessName(details.name);
    setProfile({
      ...profile,
      ...(details.phone ? { phone: details.phone } : {}),
      ...(details.website ? { website: details.website } : {}),
      ...(details.formattedAddress ? { address: details.formattedAddress } : {}),
      ...(details.hours
        ? { hours: details.hours.map((h) => ({ day: h.day, open: h.open, close: h.close, isClosed: h.isClosed === true })) }
        : {}),
    });
    if (details.placeId) {
      setGooglePlaceId(details.placeId);
      setGoogleSnapshot({ placeId: details.placeId });
    }
  };

  const [businessNameError, setBusinessNameError] = useState("");

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError("");
    // r28: the business name is required; blank, it used to save with a 200.
    if (isBlankRequiredText(businessName, true)) {
      setBusinessNameError(t("bizProfile.error.businessName"));
      document.getElementById("biz-businessname-1")?.focus();
      return;
    }
    setBusinessNameError("");
    if (profile.primaryCategory === OTHER_CATEGORY && !cleanOtherCategory(profile.otherCategory)) {
      setOtherCategoryError(t("bizProfile.error.otherCategory"));
      document.getElementById("biz-other-category")?.focus();
      return;
    }
    // Opening hours: closing after opening on every open day (QA H2). The
    // rows already show their own errors; this stops the save and goes there.
    const hoursIssue = hoursProblems(profile.hours, "isClosed")[0];
    if (hoursIssue) {
      setShowHoursErrors(true);
      document.getElementById(`biz-hours-${hoursIssue.day}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    // Social links: a handle becomes the platform's profile URL; anything that
    // cannot be made into one is a field error, never a silent "" (QA C3).
    const socialMessage = (platform: string) =>
      platform === CUSTOM_SOCIAL_PLATFORM || !SOCIAL_PLATFORM_RULES[platform]
        ? t("bizProfile.socials.invalidCustom")
        : SOCIAL_PLATFORM_RULES[platform].handle
          ? t("bizProfile.socials.invalid", { platform })
          : t("bizProfile.socials.linkedinUrl");
    const nextSocialErrors: Record<number, string> = {};
    const normalizedSocials = (profile.socials || []).map((social, idx) => {
      const result = normalizeSocialLink(social.platform, social.url);
      if (!result.ok) { nextSocialErrors[idx] = socialMessage(social.platform); return social; }
      return { ...social, url: result.url };
    });
    setSocialErrors(nextSocialErrors);
    if (Object.keys(nextSocialErrors).length > 0) {
      document.getElementById(`biz-social-url-${Object.keys(nextSocialErrors)[0]}`)?.focus();
      return;
    }
    // Website: the same rule the server runs (businessFields.cleanWebsite).
    setContactErrors({});
    if (!cleanWebsite(profile.website || "").ok) {
      setContactErrors({ website: t("bizProfile.error.websiteInvalid") });
      document.getElementById("biz-website-3")?.focus();
      return;
    }
    // Show the saved form back (e.g. "@salon" -> https://www.instagram.com/salon/).
    setProfile((current) => ({ ...current, socials: normalizedSocials }));
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error(t("bizProfile.error.signInAgain"));
      const address = String(profile.address || "").trim();
      const pin = address && (!hasPin || address !== String(addressAtLoad || "").trim())
        ? await geocodeAddressInBrowser({ addressLine: address, country })
        : null;
      const response = await fetch("/api/account/business-profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(await getAppCheckHeader().catch(() => ({}))),
        },
        body: JSON.stringify({
          businessName,
          businessAddress: profile.address,
          ...(pin ? { latitude: pin.latitude, longitude: pin.longitude } : {}),
          primaryCategory: profile.primaryCategory,
          ...(profile.primaryCategory === OTHER_CATEGORY ? { otherCategory: profile.otherCategory || "" } : {}),
          secondaryCategories: profile.secondaryCategories,
          description: profile.description,
          headerImage: profile.headerImage,
          logo: profile.logo || "",
          phone: profile.phone || "",
          website: profile.website || "",
          hours: profile.hours || [],
          socials: normalizedSocials,
          offPeakDiscounts: profile.offPeakDiscounts || [],
          ownerFirstName: ownerInfo.firstName,
          ownerLastName: ownerInfo.lastName,
          ownerMobile: ownerInfo.mobile,
          // Only when the owner changed it here: a save for any other reason
          // must not overwrite the set-up choice (r54 E8).
          ...(noticeTouched ? { rescheduleDaysAllowed } : {}),
          defaultDepositTerms,
          // Only when the owner linked or unlinked THIS session - PATCH
          // semantics keep an omitted key untouched.
          ...(googlePlaceId !== null ? { googlePlaceId } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok && result && typeof result.fields === "object" && result.fields) {
        // One error shape for every field refusal (`fields`: key -> code):
        // show each on its own field, not only as the line at the top.
        const keys = Object.keys(result.fields as Record<string, string>);
        if (keys.includes("businessName")) {
          setBusinessNameError(t("bizProfile.error.businessName"));
          document.getElementById("biz-businessname-1")?.focus();
        }
        const contact: { phone?: string; website?: string } = {};
        if (keys.includes("phone")) contact.phone = t("bizProfile.error.phoneInvalid");
        if (keys.includes("website")) contact.website = t("bizProfile.error.websiteInvalid");
        setContactErrors(contact);
        if (keys.some((key) => key.startsWith("hours."))) setShowHoursErrors(true);
        const socialIdx = keys.filter((key) => key.startsWith("socials.")).map((key) => Number(key.slice(8))).filter(Number.isInteger);
        if (socialIdx.length > 0) setSocialErrors(Object.fromEntries(socialIdx.map((idx) => [idx, socialMessage(normalizedSocials[idx]?.platform ?? "")])));
        const first = contact.phone ? "biz-publicphone-2" : contact.website ? "biz-website-3" : socialIdx.length > 0 ? `biz-social-url-${socialIdx[0]}` : "";
        if (first) document.getElementById(first)?.focus();
        else { const day = keys.find((key) => key.startsWith("hours."))?.slice(6); if (day) document.getElementById(`biz-hours-${day}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }
      }
      if (!response.ok) throw new Error(result.error || t("bizProfile.error.saveFailed"));
      setAddressAtLoad(address);
      if (pin) setHasPin(true);
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
    } catch(err) {
      console.error(err);
      setSaveError(err instanceof Error ? err.message : t("bizProfile.error.saveFailed"));
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // r39: resized in the browser first (512px JPEG, ~30-80 KB) - a raw
    // photo used to be stored inline and copied into every page.
    setLogoError("");
    // Nothing has been saved yet: say what is wrong with the FILE (r54 E19),
    // not "we couldn't save your business profile".
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setLogoError(t("bizProfile.error.logoNotImage"));
      return;
    }
    void downscaleImage(file, 512)
      .then((dataUrl) => setProfile((current) => ({ ...current, logo: dataUrl })))
      .catch(() => setLogoError(t("bizProfile.error.logoNotImage")));
  };

  const addSocial = () => {
    setProfile({...profile, socials: [...profile.socials, { platform: "Instagram", url: "", isCustom: false, customName: "" }]});
  };

  const updateSocial = (index: number, field: string, value: string) => {
    const newSocials = [...profile.socials];
    if (field === "platform") {
      newSocials[index].platform = value;
      newSocials[index].isCustom = value === CUSTOM_SOCIAL;
    } else {
      (newSocials[index] as any)[field] = value;
    }
    setProfile({...profile, socials: newSocials});
  };

  const removeSocial = (index: number) => {
    setProfile({...profile, socials: profile.socials.filter((_, i) => i !== index)});
    setSocialErrors({});
  };

  const updateHour = (index: number, field: string, value: any) => {
    const newHours = [...profile.hours];
    (newHours[index] as any)[field] = value;
    setProfile({...profile, hours: newHours});
  };

  const offPeakDiscounts = profile.offPeakDiscounts || [];
  const addOffPeakDiscount = () => {
    const rule: OffPeakDiscountRule = {
      id: `offpeak-${Date.now()}`,
      // The label is free text the vendor edits and customers see on the public
      // booking page, so it is stored as typed rather than translated here.
      label: "Weekday mornings",
      discountPercent: 15,
      days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      startTime: "09:00",
      endTime: "12:00",
    };
    setProfile({ ...profile, offPeakDiscounts: [...offPeakDiscounts, rule] });
  };
  const updateOffPeakDiscount = (index: number, patch: Partial<OffPeakDiscountRule>) => {
    setProfile({ ...profile, offPeakDiscounts: offPeakDiscounts.map((r, i) => (i === index ? { ...r, ...patch } : r)) });
  };
  const toggleOffPeakDay = (index: number, day: string) => {
    const rule = offPeakDiscounts[index];
    const days = rule.days.includes(day) ? rule.days.filter((d) => d !== day) : [...rule.days, day];
    updateOffPeakDiscount(index, { days });
  };
  const removeOffPeakDiscount = (index: number) => {
    setProfile({ ...profile, offPeakDiscounts: offPeakDiscounts.filter((_, i) => i !== index) });
  };

  const socialLabel = (platform: string) => (platform === CUSTOM_SOCIAL ? t("bizProfile.socials.custom") : platform);

  return (
    <div className="card-soft p-4 sm:p-5 md:p-8 max-w-5xl">
      <div className="mb-8 border-b border-gray-100 pb-6">
        <h2 className="text-2xl md:text-3xl font-bold font-playfair mb-2">{t("bizProfile.title")}</h2>
        <p className="text-gray-500">{t("bizProfile.subtitle")}</p>
      </div>

      {saveError && (
        <div role="alert" className="mb-6 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
          {saveError}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-12">

        {/* Logo Upload */}
        <section>
          <h3 className="text-xl font-bold font-playfair mb-4 flex items-center gap-2">{t("bizProfile.logo.title")}</h3>
          <p className="text-sm text-gray-500 mb-4">{t("bizProfile.logo.subtitle")}</p>
          {/* flex-wrap + shrink-0: in one non-wrapping row the logo circle was
              squeezed into a tall pill and the avatars ran off a phone screen. */}
          <div className="flex flex-wrap items-center gap-6">
            <div className="w-28 h-28 sm:w-32 sm:h-32 shrink-0 rounded-full overflow-hidden relative group bg-ink">
              {/* r43: no logo yet = the business's initials, not a stock photo. */}
              {profile.logo ? (
                <img src={profile.logo} alt={t("bizProfile.logo.alt")} className="w-full h-full object-cover" />
              ) : (
                <Monogram name={businessName || "Turkan Abla"} size={128} className="!h-full !w-full" />
              )}
              <input type="file" id="bizLogoUpload" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={handleLogoUpload} aria-invalid={logoError ? true : undefined} />
              <label htmlFor="bizLogoUpload" aria-hidden="true" className="cursor-pointer absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex flex-col items-center justify-center">
                <Upload size={24} className="text-white mb-1" />
                <span className="text-xs text-white font-bold uppercase tracking-wider">{t("bizProfile.logo.upload")}</span>
              </label>
            </div>
            <div className="min-w-0 flex-1 basis-48 text-sm text-gray-500">
              <p>{t("bizProfile.logo.hint")}</p>
              <p>{t("bizProfile.logo.size")}</p>
              {/* Hover-only upload is invisible on a phone: a real button too. */}
              <label htmlFor="bizLogoUpload" className="btn-outline mt-3 h-11 min-h-11 cursor-pointer px-4 text-sm">
                <Upload size={16} aria-hidden="true" /> {t("bizProfile.logo.upload")}
              </label>
              {logoError && <p role="alert" className="mt-2 text-sm font-semibold text-red-700" data-logo-error>{logoError}</p>}
            </div>

          </div>
        </section>

        {/* Header Image Selection */}
        <section>
          <h3 className="text-xl font-bold font-playfair mb-4 flex items-center gap-2"><ImageIcon size={20}/> {t("bizProfile.cover.title")}</h3>
          <p className="text-sm text-gray-500 mb-4">{t("bizProfile.cover.subtitle")}</p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {AVAILABLE_HEADER_IMAGES.map((img, idx) => (
              <div
                key={idx}
                className={`relative h-32 rounded-xl overflow-hidden cursor-pointer border-4 transition-all ${profile.headerImage === img ? 'border-accent shadow-lg scale-[1.02]' : 'border-transparent hover:border-gray-300'}`}
                onClick={() => setProfile({...profile, headerImage: img})}
              >
                <img src={img} alt={t("bizProfile.cover.optionAlt", { number: idx + 1 })} className="w-full h-full object-cover" />
                {profile.headerImage === img && (
                  <div className="absolute inset-0 bg-accent/20 flex items-center justify-center">
                    <span className="bg-rose text-white text-xs font-bold px-3 py-1 rounded shadow-sm">{t("bizProfile.cover.selected")}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Public Business Details */}
        <section>
          <h3 className="text-xl font-bold font-playfair mb-4">{t("bizProfile.public.title")}</h3>
          {/* Find-on-Google: prefills the fields below and links the listing so
              the platform can show its Google rating until real reviews land. */}
          <div className="mb-6 space-y-2">
            <GoogleBusinessLookup variant="boxed" onSelect={applyFromGoogle} />
            {googlePlaceId !== "" && typeof googleSnapshot?.placeId === "string" && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm">
                <span className="font-semibold text-gray-800">{t("googleLookup.linked")}</span>
                {typeof googleSnapshot.rating === "number" && googleSnapshot.rating >= 1 &&
                  typeof googleSnapshot.ratingCount === "number" && googleSnapshot.ratingCount >= 1 && (
                  <span className="flex items-center gap-1 text-amber-700">
                    <Star size={14} fill="currentColor" />
                    {t("googleLookup.ratingPreview", { rating: googleSnapshot.rating.toFixed(1), count: googleSnapshot.ratingCount })}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => { setGooglePlaceId(""); setGoogleSnapshot(null); }}
                  className="ml-auto text-xs font-semibold text-red-600 hover:underline"
                >
                  {t("googleLookup.unlink")}
                </button>
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div>
              <label htmlFor="biz-businessname-1" className="block text-sm font-semibold text-gray-700 mb-2">{t("bizProfile.field.businessName")}</label>
              <input id="biz-businessname-1" type="text" aria-required="true" aria-invalid={businessNameError ? true : undefined} aria-describedby={businessNameError ? "biz-businessname-error" : undefined} value={businessName} onChange={(e) => { setBusinessName(e.target.value); setBusinessNameError(""); }} className={`w-full px-4 py-3 rounded-xl border focus:border-accent focus:ring-1 focus:ring-accent outline-none transition ${businessNameError ? "border-red-500" : "border-gray-200"}`} />
              {businessNameError && <p id="biz-businessname-error" role="alert" className="mt-1 text-sm font-semibold text-red-600">{businessNameError}</p>}
            </div>
            <div className="col-span-1 md:col-span-2">
              <label htmlFor="biz-primary-category" className="block text-sm font-semibold text-gray-700 mb-2">{t("bizProfile.field.primaryCategory")}</label>
              <div className="flex gap-2">
                <select
                  id="biz-primary-category"
                  value={profile.primaryCategory}
                  onChange={(e) => setProfile({...profile, primaryCategory: e.target.value})}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-accent focus:ring-1 focus:ring-accent outline-none transition bg-white"
                >
                  {globalCategories.map(cat => <option key={cat} value={cat}>{categoryLabel(cat)}</option>)}
                  {/* The VALUE "Other" is compared below - only the label is translated. */}
                  <option value="Other">{t("bizProfile.field.otherCategory")}</option>
                </select>
              </div>
              {/* "Other": the owner says what they do in their own words. It
                  is shown in place of a bare "Other" and is never added to the
                  category list or the search filters. */}
              {profile.primaryCategory === OTHER_CATEGORY && (
                <div className="mt-3">
                  <label htmlFor="biz-other-category" className="block text-sm font-semibold text-gray-700 mb-2">{t("bizProfile.field.otherCategoryLabel")}</label>
                  <input
                    id="biz-other-category"
                    type="text"
                    value={profile.otherCategory || ""}
                    onChange={(e) => { setProfile({ ...profile, otherCategory: e.target.value }); setOtherCategoryError(""); }}
                    placeholder={t("bizProfile.field.otherCategoryPlaceholder")}
                    maxLength={OTHER_CATEGORY_MAX}
                    aria-invalid={otherCategoryError ? true : undefined}
                    aria-describedby="biz-other-category-help"
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-gray-200 focus:border-accent focus:ring-1 focus:ring-accent outline-none transition"
                    required
                  />
                  <FieldError message={otherCategoryError} />
                  <p id="biz-other-category-help" className="mt-1 text-xs text-gray-500">{t("bizProfile.field.otherCategoryHelp")}</p>
                </div>
              )}
            </div>
            <div className="col-span-1 md:col-span-2">
              <label className="block text-sm font-semibold text-gray-700 mb-2 flex justify-between">
                <span>{t("bizProfile.field.secondaryCategories")}</span>
                <span className="text-gray-500 font-normal">{t("bizProfile.field.selectedCount", { count: profile.secondaryCategories.length })}</span>
              </label>
              <div className="flex flex-wrap gap-2">
                {globalCategories.filter(cat => cat !== profile.primaryCategory).map(cat => (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={profile.secondaryCategories.includes(cat)}
                    onClick={() => {
                      if (profile.secondaryCategories.includes(cat)) {
                        setProfile({...profile, secondaryCategories: profile.secondaryCategories.filter(c => c !== cat)});
                      } else if (profile.secondaryCategories.length < 3) {
                        setProfile({...profile, secondaryCategories: [...profile.secondaryCategories, cat]});
                      }
                    }}
                    className={`px-4 py-2 rounded text-sm font-medium border transition ${
                      profile.secondaryCategories.includes(cat)
                        ? 'bg-rose text-white border-foreground'
                        : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    {categoryLabel(cat)}
                  </button>
                ))}
                {profile.secondaryCategories.length < 3 && (
                  <input
                    type="text"
                    placeholder={t("bizProfile.field.customCategoryPlaceholder")}
                    className="px-4 py-2 rounded text-sm font-medium border bg-white text-gray-600 border-gray-200 focus:border-accent focus:outline-none w-40 transition"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const val = (e.target as HTMLInputElement).value.trim();
                        if (val && !globalCategories.includes(val)) {
                          setGlobalCategories([...globalCategories, val]);
                        }
                        if (val && profile.secondaryCategories.length < 3 && !profile.secondaryCategories.includes(val)) {
                          setProfile({...profile, secondaryCategories: [...profile.secondaryCategories, val]});
                        }
                        (e.target as HTMLInputElement).value = '';
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                  />
                )}
              </div>
            </div>
            <div>
              <label htmlFor="biz-publicphone-2" className="block text-sm font-semibold text-gray-700 mb-2">{t("bizProfile.field.publicPhone")}</label>
              <input id="biz-publicphone-2" type="text" value={profile.phone || ''} aria-invalid={contactErrors.phone ? true : undefined} onChange={(e) => { setProfile({...profile, phone: e.target.value}); if (contactErrors.phone) setContactErrors((c) => ({ ...c, phone: undefined })); }} className={`w-full px-4 py-3 rounded-xl border ${contactErrors.phone ? "border-red-400" : "border-gray-200"} focus:border-accent focus:ring-1 focus:ring-accent outline-none transition`} />
              <FieldError message={contactErrors.phone} />
            </div>
            <div>
              <label htmlFor="biz-website-3" className="block text-sm font-semibold text-gray-700 mb-2">{t("bizProfile.field.website")}</label>
              <input id="biz-website-3" type="text" value={profile.website || ''} aria-invalid={contactErrors.website ? true : undefined} onChange={(e) => { setProfile({...profile, website: e.target.value}); if (contactErrors.website) setContactErrors((c) => ({ ...c, website: undefined })); }} className={`w-full px-4 py-3 rounded-xl border ${contactErrors.website ? "border-red-400" : "border-gray-200"} focus:border-accent focus:ring-1 focus:ring-accent outline-none transition`} />
              <FieldError message={contactErrors.website} />
            </div>
          </div>
          <div className="mb-6">
            <label htmlFor="biz-fulladdress-4" className="block text-sm font-semibold text-gray-700 mb-2">{t("bizProfile.field.fullAddress")}</label>
            <textarea id="biz-fulladdress-4" rows={2} value={profile.address || ''} onChange={(e) => setProfile({...profile, address: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-accent focus:ring-1 focus:ring-accent outline-none transition" />
          </div>
          <div>
            <label htmlFor="biz-description-5" className="block text-sm font-semibold text-gray-700 mb-2">{t("bizProfile.field.description")}</label>
            <textarea id="biz-description-5" rows={4} value={profile.description || ''} onChange={(e) => setProfile({...profile, description: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-accent focus:ring-1 focus:ring-accent outline-none transition" />
          </div>
        </section>

        {/* Operating Hours */}
        <section>
          <h3 className="text-xl font-bold font-playfair mb-4">{t("bizProfile.hours.title")}</h3>
          <div className="bg-gray-50 p-3 sm:p-6 rounded-2xl border border-gray-100">
            {profile.hours.map((h, idx) => {
              const dayLabel = WEEKDAY_LONG_KEYS[h.day] ? t(WEEKDAY_LONG_KEYS[h.day]) : h.day;
              const hourProblem = hoursProblems([h], "isClosed")[0];
              const hourError = hourProblem && (showHoursErrors || hourProblem.reason === "order") ? t("bizProfile.hours.invalidDay") : "";
              return (
              <div key={h.day} id={`biz-hours-${h.day}`} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 py-3 border-b border-gray-200 last:border-0">
                <div className="sm:w-32 font-semibold text-gray-700">{dayLabel}</div>
                {/* Two equal, shrinkable columns: the fixed-width time
                    inputs used to push the closing time off a 375px screen. */}
                <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex min-h-11 items-center gap-2 text-sm text-gray-600">
                    <input type="checkbox" checked={h.isClosed} onChange={(e) => updateHour(idx, 'isClosed', e.target.checked)} className="h-5 w-5 rounded text-accent-ink focus:ring-accent" />
                    {t("bizProfile.hours.closed")}
                  </label>
                  {!h.isClosed && (
                    <div className="grid min-w-0 flex-1 basis-56 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                      <input type="time" aria-label={t("bizProfile.hours.opensAria", { day: dayLabel })} value={h.open} onChange={(e) => updateHour(idx, 'open', e.target.value)} className="min-h-11 w-full min-w-0 px-2 py-2 rounded-lg border border-gray-200 focus:border-accent outline-none" />
                      <span className="text-gray-500">{t("bizProfile.hours.to")}</span>
                      <input type="time" aria-label={t("bizProfile.hours.closesAria", { day: dayLabel })} aria-invalid={hourError ? true : undefined} value={h.close} onChange={(e) => updateHour(idx, 'close', e.target.value)} className={`min-h-11 w-full min-w-0 px-2 py-2 rounded-lg border ${hourError ? "border-red-400" : "border-gray-200"} focus:border-accent outline-none`} />
                    </div>
                  )}
                  {!h.isClosed && hourError && <div className="basis-full"><FieldError message={hourError} /></div>}
                </div>
              </div>
              );
            })}
          </div>
        </section>

        {/* Off-Peak Discounts */}
        <section>
          <h3 className="text-xl font-bold font-playfair mb-1 flex items-center gap-2"><Zap size={18} className="text-accent-ink" /> {t("bizProfile.offPeak.title")}</h3>
          <p className="text-sm text-gray-500 mb-4">{t("bizProfile.offPeak.subtitle")}</p>
          <div className="space-y-4">
            {offPeakDiscounts.map((rule, idx) => (
              <div key={rule.id} className="bg-gray-50 p-3 sm:p-5 rounded-2xl border border-gray-100 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    aria-label={t("bizProfile.offPeak.labelPlaceholder")}
                    value={rule.label}
                    onChange={(e) => updateOffPeakDiscount(idx, { label: e.target.value })}
                    className="min-w-0 flex-1 basis-40 px-3 py-2 rounded-lg border border-gray-200 focus:border-accent outline-none text-sm font-semibold"
                    placeholder={t("bizProfile.offPeak.labelPlaceholder")}
                  />
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={rule.discountPercent}
                      onChange={(e) => updateOffPeakDiscount(idx, { discountPercent: Math.min(90, Math.max(1, Number(e.target.value) || 0)) })}
                      aria-label={t("bizProfile.offPeak.percentOff")}
                      className="w-16 px-2 py-2 rounded-lg border border-gray-200 focus:border-accent outline-none text-sm text-center"
                    />
                    <span className="text-sm text-gray-500">{t("bizProfile.offPeak.percentOff")}</span>
                  </div>
                  <button type="button" onClick={() => removeOffPeakDiscount(idx)} aria-label={t("bizProfile.offPeak.removeAria")} className="inline-flex h-11 w-11 items-center justify-center text-gray-500 hover:text-red-500 transition">
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {DAY_NAMES.map((day) => (
                    <button
                      type="button"
                      key={day}
                      onClick={() => toggleOffPeakDay(idx, day)}
                      aria-pressed={rule.days.includes(day)}
                      className={`min-h-11 min-w-11 text-xs font-medium px-2.5 py-1 rounded transition ${rule.days.includes(day) ? "bg-rose text-white" : "bg-white text-gray-500 border border-gray-200"}`}
                    >
                      {WEEKDAY_SHORT_KEYS[day] ? t(WEEKDAY_SHORT_KEYS[day]) : day.slice(0, 3)}
                    </button>
                  ))}
                </div>
                <div className="grid max-w-sm grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-sm">
                  <input type="time" aria-label={t("bizProfile.offPeak.startAria")} value={rule.startTime} onChange={(e) => updateOffPeakDiscount(idx, { startTime: e.target.value })} className="min-h-11 w-full min-w-0 px-2 py-2 rounded-lg border border-gray-200 focus:border-accent outline-none" />
                  <span className="text-gray-500">{t("bizProfile.hours.to")}</span>
                  <input type="time" aria-label={t("bizProfile.offPeak.endAria")} value={rule.endTime} onChange={(e) => updateOffPeakDiscount(idx, { endTime: e.target.value })} className="min-h-11 w-full min-w-0 px-2 py-2 rounded-lg border border-gray-200 focus:border-accent outline-none" />
                </div>
              </div>
            ))}
            <button type="button" onClick={addOffPeakDiscount} className="min-h-11 text-sm font-semibold text-accent-ink hover:underline flex items-center gap-1">
              <Plus size={14} /> {t("bizProfile.offPeak.add")}
            </button>
          </div>
        </section>

        {/* Refer a Salon */}
        {referralCode && (
          <section>
            <h3 className="text-xl font-bold font-playfair mb-1">{t("bizProfile.referral.title")}</h3>
            <p className="text-sm text-gray-500 mb-4">
              {t("bizProfile.referral.intro")}{" "}
              {referralsCount > 0
                ? t("bizProfile.referral.joined", { count: referralsCount })
                : t("bizProfile.referral.none")}
            </p>
            <div className="flex items-center gap-2 max-w-md">
              <input readOnly value={`${typeof window !== "undefined" ? window.location.origin : ""}/business/start?ref=${referralCode}`} className="flex-1 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-mono" />
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(`${window.location.origin}/business/start?ref=${referralCode}`)}
                className="shrink-0 rounded-xl bg-rose px-4 py-2 text-sm font-bold text-white transition btn-hover"
              >
                {t("action.copy")}
              </button>
            </div>
          </section>
        )}

        {/* Social Media */}
        <section>
          <h3 className="text-xl font-bold font-playfair mb-4">{t("bizProfile.socials.title")}</h3>
          <p className="text-sm text-gray-500 mb-4">{t("bizProfile.socials.subtitle")}</p>
          <div className="space-y-4">
            {profile.socials.map((social, idx) => (
              <div key={idx} className="flex flex-col sm:flex-row gap-4 items-start sm:items-center bg-gray-50 p-4 rounded-xl border border-gray-100">
                <select
                  value={social.platform || ''}
                  onChange={(e) => updateSocial(idx, 'platform', e.target.value)}
                  className="px-4 py-3 rounded-xl border border-gray-200 focus:border-accent outline-none bg-white w-full sm:w-48"
                >
                  {POPULAR_SOCIALS.map(p => <option key={p} value={p}>{socialLabel(p)}</option>)}
                </select>

                {social.isCustom && (
                  <input
                    type="text"
                    placeholder={t("bizProfile.socials.platformNamePlaceholder")}
                    value={social.customName || ''}
                    onChange={(e) => updateSocial(idx, 'customName', e.target.value)}
                    className="px-4 py-3 rounded-xl border border-gray-200 focus:border-accent outline-none flex-1 w-full"
                  />
                )}

                <div className="flex-1 w-full">
                  <input
                    id={`biz-social-url-${idx}`}
                    type="text"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    placeholder={social.platform === "Instagram" || social.platform === "TikTok" ? t("bizProfile.socials.handlePlaceholder") : t("bizProfile.socials.urlPlaceholder")}
                    value={social.url || ''}
                    aria-invalid={socialErrors[idx] ? true : undefined}
                    onChange={(e) => { updateSocial(idx, 'url', e.target.value); if (socialErrors[idx]) setSocialErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== String(idx)))); }}
                    className={`px-4 py-3 rounded-xl border ${socialErrors[idx] ? "border-red-400" : "border-gray-200"} focus:border-accent outline-none w-full`}
                  />
                  <FieldError message={socialErrors[idx]} />
                </div>

                <button type="button" onClick={() => removeSocial(idx)} aria-label={t("bizProfile.socials.removeAria")} className="p-3 text-red-500 hover:bg-red-50 rounded-xl transition">
                  <Trash2 size={20} />
                </button>
              </div>
            ))}
            <button type="button" onClick={addSocial} className="flex items-center gap-2 text-accent-ink font-semibold hover:text-accent-light transition px-2 py-2">
              <Plus size={20} /> {t("bizProfile.socials.add")}
            </button>
          </div>
        </section>

        {/* Private Information */}
        <section className="bg-cream p-4 sm:p-6 rounded-2xl border border-gray-200 mt-12">
          <h3 className="text-xl font-bold font-playfair mb-2 text-gray-900">{t("bizProfile.owner.title")}</h3>
          <p className="text-sm text-gray-600 mb-6">{t("bizProfile.owner.subtitle")}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label htmlFor="biz-firstname-6" className="block text-sm font-semibold text-gray-900 mb-2">{t("bizProfile.owner.firstName")}</label>
              <input id="biz-firstname-6" type="text" value={ownerInfo.firstName || ''} onChange={(e) => setOwnerInfo({...ownerInfo, firstName: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition bg-white" />
            </div>
            <div>
              <label htmlFor="biz-lastname-7" className="block text-sm font-semibold text-gray-900 mb-2">{t("bizProfile.owner.lastName")}</label>
              <input id="biz-lastname-7" type="text" value={ownerInfo.lastName || ''} onChange={(e) => setOwnerInfo({...ownerInfo, lastName: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition bg-white" />
            </div>
            <div>
              <label htmlFor="biz-email-8" className="block text-sm font-semibold text-gray-900 mb-2">{t("bizProfile.owner.email")}</label>
              <input id="biz-email-8" type="email" value={ownerInfo.email || ''} onChange={(e) => setOwnerInfo({...ownerInfo, email: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition bg-white" />
            </div>
            <div>
              <label htmlFor="biz-mobile-9" className="block text-sm font-semibold text-gray-900 mb-2">{t("bizProfile.owner.mobile")}</label>
              <input id="biz-mobile-9" type="tel" value={ownerInfo.mobile || ''} onChange={(e) => setOwnerInfo({...ownerInfo, mobile: e.target.value})} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition bg-white" />
            </div>
          </div>
        </section>

        {/* Booking Policies Section */}
        <div className="border-t border-gray-100 pt-6 mt-6">
          <h3 className="font-bold text-gray-900 mb-4">{t("bizProfile.policies.title")}</h3>

          <div className="mb-6">
            <label htmlFor="biz-reschedule-days" className="block text-sm font-semibold text-gray-700 mb-1">
              {t("bizProfile.policies.rescheduleWindow")}
            </label>
            <p className="text-xs text-gray-500 mb-2">{t("bizProfile.policies.rescheduleHelp")}</p>
            <input
              id="biz-reschedule-days"
              type="number"
              min="0"
              max="30"
              value={rescheduleDaysAllowed}
              onChange={e => { setNoticeTouched(true); setRescheduleDaysAllowed(Math.max(0, Math.min(30, parseInt(e.target.value) || 0))); }}
              className="w-32 px-4 py-2 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
            />
          </div>

          {/* Turkey takes no online deposits - customers pay at the salon. */}
          {takesOnlinePayments(country) && (
          <div>
            <label htmlFor="biz-deposit-terms" className="block text-sm font-semibold text-gray-700 mb-1">
              {t("bizProfile.policies.depositTerms")}
            </label>
            <p className="text-xs text-gray-500 mb-2">{t("bizProfile.policies.depositHelp")}</p>
            <textarea
              id="biz-deposit-terms"
              rows={5}
              value={defaultDepositTerms}
              onChange={e => setDefaultDepositTerms(e.target.value)}
              placeholder={t("bizProfile.policies.depositPlaceholder")}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm resize-none"
            />
          </div>
          )}
        </div>

        {isSaved && (
          <div className="fixed bottom-24 right-4 md:right-8 bg-rose text-white px-6 py-4 rounded-xl shadow-2xl flex items-center gap-3 animate-fade-in z-50">
            <span className="w-2 h-2 bg-green-500 rounded-full"></span>
            {t("bizProfile.saved")}
          </div>
        )}

        {/* Sticky save bar: this form is long, so Save stays in reach. */}
        <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] md:bottom-0 z-20 -mx-4 -mb-4 sm:-mx-5 sm:-mb-5 md:-mx-8 md:-mb-8 flex justify-end border-t border-gray-100 bg-white/95 px-4 sm:px-5 md:px-8 py-3 backdrop-blur rounded-b-2xl">
          <button type="submit" className="btn-rose w-full sm:w-auto">
            {t("bizProfile.saveAll")}
          </button>
        </div>
      </form>
    </div>
  );
}
