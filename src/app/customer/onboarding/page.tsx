"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Check, MapPin } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import LocationPicker from "@/components/LocationPicker";
import OnboardingHeader from "@/components/onboarding/OnboardingHeader";
import OnboardingActions from "@/components/onboarding/OnboardingActions";
import OnboardingFinish from "@/components/onboarding/OnboardingFinish";
import { useDelight } from "@/context/DelightContext";
import { useOnboardingStepHistory } from "@/hooks/useOnboardingStepHistory";
import { canonicalAreaName, countryForCity } from "@/lib/locations";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { signOutWithSupabase, getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { serviceCategories } from "@/lib/constants";
import { formatAgeFromDob, sanitizeText, underAgeMessage, dobInvalidMessage } from "@/lib/validation";
import { CUSTOMER_MIN_AGE, EMPTY_DOB, checkDobParts, dobPartsToIso, isoToDobParts, type DobParts } from "@/lib/ageCheck";
import DateOfBirthSelect from "@/components/DateOfBirthSelect";
import { safeInternalRedirect, type CustomerRecommendationPreferences, type DeliveryMode } from "@/lib/onboarding";
import { getAppCheckHeader } from "@/lib/appCheck";
import { WORDING_VERSION } from "@/lib/marketingConsent";
import AvatarPicker from "@/components/profile/AvatarPicker";
import StepTransition from "@/components/onboarding/StepTransition";
import { NO_AVATAR, normaliseAvatar } from "@/lib/avatars";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { customerMessages } from "@/lib/i18n/messages/customer";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { countryForTimeZone, currencyForCountry } from "@/lib/markets";
import { WORLD_CALLING_CODES, composePhone, splitPhone, worldCallingCode } from "@/lib/worldCountries";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { onboardingFlowMessages } from "@/lib/i18n/messages/onboardingFlow";

const messages = mergeMessages(mergeMessages(commonMessages, customerMessages), onboardingFlowMessages);
// Category labels live in the home dictionary (the business wizard reads them
// from there too); the stored value stays the English category.
const categoryMessages = homeMessages;
type MessageKey = keyof (typeof messages)["en"];

// `id` and `value` are persisted in recommendation_preferences and compared as
// data, so they stay English. Only `labelKey` changes language.
const deliveryOptions: { id: DeliveryMode; labelKey: MessageKey }[] = [
  { id: "physical", labelKey: "delivery.physical" },
  { id: "mobile", labelKey: "delivery.mobile" },
  { id: "online", labelKey: "delivery.online" },
];
const languageOptions: { value: string; labelKey: MessageKey }[] = [
  { value: "English", labelKey: "language.english" },
  { value: "Turkish", labelKey: "language.turkish" },
  { value: "Russian", labelKey: "language.russian" },
  { value: "Bulgarian", labelKey: "language.bulgarian" },
  { value: "Arabic", labelKey: "language.arabic" },
  { value: "French", labelKey: "language.french" },
  { value: "German", labelKey: "language.german" },
];
const timeOptions: { value: string; labelKey: MessageKey }[] = [
  { value: "Weekday mornings", labelKey: "time.weekdayMornings" },
  { value: "Weekday afternoons", labelKey: "time.weekdayAfternoons" },
  { value: "Evenings", labelKey: "time.evenings" },
  { value: "Weekends", labelKey: "time.weekends" },
];

export default function CustomerOnboarding() {
  const [step, setStep] = useState(1);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPrettyScreen, setShowPrettyScreen] = useState(false);
  // True once the saved profile (and with it the saved step) has really loaded.
  const [loadedUid, setLoadedUid] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  // Verify later: last name and mobile moved here from registration (both optional).
  const [lastName, setLastName] = useState("");
  const [mobile, setMobile] = useState("");
  // r39: the nickname is no longer asked here (it is optional and stays
  // editable in Profile); it is not sent, so a saved one is kept as it is.
  const [avatar, setAvatar] = useState(NO_AVATAR);
  const [birthday, setBirthday] = useState("");
  const [birthdayConfirmed, setBirthdayConfirmed] = useState(false);
  // Marketing consent - UNTICKED by default and granular per channel. Under UK
  // GDPR a pre-ticked box is not consent (this one used to default on, which
  // was invalid); the choice is optional, unbundled from signing up, and the
  // server records when it was given and against which wording version.
  const [marketingEmailOptIn, setMarketingEmailOptIn] = useState(false);
  const [marketingSmsOptIn, setMarketingSmsOptIn] = useState(false);
  // Only a box she actually clicked is sent: every save used to re-send the
  // prefilled choice, so the server re-stamped consentedAt/source on steps
  // where the boxes were not even on screen.
  const [marketingTouched, setMarketingTouched] = useState(false);
  const [ageVerifiedAt, setAgeVerifiedAt] = useState<number | null>(null);
  // New accounts pass the 16+ check on the sign-up form, which also saves the
  // date of birth - so it is not asked for again here. Only an account made
  // before that (nothing on record) still sees the field on this step.
  const [ageOnRecord, setAgeOnRecord] = useState(false);
  const [dobParts, setDobParts] = useState<DobParts>(EMPTY_DOB);
  const [services, setServices] = useState<string[]>([]);
  const [deliveryModes, setDeliveryModes] = useState<DeliveryMode[]>([]);
  const { locale } = useLocale();
  // No country or city is assumed from the site language: Turkish speakers
  // sign up from everywhere (r54 E5 - a Turkish-language customer in London
  // was preset to Türkiye and got no matches). The starting country is a
  // guess from the device's time zone (set after mount, below); the city she
  // types then moves the country unless she picked the country herself.
  const [country, setCountry] = useState<string>("GB");
  const [countryChosen, setCountryChosen] = useState(false);
  const [city, setCity] = useState("");
  const [callingCode, setCallingCode] = useState<string>("+44");
  const [area, setArea] = useState("");
  const [postcode, setPostcode] = useState("");
  const [postcodes, setPostcodes] = useState<string[]>([]);
  // The in-progress postcode the user is typing, before they press Add.
  // `customCity` / `customArea` / `showCustomPostcode` are gone - the datalist
  // in LocationPicker accepts free text natively, so the "OTHER" sentinels and
  // their conditional inputs are no longer needed.
  const [postcodeDraft, setPostcodeDraft] = useState("");
  const [timing, setTiming] = useState<CustomerRecommendationPreferences["timing"]>("flexible");
  const [preferredTimes, setPreferredTimes] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [accessibility, setAccessibility] = useState<string[]>([]);
  const [practitionerPreference, setPractitionerPreference] = useState<CustomerRecommendationPreferences["practitionerPreference"]>("no_preference");
  const [completionRedirect, setCompletionRedirect] = useState("/customer/dashboard");
  const t = useT(messages);
  const tVerify = useT(verifyMessages);
  const tCategory = useT(categoryMessages);
  const categoryLabel = (value: string) => { const key = categoryLabelKey(value); return key ? tCategory(key) : value; };

  const { user: authUser, loading: authLoading } = useSupabaseUser();
  const profileReady = !!loadedUid && loadedUid === authUser?.id;
  const { celebrate } = useDelight();
  // Reload returns to the step on screen; browser Back goes to the previous step.
  const { goBack } = useOnboardingStepHistory({ step, setStep, ready: profileReady, userId: authUser?.id, onNavigate: () => setError("") });

  useEffect(() => {
    let zone = "";
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* no Intl zone */ }
    const guess = countryForTimeZone(zone);
    if (!guess) return;
    setCountry(guess);
    const calling = worldCallingCode(guess);
    if (calling) setCallingCode(calling);
  }, []);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("next") || new URLSearchParams(window.location.search).get("redirect");
    setCompletionRedirect(safeInternalRedirect(requested, "/customer/dashboard"));
  }, []);

  useEffect(() => {
    if (authLoading || profileReady) return;
    let cancelled = false;
    const activeUid = authUser?.id;

    if (!activeUid) {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      window.location.href = `/customer?redirect=${encodeURIComponent(returnTo)}`;
      return;
    }

    const loadProfile = async () => {
      try {
        const supabase = createClient();
        const { data: profile, error: profileError } = await supabase.from("profiles").select("*").eq("id", activeUid).maybeSingle();
        if (cancelled) return;
        if (profileError) throw profileError;
        if (!profile) {
          // No profile row yet (signup's bootstrap never landed). Every save
          // below would be refused, so send them back to /customer, which
          // finishes creating the account and returns here.
          window.location.href = `/customer?redirect=${encodeURIComponent(completionRedirect)}`;
          return;
        }
        if (profile?.role && profile.role !== "customer") {
          window.location.href = profile.role === "business" ? "/dashboard" : "/staff/dashboard";
          return;
        }

        // Verify later: onboarding is open before the email is confirmed (the
        // server's capability table allows it for customers).
        if (profile?.onboarding_completed) {
          // Straight through. This used to show the full celebration, taxing an
          // already-onboarded customer who merely revisited this URL with a
          // multi-second hold. The celebration belongs to the completion path
          // below and nowhere else.
          window.location.replace(completionRedirect);
          return;
        }
        const profileExtra = (profile?.extra && typeof profile.extra === "object" ? profile.extra : {}) as Record<string, any>;
        // Prefill marketing consent from the record written at signup. Without
        // this the boxes render unticked, the save sends email/sms false, and
        // the server counts that as a WITHDRAWAL - consent given minutes
        // earlier would be silently erased. (Legacy pre-rework profiles have
        // no extra.marketing key, so they correctly stay unticked.)
        const savedMarketing = profileExtra.marketing as Record<string, any> | undefined;
        if (savedMarketing && savedMarketing.source !== "legacy_soft_optin") {
          setMarketingEmailOptIn(savedMarketing.email === true);
          setMarketingSmsOptIn(savedMarketing.sms === true);
        }
        setName(String((profile?.extra as Record<string, unknown> | undefined)?.firstName || "") || profile?.display_name || (authUser?.user_metadata?.displayName as string) || "");
        setLastName(String((profile?.extra as Record<string, unknown> | undefined)?.lastName || ""));
        const savedPhone = String(profile?.phone_number || "");
        const split = splitPhone(savedPhone);
        if (split) {
          setCallingCode(split.callingCode);
          setMobile(split.national);
        } else {
          setMobile(savedPhone);
        }
        if (profile?.avatar) setAvatar(profile.avatar);
        setBirthday(profile?.date_of_birth || "");
        setDobParts(isoToDobParts(profile?.date_of_birth || ""));
        const hasAge = Boolean(profile.age_verified_at && profile.date_of_birth && profile.birthday_confirmed);
        setAgeOnRecord(hasAge);
        setBirthdayConfirmed(profile?.birthday_confirmed === true);
        setAgeVerifiedAt(profile?.age_verified_at || null);
        const preferences = profile?.recommendation_preferences as Partial<CustomerRecommendationPreferences> | undefined;
        if (preferences) {
          setServices(preferences.services || []);
          setDeliveryModes(preferences.deliveryModes || []);
          if (preferences.country) { setCountry(preferences.country); setCountryChosen(true); }
          const loadedCity = preferences.city || "";
          setCity(loadedCity);
          const loadedArea = (preferences as any).area || "";
          setArea(loadedArea);
          setPostcode(preferences.postcode || "");
          setPostcodes((preferences as any).postcodes || (preferences.postcode ? [preferences.postcode] : []));
          setTiming(preferences.timing || "flexible");
          setPreferredTimes(preferences.preferredTimes || []);
          setLanguages(preferences.languages || []);
          setAccessibility(preferences.accessibility || []);
          setPractitionerPreference(
            preferences.practitionerPreference === "non_binary" ? "no_preference" : preferences.practitionerPreference || "no_preference"
          );
        }
        const savedStep = Number((profileExtra.onboarding as Record<string, any> | undefined)?.currentStep);
        setStep(hasAge && Number.isInteger(savedStep) && savedStep >= 1 && savedStep <= 4 ? savedStep : 1);
        setLoadedUid(activeUid);
      } catch {
        if (!cancelled) setLoadFailed(true);
      }
    };

    void loadProfile();
    return () => { cancelled = true; };
  }, [authLoading, authUser, completionRedirect, profileReady]);

  // Available Cities for selected country

  const budgetByCategory = useMemo(() => Object.fromEntries(services.map((service) => [service, {
    currency: currencyForCountry(country),
  }])), [country, services]);

  const toggle = <T extends string>(value: T, values: T[], setter: (next: T[]) => void) => {
    setter(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  };

  const payload = (verifiedAtOverride?: number | null) => {
    const dob = birthday ? new Date(`${birthday}T00:00:00`) : null;
    const resolvedPostcodes = postcodes.length > 0 ? postcodes : (postcode ? [postcode] : []);
    // No more "OTHER" sentinel - the datalist accepts free text directly, so
    // these are just the trimmed values.
    const effectiveCity = city.trim();
    const effectiveArea = canonicalAreaName(area);

    return {
      displayName: sanitizeText(`${name.trim()} ${lastName.trim()}`.trim(), 80),
      firstName: sanitizeText(name, 60),
      lastName: sanitizeText(lastName, 60),
      ...(mobile.trim() ? { phoneNumber: composePhone(callingCode, mobile) } : {}),
      avatar: normaliseAvatar(avatar),
      dateOfBirth: birthday || undefined,
      birthdayDay: dob?.getDate() || null,
      birthdayMonth: dob ? dob.getMonth() + 1 : null,
      birthdayConfirmed,
      ageVerifiedAt: verifiedAtOverride ?? ageVerifiedAt ?? Date.now(),
      // The wording version records WHICH consent sentence this client showed.
      ...(marketingTouched ? { marketing: { email: marketingEmailOptIn, sms: marketingSmsOptIn, wordingVersion: WORDING_VERSION } } : {}),
      recommendationPreferences: {
        schemaVersion: 1,
        services,
        country,
        city: effectiveCity,
        area: effectiveArea,
        postcode: resolvedPostcodes[0] || postcode || "",
        postcodes: resolvedPostcodes,
        deliveryModes,
        timing,
        preferredTimes,
        budgetByCategory,
        languages,
        accessibility,
        practitionerPreference,
      },
    };
  };

  const validateStep = () => {
    if (step === 1) {
      if (!name.trim()) return t("onboarding.error.name");
      if (!ageOnRecord) {
        const state = checkDobParts(dobParts, CUSTOMER_MIN_AGE);
        if (state === "incomplete") return t("onboarding.error.dob");
        if (state === "invalid") return dobInvalidMessage(locale);
        if (state === "under_age") return underAgeMessage(CUSTOMER_MIN_AGE, locale);
        if (!birthdayConfirmed) return t("onboarding.error.confirmBirthday");
      }
      if (!ageVerifiedAt) setAgeVerifiedAt(Date.now());
    }
    // Steps 2-4 are optional (each has a Skip), so nothing in them can block.
    return "";
  };

  // Signed up from a booking: the essentials (name, date of birth - the 16+
  // check) are step 1; the matching preferences can wait. Offering "finish my
  // booking" there stops a customer being marched through four screens with
  // a half-made booking waiting on the other side.
  const bookingReturn = new URL(completionRedirect, "https://local.invalid").searchParams.get("book") === "1";

  // Which step-1 field the current error is about, so it can be marked invalid
  // and described by the message (WCAG 3.3.1).
  const errorField =
    error === t("onboarding.error.name") ? "name" : error === t("onboarding.error.dob") || error === underAgeMessage(CUSTOMER_MIN_AGE, locale) || error === dobInvalidMessage(locale) ? "dob" : error === t("onboarding.error.confirmBirthday") ? "confirm" : null;
  const invalidProps = (field: string) => (errorField === field ? { "aria-invalid": true as const, "aria-describedby": "onboarding-error" } : {});

  const save = async (complete = false, redirectNow = false, skipped = false) => {
    if (saving || !profileReady) return;
    const validationError = validateStep();
    if (validationError) {
      setError(validationError);
      // Put her on the field the message is about (it is tied to it below).
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
      return;
    }
    const activeUid = authUser?.id;
    if (!activeUid) {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      window.location.href = `/customer?redirect=${encodeURIComponent(returnTo)}`;
      return;
    }
    setSaving(true);
    setError("");
    try {
      const nextStep = complete ? 4 : Math.min(4, step + 1);
      const verifiedAt = ageVerifiedAt || Date.now();
      if (!ageVerifiedAt) setAgeVerifiedAt(verifiedAt);

      const token = await getSupabaseAccessToken();
      const currentPayload = payload(verifiedAt);

      // The API route is the ONLY writer.
      //
      // This used to swallow its own errors (`catch { console.warn }`) and never
      // check response.ok, so a 403/500 was invisible and the wizard advanced
      // anyway - you could not tell working onboarding from broken onboarding.
      // It was also followed by a client-side `profiles.update` "fallback" that
      // overwrote the server's normalized recommendation_preferences with the
      // raw client shape, silently dropping latitude, longitude, radiusKm and
      // sensitivePreferencesConsent. Both are gone: failures now surface.
      const response = await fetch("/api/account/onboarding", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(await getAppCheckHeader())
        },
        body: JSON.stringify({ step: nextStep, completed: complete, completedSteps: skipped ? [] : [step], data: currentPayload }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || t("onboarding.error.saveFailed"));
      }

      if (complete && !redirectNow) {
        setShowPrettyScreen(true);
      } else if (redirectNow) {
        window.location.assign(completionRedirect);
        return;
      } else {
        // A small thank-you for a step she actually filled in - never for a
        // skip, and only now that the server has confirmed the save.
        if (!skipped) {
          if (step === 1) celebrate("onboarding_about");
          else if (step === 2 && services.length > 0) celebrate("onboarding_services");
          else if (step === 3 && city.trim()) celebrate("onboarding_location");
        }
        setStep(nextStep);
      }
    } catch (caught) {
      // Never show the success screen on a failed save - that is how a broken
      // final step used to look like a completed one.
      setError(caught instanceof Error ? caught.message : t("onboarding.error.saveFailedShort"));
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOutWithSupabase();
    } catch (err) {
      console.error("Error signing out of Supabase:", err);
    }
    window.location.href = "/customer";
  };

  if (showPrettyScreen) {
    return <OnboardingFinish redirectTo={completionRedirect} displayName={name} userId={authUser?.id} bookingReturn={bookingReturn} services={services} city={city.trim()} country={country} />;
  }

  if (loadFailed) return (
    <main className="mx-auto max-w-md px-6 py-16 text-center">
      <p role="alert">{t("flow.loadError")}</p>
      <button type="button" className="btn-rose mt-4" onClick={() => window.location.reload()}>{t("flow.retry")}</button>
    </main>
  );

  if (!profileReady || authLoading) return <main className="min-h-screen grid place-items-center bg-[#f7f7f7]"><p className="text-gray-600">{t("onboarding.loadingProfile")}</p></main>;

  return (
    <main className="studio-profile min-h-screen bg-[#f7f7f7] px-4 py-8 md:py-14">
      <div className="mx-auto max-w-4xl">
        <OnboardingHeader step={step} onSignOut={handleLogout} />

        <section className="rounded-3xl bg-white p-6 shadow-sm md:p-10">
          <StepTransition stepKey={step}>
          {step === 1 && (
            <div className="space-y-6">
              <div><h2 className="text-2xl font-bold">{t("onboarding.step1.title")}</h2><p className="mt-1 text-sm text-gray-500">{t("onboarding.step1.subtitle")}</p></div>
              <div className="grid gap-5 md:grid-cols-2">
                <Field label={tVerify("onboarding.field.firstName")} value={name} onChange={setName} required invalid={errorField === "name"} />
                <Field label={tVerify("onboarding.field.lastName")} value={lastName} onChange={setLastName} />
                <div>
                  <label htmlFor="customer-mobile" className="mb-2 block text-sm font-semibold">{tVerify("onboarding.field.mobile")}</label>
                  {/* Any country's number: the calling code beside it (src/lib/worldCountries.ts). */}
                  <div className="flex gap-2">
                    <select
                      aria-label={t("country.callingCode")}
                      value={callingCode}
                      onChange={(event) => setCallingCode(event.target.value)}
                      className="shrink-0 rounded-xl border border-gray-200 bg-white px-2 py-3 outline-none focus:border-black"
                    >
                      {[...new Set(["+44", "+90", ...WORLD_CALLING_CODES])].map((code) => <option key={code} value={code}>{code}</option>)}
                    </select>
                    <input
                      id="customer-mobile"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      value={mobile}
                      onChange={(event) => setMobile(event.target.value)}
                      className="w-full min-w-0 rounded-xl border border-gray-200 px-4 py-3 outline-none focus:border-black"
                    />
                  </div>
                  <p className="mt-1 text-xs text-gray-500">{tVerify("onboarding.field.mobileHelp")}</p>
                </div>
                {/* Only for an account with no date of birth on record (made
                    before sign-up asked for it). Everyone else passed the 16+
                    check on the sign-up form and is not asked twice. */}
                {!ageOnRecord && (() => {
                  const dobState = checkDobParts(dobParts, CUSTOMER_MIN_AGE);
                  return (
                    <div className="md:col-span-2">
                      <DateOfBirthSelect
                        legend={t("onboarding.field.dob")}
                        value={dobParts}
                        onChange={(next) => {
                          setDobParts(next);
                          setBirthday(dobPartsToIso(next));
                          setBirthdayConfirmed(false);
                          if (errorField === "dob") setError("");
                        }}
                        minimumAge={CUSTOMER_MIN_AGE}
                        refusal={dobState === "under_age" ? underAgeMessage(CUSTOMER_MIN_AGE, locale) : undefined}
                        // The live "not a real date" hint, or - after Continue -
                        // the "enter your date of birth" message. Either way the
                        // selects are marked invalid and described by it, so the
                        // focus code in save() lands on the day select.
                        error={dobState === "invalid" ? dobInvalidMessage(locale) : errorField === "dob" ? error : undefined}
                      />
                      {dobState === "ok" && (
                        <div className="mt-3">
                          <p className="mb-2 text-sm font-semibold text-accent-ink">{formatAgeFromDob(birthday, locale)}</p>
                          <label htmlFor="confirm-birthday" className="flex min-h-[44px] items-center gap-2.5 text-sm font-medium text-gray-700 cursor-pointer">
                            <input
                              id="confirm-birthday"
                              {...invalidProps("confirm")}
                              type="checkbox"
                              checked={birthdayConfirmed}
                              onChange={(e) => setBirthdayConfirmed(e.target.checked)}
                              className="h-4 w-4 rounded accent-black"
                              required
                            />
                            <span>{t("onboarding.confirmBirthday")}</span>
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <details className="rounded-xl border border-gray-200 p-4">
                <summary className="cursor-pointer text-sm font-semibold">{t("flow.photo")}</summary>
                <div className="mt-4">
                  <AvatarPicker value={avatar} onChange={setAvatar} onError={setError} personName={name || "T"} />
                </div>
              </details>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-7">
              <div><h2 className="text-2xl font-bold">{t("onboarding.step2.title")}</h2><p className="mt-1 text-sm text-gray-500">{t("onboarding.step2.subtitle")}</p></div>
              <ChoiceGrid options={serviceCategories.map((item: string) => ({ value: item, label: categoryLabel(item) }))} selected={services} onToggle={(value) => toggle(value, services, setServices)} />
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-2xl font-bold">{t("flow.step3.title")}</h2>
                <p className="mt-1 text-sm text-gray-600">{t("flow.step3.subtitle")}</p>
              </div>

              <LocationPicker
                idPrefix="customer-onboarding"
                value={{ country, city, area, postcodes }}
                onChange={(next) => {
                  const pickedCountry = next.country !== country;
                  if (pickedCountry) setCountryChosen(true);
                  // A typed city that is on another country's list moves the
                  // country with it, unless she chose the country herself.
                  const cityCountry = !pickedCountry && !countryChosen && next.city !== city ? countryForCity(next.city, next.country) : null;
                  setCountry(cityCountry ?? next.country);
                  setCity(next.city);
                  setArea(next.area);
                  setPostcodes(next.postcodes);
                  setPostcode(next.postcodes[0] ?? "");
                }}
                postcodeDraft={postcodeDraft}
                onPostcodeDraftChange={setPostcodeDraft}
              />

              {/* Also a "where" question, so it lives on this step. */}
              <div>
                <h3 className="font-bold">{t("flow.step3.where")}</h3>
                <p className="mb-3 mt-1 text-sm text-gray-600">{t("flow.step3.whereHint")}</p>
                <ChoiceGrid options={deliveryOptions.map((item) => ({ value: item.id, label: t(item.labelKey) }))} selected={deliveryModes} onToggle={(value) => toggle(value as DeliveryMode, deliveryModes, setDeliveryModes)} />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-7">
              <div><h2 className="text-2xl font-bold">{t("flow.step4.title")}</h2><p className="mt-1 text-sm text-gray-600">{t("flow.step4.subtitle")}</p></div>
              <Preference title={t("flow.step4.times")} options={timeOptions.map((item) => ({ value: item.value, label: t(item.labelKey) }))} selected={preferredTimes} setSelected={setPreferredTimes} />
              <Preference title={t("flow.step4.languages")} options={languageOptions.map((item) => ({ value: item.value, label: t(item.labelKey) }))} selected={languages} setSelected={setLanguages} />

              {/* Marketing consent: opt-in only, one checkbox per channel. It
                  mirrors the choice made on the sign-up form (see loadProfile),
                  and sits on the optional last step rather than among the
                  required details of step 1. */}
              <div>
                <h3 className="mb-1 font-bold">{t("flow.step4.news")}</h3>
                <label htmlFor="marketing-email-opt-in" className="flex min-h-[44px] items-center gap-3 text-sm font-medium text-gray-700 cursor-pointer">
                  <input
                    id="marketing-email-opt-in"
                    type="checkbox"
                    checked={marketingEmailOptIn}
                    onChange={(e) => { setMarketingEmailOptIn(e.target.checked); setMarketingTouched(true); }}
                    className="h-5 w-5 shrink-0 rounded accent-black"
                  />
                  <span>{t("marketing.emailOptIn")}</span>
                </label>
                <label htmlFor="marketing-sms-opt-in" className="flex min-h-[44px] items-center gap-3 text-sm font-medium text-gray-700 cursor-pointer">
                  <input
                    id="marketing-sms-opt-in"
                    type="checkbox"
                    checked={marketingSmsOptIn}
                    onChange={(e) => { setMarketingSmsOptIn(e.target.checked); setMarketingTouched(true); }}
                    className="h-5 w-5 shrink-0 rounded accent-black"
                  />
                  <span>{t("marketing.smsOptIn")}</span>
                </label>
                <p className="mt-1 text-xs leading-relaxed text-gray-600">{t("marketing.note")}</p>
              </div>
            </div>
          )}

          </StepTransition>

          {/* A date-of-birth problem is shown (and announced) right under the
              date selects instead, so it is not read out twice. */}
          {error && errorField !== "dob" && <div id="onboarding-error" role="alert" aria-live="assertive" className="mt-6 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
          <OnboardingActions
            step={step}
            saving={saving}
            canSkip={step > 1}
            onBack={() => { setError(""); goBack(); }}
            onSkip={() => save(step === 4, false, true)}
            onContinue={() => save(step === 4)}
            onQuickFinish={!bookingReturn && step < 4 ? () => save(true, true) : undefined}
            onFinishBookingFirst={bookingReturn ? () => save(false, true) : undefined}
          />
        </section>

        {/* Footer Notice */}
        <p className="mt-5 flex items-center justify-center gap-2 text-center text-xs text-gray-500">
          <MapPin size={14} /> {t("onboarding.countriesNotice")}
        </p>
      </div>
    </main>
  );
}

function Field({ label, value, onChange, required = false, invalid = false }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; invalid?: boolean }) {
  const id = useId();
  return <div><label htmlFor={id} className="mb-2 block text-sm font-semibold">{label}</label><input id={id} value={value} onChange={(event) => onChange(event.target.value)} className="w-full rounded-xl border border-gray-200 px-4 py-3 outline-none focus:border-black" required={required} {...(invalid ? { "aria-invalid": true, "aria-describedby": "onboarding-error" } : {})} /></div>;
}

/** `value` is what gets stored; `label` is only what the user reads. */
type Choice = { value: string; label: string };

function ChoiceGrid({ options, selected, onToggle }: { options: Choice[]; selected: string[]; onToggle: (value: string) => void }) {
  return <div className="grid grid-cols-2 gap-2 md:grid-cols-3">{options.map((option) => <button type="button" key={option.value} onClick={() => onToggle(option.value)} aria-pressed={selected.includes(option.value)} className={`flex min-h-[48px] items-center justify-between gap-1 rounded-xl border px-3 py-2 text-left text-sm font-semibold leading-tight transition sm:px-4 ${selected.includes(option.value) ? "border-black bg-black text-white" : "border-gray-200 hover:border-black"}`}>{option.label}{selected.includes(option.value) ? <Check size={16} /> : null}</button>)}</div>;
}

function Preference({ title, options, selected, setSelected }: { title: string; options: Choice[]; selected: string[]; setSelected: (value: string[]) => void }) {
  return <div><h3 className="mb-3 font-bold">{title}</h3><ChoiceGrid options={options} selected={selected} onToggle={(value) => setSelected(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value])} /></div>;
}
