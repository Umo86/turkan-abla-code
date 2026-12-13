"use client";

import { isBlankRequiredText } from "@/lib/businessFields";
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import AvatarPicker from "@/components/profile/AvatarPicker";
import SalonCardSettings from "@/components/profile/SalonCardSettings";
import { getSupabaseAccessToken, changeEmailAndSendOtp, verifyEmailOtpWithSupabase } from "@/lib/supabaseAuth";
import { deleteCurrentUserAccount } from "@/lib/auth";
import { getFriendlyErrorMessage, isWrongCodeError } from "@/lib/errors";
import { sanitizeText, assertSafe, isAtLeast16, maxDobForAge16, formatAgeFromDob, minimumAgeMessage, isValidEmail, MAX_LENGTHS } from "@/lib/validation";
import { memberSinceFrom } from "@/lib/dates";
import { readMarketingConsent } from "@/lib/marketingConsent";
import { allowedCountryCodes, serviceCategories } from "@/lib/constants";
import LocationFields from "@/components/LocationFields";
import LocationPicker from "@/components/LocationPicker";
import { canonicalAreaName } from "@/lib/locations";
import { getAppCheckHeader } from "@/lib/appCheck";
import DeleteConfirmationModal from "./DeleteConfirmationModal";
import SaveCardForm from "./SaveCardForm";
import { User, Shield, CreditCard, AlertTriangle, Check, MapPin } from "lucide-react";
import type { DeliveryMode } from "@/lib/onboarding";
import { usePhoneVerification } from "@/hooks/usePhoneVerification";
import { canonicalPhone } from "@/lib/accountIdentity";
import { useLocale, useT } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { customerMessages } from "@/lib/i18n/messages/customer";
import { peopleMessages } from "@/lib/i18n/messages/people";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { checkCustomerPostcode, postcodeExample } from "@/lib/postcode";

const messages = mergeMessages(commonMessages, customerMessages);
type MessageKey = keyof (typeof messages)["en"];

type Role = "customer" | "business" | "staff";

interface ProfilePageProps {
  role: Role;
  /** Called after a successful Personal Details save, so the parent dashboard can refresh its own copy of the profile. */
  onProfileSaved?: (data: Record<string, unknown>) => void;
}

const SUB_TABS: { id: "personal" | "security" | "billing" | "danger"; labelKey: MessageKey; icon: typeof User }[] = [
  { id: "personal", labelKey: "profile.tab.personal", icon: User },
  { id: "security", labelKey: "profile.tab.security", icon: Shield },
  { id: "billing", labelKey: "profile.tab.billing", icon: CreditCard },
  { id: "danger", labelKey: "profile.tab.danger", icon: AlertTriangle },
];

// The ids and the option `value`s are persisted in recommendation_preferences
// and compared as data, so they stay English; only `labelKey` is translated.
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
const accessibilityOptions: { value: string; labelKey: MessageKey }[] = [
  { value: "Step-free access", labelKey: "accessibility.stepFree" },
  { value: "Quiet appointment", labelKey: "accessibility.quiet" },
  { value: "Wheelchair space", labelKey: "accessibility.wheelchair" },
  { value: "Hearing support", labelKey: "accessibility.hearing" },
  { value: "Visual support", labelKey: "accessibility.visual" },
];
const timeOptions: { value: string; labelKey: MessageKey }[] = [
  { value: "Weekday mornings", labelKey: "time.weekdayMornings" },
  { value: "Weekday afternoons", labelKey: "time.weekdayAfternoons" },
  { value: "Evenings", labelKey: "time.evenings" },
  { value: "Weekends", labelKey: "time.weekends" },
];


export default function ProfilePage({ role, onProfileSaved }: ProfilePageProps) {
  const { locale } = useLocale();
  const t = useT(messages);
  const tPeople = useT(peopleMessages);
  // Stored categories are English codes ("Hair Color"); show the reader's
  // label ("Hair Colour", "Saç Boyama") - r54 E14.
  const tHome = useT(homeMessages);
  const categoryLabel = (value: string) => { const key = categoryLabelKey(value); return key ? tHome(key) : value; };
  const { celebrate } = useDelight();
  const { user } = useSupabaseUser();
  const [subTab, setSubTab] = useState<(typeof SUB_TABS)[number]["id"]>("personal");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [profile, setProfile] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(true);

  // Personal details & onboarding preference state
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [sex, setSex] = useState("");
  const [dob, setDob] = useState("");
  const [avatar, setAvatar] = useState("");
  const [addressLine, setAddressLine] = useState("");

  // Customer onboarding location hierarchy & preferences
  const [country, setCountry] = useState<string>("GB");
  const [city, setCity] = useState("London");
  const [area, setArea] = useState("");
  const [postcode, setPostcode] = useState("");
  const [postcodes, setPostcodes] = useState<string[]>([]);
  const [postcodeNotice, setPostcodeNotice] = useState("");
  // In-progress postcode text. `customCity` / `customArea` / `showCustomPostcode`
  // are gone: LocationPicker's datalist takes free text natively.
  const [postcodeDraft, setPostcodeDraft] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [deliveryModes, setDeliveryModes] = useState<DeliveryMode[]>(["physical"]);
  const [timing, setTiming] = useState<"asap" | "this_week" | "this_month" | "flexible">("flexible");
  const [preferredTimes, setPreferredTimes] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [accessibility, setAccessibility] = useState<string[]>([]);
  const [practitionerPreference, setPractitionerPreference] = useState<"no_preference" | "woman" | "man">("no_preference");

  // Marketing consent toggles. Withdrawal must be as easy as consent, so each
  // toggle saves immediately - no separate Save button to find.
  const [marketingEmail, setMarketingEmail] = useState(false);
  const [marketingSms, setMarketingSms] = useState(false);
  const [marketingSaving, setMarketingSaving] = useState(false);
  const [marketingMsg, setMarketingMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const [saving, setSaving] = useState(false);
  const [personalMsg, setPersonalMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);
  // Field message under the postcode box (business / staff branch), in the
  // page language. Customers add postcodes through LocationPicker, which
  // checks each one as it is added.
  const [postcodeError, setPostcodeError] = useState("");
  // "" when neither created_at nor extra.createdAt parses, so the chip hides.
  const memberSince = memberSinceFrom(profile, locale);

  // Security - Email OTP State
  const [newEmail, setNewEmail] = useState("");
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtp, setEmailOtp] = useState("");
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailMsg, setEmailMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Security - Phone number state. Plain contact info: the app is email-only
  // and never sends SMS, so there is no OTP step - the hook is used purely for
  // its country-code + number input state and E.164 formatting.
  const securityPhone = usePhoneVerification();
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneSaving, setPhoneSaving] = useState(false);
  const [phoneMsg, setPhoneMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Danger zone
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState("");

  // UK GDPR art. 15: one JSON file with everything the platform holds about
  // this account, served by /api/account/export.
  const handleExportData = async () => {
    setExportBusy(true);
    setExportError("");
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error(t("profile.export.failed"));
      const response = await fetch("/api/account/export", { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error(t("profile.export.failed"));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "turkan-abla-data-export.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setExportError(caught instanceof Error ? caught.message : t("profile.export.failed"));
    } finally {
      setExportBusy(false);
    }
  };

  useEffect(() => {
    const safetyTimer = setTimeout(() => {
      setLoading(false);
    }, 1500);

    const load = async () => {
      if (!user) {
        setLoading(false);
        clearTimeout(safetyTimer);
        return;
      }
      try {
        const supabase = createClient();
        const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
        if (data) {
          const extra = (data.extra && typeof data.extra === "object" ? data.extra : {}) as Record<string, any>;
          const prefs = (data.recommendation_preferences && typeof data.recommendation_preferences === "object" ? data.recommendation_preferences : {}) as Record<string, any>;
          setProfile({ ...data, ...extra });
          setName(data.display_name || (user.user_metadata?.displayName as string) || "");
          setNickname(data.nickname || "");
          setSex(extra.sex || "");
          setDob(data.date_of_birth || extra.dob || "");
          setAvatar(data.avatar || "default_t");
          setAddressLine(extra.addressLine || "");

          // A business owner already gave their country, town, postcode and
          // street address in onboarding (businesses.matching_profile/extra).
          // Reuse them instead of defaulting to United Kingdom / London and
          // asking again - and never let a reload flip Türkiye back to the UK.
          let business: { country?: string; city?: string; localArea?: string; postcode?: string; address?: string } = {};
          if (role === "business") {
            const { data: biz } = await supabase.from("businesses").select("matching_profile, extra").eq("id", user.id).maybeSingle();
            const matching = (biz?.matching_profile && typeof biz.matching_profile === "object" ? biz.matching_profile : {}) as Record<string, any>;
            const bizExtra = (biz?.extra && typeof biz.extra === "object" ? biz.extra : {}) as Record<string, any>;
            business = {
              country: typeof matching.country === "string" ? matching.country : undefined,
              city: typeof matching.city === "string" ? matching.city : undefined,
              localArea: typeof matching.localArea === "string" ? matching.localArea : undefined,
              postcode: typeof matching.postcode === "string" ? matching.postcode : undefined,
              address: typeof bizExtra.businessAddress === "string" ? bizExtra.businessAddress : undefined,
            };
            if (!extra.addressLine && business.address) setAddressLine(business.address);
          }

          // Load onboarding location & preference fields
          setCountry(
            (typeof prefs.country === "string" && prefs.country) ||
            (typeof extra.country === "string" && extra.country) ||
            business.country ||
            "GB"
          );
          const loadedCity = prefs.city || extra.location || business.city || (role === "customer" ? "London" : "");
          setCity(loadedCity);
          const loadedArea = prefs.area || (extra.matchingProfile?.localArea as string) || extra.localArea || business.localArea || "";
          setArea(loadedArea);
          setPostcode(prefs.postcode || extra.postcode || business.postcode || "");
          setPostcodes(prefs.postcodes || (prefs.postcode ? [prefs.postcode] : []));
          setInterests(extra.interests || prefs.services || []);
          // Marketing consent - the stored record via the shared reader, so a
          // legacy pre-rework boolean shows as its quarantined mapping and the
          // first save here converts it into a real, dated "settings" record.
          {
            const consent = readMarketingConsent(extra);
            setMarketingEmail(consent?.email === true && !consent.withdrawnAt);
            setMarketingSms(consent?.sms === true && !consent.withdrawnAt);
          }
          setDeliveryModes(prefs.deliveryModes || ["physical"]);
          setTiming(prefs.timing || "flexible");
          setPreferredTimes(prefs.preferredTimes || []);
          setLanguages(prefs.languages || []);
          setAccessibility(prefs.accessibility || []);
          setPractitionerPreference(
            prefs.practitionerPreference === "non_binary" ? "no_preference" : prefs.practitionerPreference || "no_preference"
          );
        } else {
          setName((user.user_metadata?.displayName as string) || "");
        }
      } catch (err) {
        console.error("Error loading profile:", err);
      } finally {
        clearTimeout(safetyTimer);
        setLoading(false);
      }
    };
    void load();

    return () => {
      clearTimeout(safetyTimer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Cooldown timers
  useEffect(() => {
    if (emailCooldown <= 0) return;
    const timer = setTimeout(() => setEmailCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(timer);
  }, [emailCooldown]);


  const toggle = <T extends string>(value: T, values: T[], setter: (next: T[]) => void) => {
    setter(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  };


  const [nameError, setNameError] = useState("");

  const handleSavePersonal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setPersonalMsg(null);

    const cleanName = sanitizeText(name, MAX_LENGTHS.name);
    const cleanNickname = sanitizeText(nickname, MAX_LENGTHS.nickname);
    const cleanAddress = sanitizeText(addressLine, MAX_LENGTHS.addressLine);

    if (isBlankRequiredText(cleanName, true)) {
      // r28: also under the field itself, and nothing is sent.
      setNameError(t("profile.msg.nameRequired"));
      setPersonalMsg({ text: t("profile.msg.nameRequired"), type: "error" });
      document.getElementById("profile-full-name")?.focus();
      return;
    }
    setNameError("");
    if (!assertSafe(name) || !assertSafe(nickname) || !assertSafe(addressLine)) {
      setPersonalMsg({ text: t("profile.msg.disallowed"), type: "error" });
      return;
    }
    // Customers must have a DOB. The old `if (dob && ...)` meant clearing the
    // field skipped the age check entirely.
    if (role === "customer" && !dob) {
      setPersonalMsg({ text: t("profile.msg.dobRequired"), type: "error" });
      return;
    }
    if (dob && !isAtLeast16(dob)) {
      setPersonalMsg({ text: minimumAgeMessage(16, locale), type: "error" });
      return;
    }

    // No "OTHER" sentinel any more - LocationPicker's datalist takes free text.
    const effectiveCity = city.trim();
    const effectiveArea = canonicalAreaName(area);
    // Optional, but if typed it must be a postcode for the chosen country;
    // stored in its normal form ("e8 3dl" -> "E8 3DL"). The route checks again.
    const checkedPostcode = role === "customer" ? { ok: true as const, value: postcode } : checkCustomerPostcode(country, postcode);
    if (!checkedPostcode.ok) {
      const message = country === "GB" ? tPeople("location.postcodeInvalidGb") : country === "TR" ? tPeople("location.postcodeInvalidTr") : tPeople("location.postcodeInvalidOther", { example: postcodeExample(country) }).replace(/\s*(Example|Örnek):\s*$/u, "");
      setPostcodeError(message);
      setPersonalMsg({ text: message, type: "error" });
      return;
    }
    setPostcodeError("");
    if (role !== "customer" && checkedPostcode.value !== postcode) setPostcode(checkedPostcode.value);
    const resolvedPostcodes = postcodes.length > 0 ? postcodes : (checkedPostcode.value ? [checkedPostcode.value] : []);

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: cleanName,
        nickname: cleanNickname,
        location: effectiveCity,
        postcode: resolvedPostcodes[0] || checkedPostcode.value || "",
        addressLine: cleanAddress,
        avatar,
        ...(role === "staff" ? { sex } : {}),
      };

      if (role === "customer") {
        const userPreferences = {
          schemaVersion: 1,
          services: interests,
          country,
          city: effectiveCity,
          area: effectiveArea,
          postcode: resolvedPostcodes[0] || checkedPostcode.value || "",
          postcodes: resolvedPostcodes,
          deliveryModes,
          timing,
          preferredTimes,
          languages,
          accessibility,
          practitionerPreference,
        };

        const token = await getSupabaseAccessToken();
        try {
          await fetch("/api/account/onboarding", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
            body: JSON.stringify({
              step: 4,
              completed: true,
              completedSteps: [1, 2, 3, 4],
              data: {
                displayName: cleanName,
                nickname: cleanNickname,
                avatar,
                dateOfBirth: dob || undefined,
                recommendationPreferences: userPreferences,
              },
            }),
          });
        } catch (apiErr) {
          console.warn("API profile update notice:", apiErr);
        }

        // Saved through POST /api/account/profile: public.profiles has no
        // client write policy, so a browser-side profiles.update() returns 200
        // and silently writes nothing. The route runs with the service role
        // behind a field allowlist and merges `extra` server-side.
        const profileResponse = await fetch("/api/account/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
          body: JSON.stringify({
            displayName: cleanName,
            nickname: cleanNickname,
            avatar,
            dateOfBirth: dob || null,
            recommendationPreferences: userPreferences,
            interests,
            addressLine: cleanAddress,
            area: effectiveArea,
            location: effectiveCity,
            postcode: resolvedPostcodes[0] || checkedPostcode.value || "",
          }),
        });
        if (!profileResponse.ok) {
          const result = await profileResponse.json().catch(() => ({}));
          throw new Error(result.error || t("profile.msg.saveFailed"));
        }

        Object.assign(payload, { interests, location: effectiveCity, postcode: resolvedPostcodes[0] || checkedPostcode.value || "" });
      } else {
        payload.dob = dob;
        payload.country = country;
        payload.localArea = effectiveArea;
        payload.matchingProfile = { localArea: effectiveArea };

        // Same service-role save path as the customer branch above: this
        // branch previously wrote profiles from the browser, which RLS
        // silently rejects, so business/staff personal details never saved.
        const token = await getSupabaseAccessToken();
        const profileResponse = await fetch("/api/account/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
          body: JSON.stringify({
            displayName: cleanName,
            nickname: cleanNickname,
            avatar,
            dateOfBirth: dob || null,
            ...(role === "business" ? {} : { sex }),
            // Saved now, so a reload no longer reverts Türkiye to the UK.
            country,
            location: effectiveCity,
            postcode: resolvedPostcodes[0] || checkedPostcode.value || "",
            addressLine: cleanAddress,
            localArea: effectiveArea,
          }),
        });
        if (!profileResponse.ok) {
          const result = await profileResponse.json().catch(() => ({}));
          throw new Error(result.error || t("profile.msg.saveFailed"));
        }
      }

      // Customers only - this component is also mounted in the business and
      // staff dashboards, which get no celebrations.
      if (role === "customer") {
        const newPhoto = Boolean(avatar) && avatar !== "default_t" && avatar !== (profile?.avatar || "default_t");
        celebrate(newPhoto ? "profile_photo_updated" : "profile_updated");
      }
      setProfile((p) => ({ ...(p || {}), ...payload }));
      setPersonalMsg({ text: t("profile.msg.saved"), type: "success" });
      onProfileSaved?.(payload);
    } catch (err) {
      setPersonalMsg({ text: getFriendlyErrorMessage(err, t("profile.msg.saveFailed"), locale), type: "error" });
    } finally {
      setSaving(false);
    }
  };

  /**
   * Saves a marketing-consent change the moment a toggle flips. Optimistic UI
   * with a rollback: withdrawal especially must FEEL instant, but the stored
   * record is what counts, so a failed save puts the toggle back and says so.
   */
  const saveMarketingConsent = async (email: boolean, sms: boolean) => {
    const prevEmail = marketingEmail;
    const prevSms = marketingSms;
    setMarketingEmail(email);
    setMarketingSms(sms);
    setMarketingSaving(true);
    setMarketingMsg(null);
    try {
      const token = await getSupabaseAccessToken();
      const response = await fetch("/api/account/marketing-consent", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
        body: JSON.stringify({ email, sms }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || t("profile.marketing.saveFailed"));
      setMarketingMsg({ text: t("profile.marketing.saved"), type: "success" });
    } catch (err) {
      setMarketingEmail(prevEmail);
      setMarketingSms(prevSms);
      setMarketingMsg({ text: getFriendlyErrorMessage(err, t("profile.marketing.saveFailed"), locale), type: "error" });
    } finally {
      setMarketingSaving(false);
    }
  };

  // Request Email OTP Code
  const handleRequestEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailMsg(null);
    const cleanEmail = sanitizeText(newEmail).trim();
    if (!isValidEmail(cleanEmail)) {
      setEmailMsg({ text: t("auth.error.invalidEmail"), type: "error" });
      return;
    }
    setEmailLoading(true);
    try {
      // The user is signed in, so this is a genuine email change: Supabase sends
      // an 'email_change' code to the new address. The old code called the
      // signup resend here, which could only ever fail for an address that has
      // no pending signup.
      await changeEmailAndSendOtp(cleanEmail);
      setEmailOtpSent(true);
      setEmailCooldown(60);
      setEmailMsg({ text: t("profile.email.sent", { email: cleanEmail }), type: "success" });
    } catch (err) {
      setEmailMsg({ text: getFriendlyErrorMessage(err, t("profile.email.sendFailed"), locale), type: "error" });
    } finally {
      setEmailLoading(false);
    }
  };

  // Verify Email OTP Code & Apply Update
  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailMsg(null);
    if (!emailOtp.trim() || emailOtp.trim().length < 6) {
      setEmailMsg({ text: t("profile.email.otpRequired"), type: "error" });
      return;
    }
    setEmailLoading(true);
    try {
      const cleanEmail = sanitizeText(newEmail).trim();
      await verifyEmailOtpWithSupabase(cleanEmail, emailOtp.trim(), "email_change");

      // profiles.email / email_verified are written by the auth trigger in
      // 0002_auth_profile_trigger.sql once auth.users.email_confirmed_at moves.
      // The browser must not set its own verification flags (and no longer can:
      // 0002 revokes UPDATE on those columns).
      setProfile((p) => (p ? { ...p, email: cleanEmail } : p));
      setEmailMsg({ text: t("profile.email.updated"), type: "success" });
      setEmailOtpSent(false);
      setEmailOtp("");
      setNewEmail("");
    } catch (err) {
      setEmailMsg({ text: isWrongCodeError(err) ? t("login.code.wrongOrExpired") : getFriendlyErrorMessage(err, t("profile.email.verifyFailed"), locale), type: "error" });
    } finally {
      setEmailLoading(false);
    }
  };

  // Save the new mobile number. Plain contact info - no SMS OTP is dispatched
  // (email-only app), so this goes straight through POST /api/account/profile,
  // which validates the number and writes profiles.phone_number with the
  // service role (client-side profiles writes are RLS no-ops).
  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneMsg(null);
    setPhoneSaving(true);
    try {
      // "+44 7700 900456" typed with +44 selected used to become
      // "+44+447700900456" and be refused (QA M1): a number typed with its
      // own code is taken as it is; either way one canonical E.164 form.
      const typed = securityPhone.phoneNumber.trim();
      const formatted = canonicalPhone(/^(\+|00)/.test(typed) ? typed : securityPhone.formattedPhone()) || securityPhone.formattedPhone();
      const token = await getSupabaseAccessToken();
      const response = await fetch("/api/account/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
        body: JSON.stringify({ phoneNumber: formatted }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || t("profile.phone.saveFailed"));

      setProfile((p) => (p ? { ...p, phoneNumber: formatted, phone_number: formatted } : p));
      setPhoneMsg({ text: t("profile.phone.saved"), type: "success" });
      if (role === "customer") celebrate("profile_updated");
      setEditingPhone(false);
      securityPhone.reset();
    } catch (err) {
      setPhoneMsg({ text: getFriendlyErrorMessage(err, t("profile.phone.saveFailed"), locale), type: "error" });
    } finally {
      setPhoneSaving(false);
    }
  };

  const [accountDeleted, setAccountDeleted] = useState(false);
  // Round 5 (G2): unused sold deals / gift cards a deletion would not refund.
  const [unusedSales, setUnusedSales] = useState<{ vouchers: number; giftCards: number } | null>(null);
  useEffect(() => {
    if (role !== "business" || !user) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const res = await fetch("/api/account/delete", { headers: { Authorization: `Bearer ${token}` } });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!cancelled && res.ok) setUnusedSales({ vouchers: Number(data.unusedVouchers) || 0, giftCards: Number(data.giftCardsWithBalance) || 0 });
      } catch {
        // The warning is a courtesy: the deletion itself is unaffected.
      }
    })();
    return () => { cancelled = true; };
  }, [role, user]);
  const performDelete = async () => {
    setDeleteError("");
    try {
      if (user) {
        await deleteCurrentUserAccount();
      }
      // Say it is done before leaving (QA L2: it just landed on the home page).
      setAccountDeleted(true);
      window.setTimeout(() => { window.location.href = "/"; }, 3500);
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : t("profile.danger.failed"));
    }
  };

  if (loading) {
    return <div className="animate-pulse text-gray-500 text-sm">{t("profile.loading")}</div>;
  }
  if (accountDeleted) {
    return (
      <div role="status" className="max-w-xl rounded-2xl border border-green-200 bg-green-50 p-6 text-green-900">
        <p className="font-bold">{t("profile.danger.deletedTitle")}</p>
        <p className="mt-1 text-sm">{t("profile.danger.deletedBody")}</p>
        <Link href="/" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-black px-4 text-sm font-bold text-white btn-hover">{t("profile.danger.deletedHome")}</Link>
      </div>
    );
  }

  return (
    <div className="max-w-4xl animate-in fade-in duration-500 space-y-8">
      <div id="recaptcha-container-profile"></div>

      {/* r43: on a phone the row bleeds to the screen edge and fades out on
          the right, so it reads as "scroll for more" instead of looking cut. */}
      <div className="relative -mx-4 md:mx-0">
      <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-black/[.08] px-4 pr-12 md:px-0 md:pr-0">
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id)}
              aria-pressed={subTab === tab.id}
              className={`min-h-[48px] px-3 text-[15px] border-b-2 -mb-px transition flex items-center gap-2 whitespace-nowrap ${
                subTab === tab.id ? "border-ink text-ink font-semibold" : "border-transparent text-gray-600 hover:text-gray-900"
              }`}
            >
              <Icon size={16} aria-hidden="true" /> {t(tab.labelKey)}
            </button>
          );
        })}
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-cream to-transparent md:hidden" />
      </div>

      {subTab === "personal" && (
        <form id="personal-details" onSubmit={handleSavePersonal} className="scroll-mt-24 space-y-8">
          {/* Section 1: Essentials & Profile Picture */}
          <div className="bg-white rounded-3xl p-5 sm:p-8 border border-gray-100 shadow-sm space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-2xl font-playfair font-bold text-gray-900">{t("profile.essentials.title")}</h2>
                <p className="mt-1 text-sm text-gray-500">{t("profile.essentials.subtitle")}</p>
              </div>
              {memberSince && (
                <span className="rounded bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-500">
                  {t("dashboard.memberSince", { date: memberSince })}
                </span>
              )}
            </div>

            <AvatarPicker value={avatar} onChange={setAvatar} onError={(message) => setPersonalMsg(message ? { text: message, type: "error" } : null)} personName={name || "T"} />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="profile-full-name" className="block text-sm font-semibold text-gray-700 mb-2">{t("profile.field.fullName")}</label>
                <input id="profile-full-name" autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); setNameError(""); }} maxLength={MAX_LENGTHS.name} aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? "profile-full-name-error" : undefined} className={`w-full px-4 py-3 rounded-xl border focus:border-black outline-none ${nameError ? "border-red-500" : "border-gray-200"}`} required />
                {nameError && <p id="profile-full-name-error" role="alert" className="mt-1 text-sm font-semibold text-red-600">{nameError}</p>}
              </div>
              <div>
                <label htmlFor="profile-nickname" className="block text-sm font-semibold text-gray-700 mb-2">{t("profile.field.nickname")}</label>
                <input id="profile-nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={MAX_LENGTHS.nickname} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none" />
              </div>
              <div>
                <label htmlFor="profile-dob" className="block text-sm font-semibold text-gray-700 mb-2">{t("profile.field.dob")}</label>
                <input
                  id="profile-dob"
                  type="date"
                  value={dob}
                  max={maxDobForAge16()}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none"
                />
                {dob && (
                  <div className="mt-2">
                    {!isAtLeast16(dob) ? (
                      <p role="alert" className="text-xs font-semibold text-red-600 p-2.5 rounded-lg bg-red-50 border border-red-100">
                        {minimumAgeMessage(16, locale)}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-accent-ink">{formatAgeFromDob(dob, locale)}</p>
                    )}
                  </div>
                )}
              </div>
              {/* Not asked of a business owner: it plays no part in running a
                  business account (customers choose a practitioner, not an owner). */}
              {role === "staff" && <div>
                <label htmlFor="profile-sex" className="block text-sm font-semibold text-gray-700 mb-2">{t("profile.field.sex")}</label>
                {/* The option VALUES are stored on the profile, so they stay English. */}
                <select id="profile-sex" value={sex} onChange={(e) => setSex(e.target.value)} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none bg-white">
                  <option value="">{t("profile.sex.select")}</option>
                  <option value="Female">{t("profile.sex.female")}</option>
                  <option value="Male">{t("profile.sex.male")}</option>
                  <option value="Other">{t("profile.sex.other")}</option>
                </select>
              </div>}
            </div>
          </div>

          {/* Section 2: Location, Postcode & Timing (Matching Onboarding Dropdowns) */}
          <div className="bg-white rounded-3xl p-5 sm:p-8 border border-gray-100 shadow-sm space-y-6">
            <div>
              <h2 className="text-2xl font-playfair font-bold text-gray-900">{t(role === "customer" ? "profile.location.title" : "profile.location.titleBusiness")}</h2>
              <p className="mt-1 text-sm text-gray-500">{t(role === "customer" ? "profile.location.subtitle" : "profile.location.subtitleBusiness")}</p>
            </div>

            {role === "customer" ? (
              <div className="space-y-6">
                <LocationPicker
                  idPrefix="profile"
                  value={{ country, city, area, postcodes }}
                  onChange={(next) => {
                    // A new town clears the old town's postcodes: say so
                    // instead of doing it silently (QA L10).
                    setPostcodeNotice(postcodes.length > 0 && next.postcodes.length === 0 && (next.city !== city || next.country !== country) ? t("profile.location.postcodesCleared", { codes: postcodes.join(", ") }) : "");
                    setCountry(next.country);
                    setCity(next.city);
                    setArea(next.area);
                    setPostcodes(next.postcodes);
                    setPostcode(next.postcodes[0] ?? "");
                  }}
                  postcodeDraft={postcodeDraft}
                  onPostcodeDraftChange={setPostcodeDraft}
                />
                {postcodeNotice && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{postcodeNotice}</p>}

                <div className="grid gap-5 md:grid-cols-2">
                  <div>
                    <label htmlFor="profile-timing-select" className="mb-2 block text-sm font-semibold text-gray-700">{t("profile.howSoon")}</label>
                    <select
                      id="profile-timing-select"
                      value={timing}
                      onChange={(e) => setTiming(e.target.value as any)}
                      className="w-full rounded-xl border border-gray-200 px-4 py-3 bg-white outline-none focus:border-black"
                    >
                      <option value="asap">{t("timing.asap")}</option>
                      <option value="this_week">{t("timing.thisWeek")}</option>
                      <option value="this_month">{t("timing.thisMonth")}</option>
                      <option value="flexible">{t("timing.flexible")}</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="profile-address-customer" className="block text-sm font-semibold text-gray-700 mb-2">{t("profile.addressLine")}</label>
                    <input
                      id="profile-address-customer"
                      value={addressLine}
                      onChange={(e) => setAddressLine(e.target.value)}
                      maxLength={MAX_LENGTHS.addressLine}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none"
                      placeholder={t("profile.addressPlaceholder")}
                    />
                  </div>
                </div>

                {/* Onboarding Active Countries Notice */}
                <p className="mt-3 flex items-center justify-center gap-2 text-center text-xs text-gray-500">
                  <MapPin size={14} /> {t("onboarding.countriesNotice")}
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <LocationFields
                  variant="boxed"
                  country={country}
                  onCountryChange={(code) => setCountry(code)}
                  city={city}
                  onCityChange={setCity}
                  localArea={area}
                  onLocalAreaChange={setArea}
                  postcode={postcode}
                  onPostcodeChange={(value) => { setPostcode(value); setPostcodeError(""); }}
                  postcodeError={postcodeError}
                />
                {/* The banner asks for an address, so the form must have one. */}
                <div>
                  <label htmlFor="profile-address-line" className="block text-sm font-semibold text-gray-700 mb-2">{t("profile.addressLineBusiness")}</label>
                  <input
                    id="profile-address-line"
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                    maxLength={MAX_LENGTHS.addressLine}
                    autoComplete="street-address"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none"
                    placeholder={t("profile.addressPlaceholder")}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Services & Location Options (Matching Onboarding) */}
          {role === "customer" && (
            <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm space-y-6">
              <div>
                <h2 className="text-2xl font-playfair font-bold text-gray-900">{t("profile.services.title")}</h2>
                <p className="mt-1 text-sm text-gray-500">{t("profile.services.subtitle")}</p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-3">{t("profile.serviceInterests")}</label>
                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {serviceCategories.map((cat) => (
                    <button
                      type="button"
                      key={cat}
                      onClick={() => toggle(cat, interests, setInterests)}
                      aria-pressed={interests.includes(cat)}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition ${
                        interests.includes(cat) ? "border-black bg-black text-white" : "border-gray-200 hover:border-black text-gray-700"
                      }`}
                    >
                      {categoryLabel(cat)}
                      {interests.includes(cat) && <Check size={16} />}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-3">{t("onboarding.whereService")}</label>
                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {deliveryOptions.map((opt) => (
                    <button
                      type="button"
                      key={opt.id}
                      onClick={() => toggle(opt.id, deliveryModes, setDeliveryModes)}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition ${
                        deliveryModes.includes(opt.id) ? "border-black bg-black text-white" : "border-gray-200 hover:border-black text-gray-700"
                      }`}
                    >
                      {t(opt.labelKey)}
                      {deliveryModes.includes(opt.id) && <Check size={16} />}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Section 4: Comfort & Practitioner Preferences */}
          {role === "customer" && (
            <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm space-y-6">
              <div>
                <h2 className="text-2xl font-playfair font-bold text-gray-900">{t("profile.comfort.title")}</h2>
                <p className="mt-1 text-sm text-gray-500">{t("profile.comfort.subtitle")}</p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-3">{t("prefs.preferredTimes")}</label>
                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {timeOptions.map((opt) => (
                    <button
                      type="button"
                      key={opt.value}
                      onClick={() => toggle(opt.value, preferredTimes, setPreferredTimes)}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition ${
                        preferredTimes.includes(opt.value) ? "border-black bg-black text-white" : "border-gray-200 hover:border-black text-gray-700"
                      }`}
                    >
                      {t(opt.labelKey)}
                      {preferredTimes.includes(opt.value) && <Check size={16} />}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-3">{t("prefs.languages")}</label>
                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {languageOptions.map((opt) => (
                    <button
                      type="button"
                      key={opt.value}
                      onClick={() => toggle(opt.value, languages, setLanguages)}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition ${
                        languages.includes(opt.value) ? "border-black bg-black text-white" : "border-gray-200 hover:border-black text-gray-700"
                      }`}
                    >
                      {t(opt.labelKey)}
                      {languages.includes(opt.value) && <Check size={16} />}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-3">{t("prefs.accessibility")}</label>
                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {accessibilityOptions.map((opt) => (
                    <button
                      type="button"
                      key={opt.value}
                      onClick={() => toggle(opt.value, accessibility, setAccessibility)}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition ${
                        accessibility.includes(opt.value) ? "border-black bg-black text-white" : "border-gray-200 hover:border-black text-gray-700"
                      }`}
                    >
                      {t(opt.labelKey)}
                      {accessibility.includes(opt.value) && <Check size={16} />}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-semibold text-gray-700">{t("prefs.practitioner")}</label>
                <select
                  value={practitionerPreference}
                  onChange={(e) => setPractitionerPreference(e.target.value as any)}
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 bg-white outline-none focus:border-black"
                >
                  <option value="no_preference">{t("practitioner.noPreference")}</option>
                  <option value="woman">{t("practitioner.woman")}</option>
                  <option value="man">{t("practitioner.man")}</option>
                </select>
              </div>
            </div>
          )}

          {personalMsg && (
            <div className={`p-4 rounded-xl text-sm font-medium ${personalMsg.type === "success" ? "bg-green-50 text-green-800 border border-green-100" : "bg-red-50 text-red-800 border border-red-100"}`}>
              {personalMsg.text}
            </div>
          )}

          <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] md:bottom-0 z-20 -mx-4 flex justify-end border-t border-gray-100 bg-white/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pt-2">
            <button type="submit" disabled={saving} className="btn-rose w-full sm:w-auto disabled:opacity-50">
              {saving ? t("profile.saving") : t("profile.save")}
            </button>
          </div>

          {/* Marketing preferences. OUTSIDE the form's save flow on purpose:
              each toggle saves the moment it changes, because withdrawal has
              to be one action - as easy as consenting was (UK GDPR). */}
          <div className="rounded-2xl border border-gray-200 bg-white p-6 space-y-4">
            <div>
              <h3 className="font-bold">{t("profile.marketing.title")}</h3>
              <p className="mt-1 text-sm text-gray-500">{t("profile.marketing.description")}</p>
            </div>
            <label htmlFor="profile-marketing-email" className="flex items-center gap-3 text-sm font-medium text-gray-700 cursor-pointer">
              <input
                id="profile-marketing-email"
                type="checkbox"
                checked={marketingEmail}
                disabled={marketingSaving}
                onChange={(e) => saveMarketingConsent(e.target.checked, marketingSms)}
                className="h-4 w-4 rounded accent-black"
              />
              <span>{t("profile.marketing.email")}</span>
            </label>
            <label htmlFor="profile-marketing-sms" className="flex items-center gap-3 text-sm font-medium text-gray-700 cursor-pointer">
              <input
                id="profile-marketing-sms"
                type="checkbox"
                checked={marketingSms}
                disabled={marketingSaving}
                onChange={(e) => saveMarketingConsent(marketingEmail, e.target.checked)}
                className="h-4 w-4 rounded accent-black"
              />
              <span>{t("profile.marketing.sms")}</span>
            </label>
            {marketingMsg && (
              <p role={marketingMsg.type === "error" ? "alert" : "status"} className={`text-sm font-medium ${marketingMsg.type === "success" ? "text-green-700" : "text-red-700"}`}>
                {marketingMsg.text}
              </p>
            )}
          </div>
        </form>
      )}

      {/* r39: the private profile salons see, the customer's notes for them,
          and a preview. Its own form: notes save separately. */}
      {subTab === "personal" && role === "customer" && <SalonCardSettings className="mt-8" />}

      {subTab === "security" && (
        <div className="space-y-8">
          {/* Email Section */}
          <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-playfair font-bold text-gray-900">{t("profile.email.title")}</h3>
                <p className="text-sm text-gray-500 mt-1">{t("profile.email.subtitle")}</p>
              </div>
              <span className={`px-3 py-1 rounded text-xs font-bold ${user?.email_confirmed_at ? "bg-green-50 text-green-700 border border-green-200" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
                {user?.email_confirmed_at ? t("profile.email.verified") : t("profile.email.unverified")}
              </span>
            </div>

            <div className="bg-gray-50 p-4 rounded-xl flex justify-between items-center">
              <div>
                <p className="text-xs uppercase tracking-wider text-gray-500 font-semibold">{t("profile.email.current")}</p>
                <p className="text-gray-900 font-medium mt-0.5">{user?.email}</p>
              </div>
            </div>

            {emailMsg && (
              <div className={`p-4 rounded-xl text-sm font-medium ${emailMsg.type === "success" ? "bg-green-50 text-green-800 border border-green-100" : "bg-red-50 text-red-800 border border-red-100"}`}>
                {emailMsg.text}
              </div>
            )}

            {!emailOtpSent ? (
              <form onSubmit={handleRequestEmailOtp} className="space-y-4 max-w-md">
                <div>
                  <label htmlFor="security-new-email" className="block text-sm font-semibold text-gray-700 mb-2">{t("profile.email.new")}</label>
                  <input
                    id="security-new-email"
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder={t("profile.email.newPlaceholder")}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={emailLoading || !newEmail.trim()}
                  className="px-6 py-3 bg-black text-white rounded-xl font-bold disabled:opacity-50 transition text-sm shadow-sm btn-hover"
                >
                  {emailLoading ? t("profile.email.sending") : t("profile.email.sendCode")}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyEmailOtp} className="space-y-4 max-w-md bg-gray-50 p-6 rounded-2xl border border-gray-200">
                <div>
                  <h4 className="text-base font-bold text-gray-900 mb-1">{t("profile.email.otpTitle")}</h4>
                  <p className="text-xs text-gray-600 mb-3">
                    {t("profile.email.otpBody", { email: newEmail })}
                  </p>
                  <input
                    id="security-email-otp"
                    type="text"
                    maxLength={6}
                    value={emailOtp}
                    onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="123456"
                    className="w-full text-center text-3xl font-mono tracking-widest py-3 rounded-xl border border-gray-300 focus:border-black bg-white outline-none"
                    required
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={emailLoading || emailOtp.length < 6}
                    className="flex-1 px-5 py-3 bg-black text-white rounded-xl font-bold disabled:opacity-50 transition text-sm shadow-sm btn-hover"
                  >
                    {emailLoading ? t("profile.email.verifying") : t("profile.email.verifySubmit")}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleRequestEmailOtp(e)}
                    disabled={emailCooldown > 0 || emailLoading}
                    className="px-4 py-3 border border-gray-300 bg-white text-gray-700 rounded-xl font-semibold disabled:opacity-50 text-xs btn-hover"
                  >
                    {emailCooldown > 0 ? t("profile.email.resendIn", { seconds: emailCooldown }) : t("profile.email.resend")}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setEmailOtpSent(false); setEmailOtp(""); setEmailMsg(null); }}
                    className="px-4 py-3 text-xs font-semibold text-gray-500 hover:text-black"
                  >
                    {t("action.cancel")}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Phone Number Section */}
          <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-playfair font-bold text-gray-900">{t("profile.phone.title")}</h3>
                <p className="text-sm text-gray-500 mt-1">{t("profile.phone.subtitle")}</p>
              </div>
            </div>

            <div className="bg-gray-50 p-4 rounded-xl flex justify-between items-center">
              <div>
                <p className="text-xs uppercase tracking-wider text-gray-500 font-semibold">{t("profile.phone.registered")}</p>
                <p className="text-gray-900 font-medium mt-0.5">{profile?.phoneNumber || profile?.phone_number || user?.phone || t("profile.phone.notSet")}</p>
              </div>
              {!editingPhone && (
                <button
                  type="button"
                  onClick={() => setEditingPhone(true)}
                  className="px-4 py-2 bg-black text-white text-xs font-bold rounded-xl transition btn-hover"
                >
                  {t("profile.phone.change")}
                </button>
              )}
            </div>

            {phoneMsg && (
              <div className={`p-4 rounded-xl text-sm font-medium ${phoneMsg.type === "success" ? "bg-green-50 text-green-800 border border-green-100" : "bg-red-50 text-red-800 border border-red-100"}`}>
                {phoneMsg.text}
              </div>
            )}

            {editingPhone && (
              <form onSubmit={handleSavePhone} className="space-y-4 max-w-md bg-gray-50 p-6 rounded-2xl border border-gray-200">
                <h4 className="text-base font-bold text-gray-900 mb-2">{t("profile.phone.newTitle")}</h4>
                <div className="flex gap-2">
                  <select
                    aria-label={t("auth.field.countryCode")}
                    value={securityPhone.countryCode}
                    onChange={(e) => securityPhone.setCountryCode(e.target.value)}
                    className="rounded-xl border border-gray-300 px-3 py-3 text-sm bg-white outline-none"
                  >
                    {allowedCountryCodes.map((item) => (
                      <option key={`${item.label}-${item.code}`} value={item.code}>{item.flag} {item.code}</option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    value={securityPhone.phoneNumber}
                    onChange={(e) => securityPhone.setPhoneNumber(e.target.value)}
                    placeholder="7123456789"
                    className="flex-1 rounded-xl border border-gray-300 px-4 py-3 text-sm bg-white outline-none focus:border-black"
                    required
                  />
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={phoneSaving || !securityPhone.phoneNumber.trim()}
                    className="flex-1 px-5 py-3 bg-black text-white rounded-xl font-bold disabled:opacity-50 transition text-sm shadow-sm btn-hover"
                  >
                    {phoneSaving ? t("action.saving") : t("profile.phone.save")}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setEditingPhone(false); securityPhone.reset(); setPhoneMsg(null); }}
                    className="px-4 py-3 border border-gray-300 bg-white text-gray-700 rounded-xl font-semibold text-xs btn-hover"
                  >
                    {t("action.cancel")}
                  </button>
                </div>
              </form>
            )}

          </div>
        </div>
      )}

      {subTab === "billing" && (
        <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm">
          <h2 className="text-2xl font-playfair font-bold mb-2">{t("profile.billing.title")}</h2>
          <p className="text-gray-500 text-sm mb-6">{t("profile.billing.body")}</p>
          <SaveCardForm />
        </div>
      )}

      {subTab === "danger" && (
        <div className="bg-white rounded-3xl p-8 border border-red-100 shadow-sm">
          {/* Subject access first: the export belongs right next to deletion,
              and the privacy policy promises both. */}
          <h2 className="text-2xl font-playfair font-bold mb-2">{t("profile.export.title")}</h2>
          <p className="text-gray-500 text-sm mb-4">{t("profile.export.body")}</p>
          <button
            onClick={handleExportData}
            disabled={exportBusy}
            className="mb-8 px-6 py-3 bg-gray-50 text-gray-800 border border-gray-200 rounded-xl font-bold transition disabled:opacity-50 btn-hover"
          >
            {exportBusy ? t("profile.export.working") : t("profile.export.cta")}
          </button>
          {exportError && <p className="text-sm text-red-600 mb-4">{exportError}</p>}

          <h2 className="text-2xl font-playfair font-bold mb-2 text-red-900">{t("profile.danger.title")}</h2>
          <p className={`text-gray-500 text-sm ${role === "business" ? "mb-3" : "mb-6"}`}>{t("profile.danger.body")}</p>
          {/* Round 8 (K2): a customer's upcoming bookings are cancelled; late deposits are kept. */}
          {role !== "business" && role !== "staff" && (
            <p className="mb-6 -mt-3 rounded-lg border border-black/[.08] bg-gray-50 p-4 text-sm text-gray-700">{t("profile.danger.customerBookings")}</p>
          )}
          {/* r57: a business's plan and other subscriptions stop when it is deleted. */}
          {role === "business" && (
            <p className="mb-6 rounded-lg border border-black/[.08] bg-gray-50 p-4 text-sm text-gray-700">{t("profile.danger.businessBilling")}</p>
          )}
          {role === "business" && unusedSales && unusedSales.vouchers + unusedSales.giftCards > 0 && (
            <p role="note" className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
              {t("profile.danger.businessUnusedSales", { vouchers: unusedSales.vouchers, giftCards: unusedSales.giftCards })}
            </p>
          )}

          {deleteError && <p className="text-sm text-red-600 mb-4">{deleteError}</p>}

          <button onClick={() => setDeleteModalOpen(true)} className="px-6 py-3 bg-red-50 text-red-600 border border-red-200 rounded-xl font-bold hover:bg-red-100 transition">
            {t("profile.danger.cta")}
          </button>

          <DeleteConfirmationModal
            isOpen={deleteModalOpen}
            itemName={t("profile.danger.itemName")}
            onCancel={() => setDeleteModalOpen(false)}
            onConfirm={() => {
              setDeleteModalOpen(false);
              performDelete();
            }}
          />
        </div>
      )}
    </div>
  );
}
