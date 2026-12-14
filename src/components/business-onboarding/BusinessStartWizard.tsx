"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BrandMark from "@/components/BrandMark";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { createClient } from "@/utils/supabase/client";
import { requestLoginCode } from "@/lib/auth";
import { LEGACY_SIGNUP_DRAFT_KEY, SIGNUP_DOB_KEY, SIGNUP_DRAFT_KEY, signupDraftBelongsTo } from "@/lib/accountScope";
import {
  changeEmailAndSendOtp,
  getSupabaseAccessToken,
  getSupabaseSession,
  getSupabaseUser,
  registerBusinessWithSupabase,
  resendSignupEmailOtp,
  signOutWithSupabase,
  verifyEmailOtpWithSupabase,
  type EmailOtpPurpose,
} from "@/lib/supabaseAuth";
import WhatsAppIcon from "@/components/WhatsAppIcon";
import { supportWhatsappUrl } from "@/lib/whatsapp";
import { useLocale, useT } from "@/context/LocaleContext";
import { makeT, mergeMessages } from "@/lib/i18n/t";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { authedFetch } from "@/lib/verifyLaterClient";
import { SESSION_ENDED_CODE } from "@/lib/verifyLater";
import { intlLocale } from "@/lib/i18n/config";
import { isWrongCodeError } from "@/lib/errors";
import { commonMessages } from "@/lib/i18n/messages/common";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { businessAuthMessages, dayLabelKey } from "@/lib/i18n/messages/businessAuth";
import { businessOnboardingMessages } from "@/lib/i18n/messages/businessOnboarding";
import { paymentMethodsMessages } from "@/lib/i18n/messages/paymentMethods";
import { AGE_ERROR_CODES, EMPTY_DOB, OWNER_MIN_AGE, checkDobParts, dobPartsToIso, isoToDobParts, type DobParts } from "@/lib/ageCheck";
import { canCorrectAgeRefusal, rememberAgeRefusal, startAgeCorrection, wasAgeRefused } from "@/lib/ageRefusal";
import { dobIncompleteMessage, dobInvalidMessage, underAgeMessage } from "@/lib/validation";
import { cleanEmail, cleanMobileWithCallingCode, cleanRequiredText, defaultOpeningHours, WEEK_DAYS, type FieldErrors, type OpeningDay } from "@/lib/businessFields";
import {
  BUSINESS_STEPS,
  LAST_BUSINESS_STEP,
  SKIPPABLE_STEPS,
  countryConfirmed,
  isBusinessStep,
  planBusinessStep,
  resumeStep,
  stepFromParam,
  stepNumber,
  travelRadiusOptions,
  type Audience,
  type BusinessKind,
  type BusinessStepName,
  type TeamSize,
} from "@/lib/businessOnboarding";
import { isSupportedCountry, normalizeCountry } from "@/lib/markets";
import { normalisePostcode } from "@/lib/postcode";
import { planName } from "@/lib/plans";
import { cardAvailableInCountry, isPaymentMethodsChoice, choicesForCountry, type PaymentMethodsChoice } from "@/lib/paymentMethods";
import { PaymentMethodsOptions, PaymentsHelp } from "@/components/payments/PaymentMethodsChooser";
import { resolveOwnerName } from "@/lib/ownerName";
import { safeInternalRedirect } from "@/lib/onboarding";
import { CountryChoice, StepAccountForm, StepAccountSummary, accountCountry, regionName, type AccountDraft, type Market } from "./StepAccount";
import StepCode from "./StepCode";
import StepBusiness from "./StepBusiness";
import StepOffer from "./StepOffer";
import WhereFields from "./WhereFields";
import HoursEditor from "./HoursEditor";
import StepTransition from "@/components/onboarding/StepTransition";
import { StepActions, StepAlert, StepHeader } from "./StepChrome";
import { focusFirstError } from "./FormFields";
import { wherePin } from "@/lib/geocodeClient";
import { fieldMessages } from "./fieldMessages";
import { EMPTY_WHERE, type BusinessDraft, type FieldMessages, type WizardT } from "./wizardTypes";

const messages = mergeMessages(mergeMessages(mergeMessages(commonMessages, homeMessages), mergeMessages(businessAuthMessages, businessOnboardingMessages)), paymentMethodsMessages);

/**
 * The sign-up form, kept on this device between "Create account" and the
 * account row being made (after the emailed code), so a reload or leaving to
 * fetch the code resumes at the code screen. Never secret, and NEVER the date
 * of birth: that is kept for this tab only (sessionStorage) and asked again
 * if missing. The old wizard's draft (which did hold it) is removed on sight.
 */
// The keys live in accountScope.ts, which drops this draft (and the date of
// birth) when an account with ANOTHER email signs in in this tab (r28).
const DRAFT_KEY = SIGNUP_DRAFT_KEY;
const LEGACY_DRAFT_KEY = LEGACY_SIGNUP_DRAFT_KEY;
const DOB_KEY = SIGNUP_DOB_KEY;
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CODE_VALID_MS = 60 * 60 * 1000;

interface StoredDraft {
  email: string;
  firstName: string;
  lastName: string;
  market: Market | "";
  euCountry: string;
  callingCode: string;
  mobile: string;
  acceptedTerms: boolean;
  purpose: EmailOtpPurpose;
  codeSentAt: number;
  referredByCode: string;
  savedAt: number;
}

function readDraft(): StoredDraft | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || "null") as StoredDraft | null;
    if (!parsed || typeof parsed !== "object" || !parsed.savedAt || Date.now() - parsed.savedAt > DRAFT_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}
function writeDraft(draft: Omit<StoredDraft, "savedAt">) {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    /* private mode: resume falls back to what auth knows */
  }
}
function clearDrafts() {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
    window.localStorage.removeItem(LEGACY_DRAFT_KEY);
    window.sessionStorage.removeItem(DOB_KEY);
  } catch {
    /* nothing to clear */
  }
}
function rememberDob(iso: string) {
  try {
    window.sessionStorage.setItem(DOB_KEY, iso);
  } catch {
    /* asked again if lost */
  }
}
function recallDob(): string {
  try {
    return window.sessionStorage.getItem(DOB_KEY) || "";
  } catch {
    return "";
  }
}

type View = "loading" | "form" | "code" | "summary" | "step";

const emptyBusiness = (): BusinessDraft => ({
  businessName: "",
  businessKind: "",
  businessKindOther: "",
  teamSize: "",
  categories: [],
  otherCategory: "",
  audience: "",
  languages: [],
  where: { ...EMPTY_WHERE },
  hours: defaultOpeningHours(),
});

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export default function BusinessStartWizard() {
  const tFull = useT(messages);
  const t = tFull as unknown as WizardT;
  const tAny = tFull as unknown as (key: string, vars?: Record<string, string | number>) => string;
  const waUrl = supportWhatsappUrl(tAny("wiz.waMessage"));
  const { locale } = useLocale();
  const tVerify = useMemo(() => makeT(verifyMessages, locale), [locale]);
  const dashboardPath = (welcome = false) => {
    const plan = new URLSearchParams(window.location.search).get("plan");
    const target = new URLSearchParams();
    if (welcome) target.set("welcome", "1");
    if (plan === "small" || plan === "big") {
      target.set("tab", "settings");
      target.set("plan", plan);
    }
    return "/dashboard" + (target.size ? "?" + target : "");
  };
  const headingRef = useRef<HTMLHeadingElement>(null);
  const router = useRouter();

  const [view, setView] = useState<View>("loading");
  const [step, setStep] = useState<BusinessStepName>("account");
  const [furthest, setFurthest] = useState<BusinessStepName>("account");
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [outdated, setOutdated] = useState(false);
  const [errors, setErrors] = useState<FieldMessages>({});
  // The step to announce to screen readers. Kept as the step, not as text: the
  // text is made at render time, so it is always in the current language
  // (r27: the first announcement was made by the mount-time closure and
  // stayed "Step 1 of 5 · Your account" on the Turkish page).
  const [announceStep, setAnnounceStep] = useState<BusinessStepName | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [resumeNote, setResumeNote] = useState("");

  // ---- step 1 state
  const [account, setAccount] = useState<AccountDraft>(() => ({
    // r28: no market is pre-selected in EITHER language (the English site
    // used to start on the UK, the Turkish one on nothing). The language is
    // no signal - many Turkish speakers run UK businesses - so she chooses,
    // and "Create account" stops with "Choose where your business is based."
    // under the question until she does.
    market: "",
    euCountry: "",
    firstName: "",
    lastName: "",
    email: "",
    callingCode: "+44",
    callingCodeChosen: false,
    mobile: "",
    dob: EMPTY_DOB,
    acceptedTerms: false,
  }));
  const [dobError, setDobError] = useState("");
  const [ageRefused, setAgeRefused] = useState(false);
  const [refusedDate, setRefusedDate] = useState("");
  const [canCorrect, setCanCorrect] = useState(false);
  const [purpose, setPurpose] = useState<EmailOtpPurpose>("signup");
  const [codeError, setCodeError] = useState("");
  const [codeNotice, setCodeNotice] = useState("");
  const [resendWait, setResendWait] = useState(0);
  // A new code round (after session_ended) remounts the code field, so the
  // code that was just used is not left in it.
  const [codeRound, setCodeRound] = useState(0);
  const [referredByCode, setReferredByCode] = useState("");
  const [needsAge, setNeedsAge] = useState(false);
  // An old-wizard account that never chose its country chooses it once, here.
  const [needsCountry, setNeedsCountry] = useState(false);
  const [summary, setSummary] = useState({ name: "", email: "", mobile: "", country: "GB" });

  // ---- steps 2-5
  const [deferDetails, setDeferDetails] = useState(false);
  const [business, setBusiness] = useState<BusinessDraft>(emptyBusiness);
  const [businessCountry, setBusinessCountry] = useState("GB");
  // Step 6: "How will your customers pay?" Nothing pre-chosen (the owner
  // decides), except where only cash exists (Turkey).
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodsChoice | "">("");

  /** Drops the messages of the fields the owner has just changed. */
  const clearFor = useCallback((fields: string[]) => {
    setErrors((current) => {
      const next = { ...current };
      let changed = false;
      for (const field of fields) {
        for (const key of Object.keys(next)) {
          if (key === field || key.startsWith(`${field}.`)) { delete next[key]; changed = true; }
        }
      }
      if (!changed) return current;
      if (Object.keys(next).length === 0) setAlert("");
      return next;
    });
  }, []);
  const patchBusiness = useCallback((patch: Partial<BusinessDraft>) => {
    setBusiness((current) => ({ ...current, ...patch }));
    clearFor(Object.keys(patch));
  }, [clearFor]);

  const categoryLabel = useCallback((value: string) => {
    const key = categoryLabelKey(value);
    return key ? tAny(key) : value;
  }, [tAny]);

  useEffect(() => {
    if (resendWait <= 0) return;
    const timer = window.setTimeout(() => setResendWait((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendWait]);

  // ------------------------------------------------------------------ URL
  const writeUrl = useCallback((next: BusinessStepName, mode: "push" | "replace") => {
    const url = new URL(window.location.href);
    url.searchParams.set("step", String(stepNumber(next)));
    url.searchParams.delete("mode");
    url.searchParams.delete("onboarding");
    if (mode === "push") window.history.pushState({ step: next }, "", `${url.pathname}${url.search}`);
    else window.history.replaceState({ step: next }, "", `${url.pathname}${url.search}`);
  }, []);

  const showStep = useCallback((next: BusinessStepName, mode: "push" | "replace" | "none" = "push") => {
    setStep(next);
    setErrors({});
    setAlert("");
    setResumeNote("");
    if (mode !== "none") writeUrl(next, mode);
    setAnnounceStep(next);
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0 });
      headingRef.current?.focus({ preventScroll: true });
    });
  }, [writeUrl]);

  // ------------------------------------------------------------- hydrate
  const hydrateSignedIn = useCallback(async (userId: string, requested: BusinessStepName | null) => {
    const supabase = createClient();
    const { data: profile, error: profileError } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
    if (profileError) { setLoadFailed(true); return true; }
    if (!profile) return false;
    if (profile.role === "customer") { router.replace("/customer/dashboard"); return true; }
    if (profile.role === "staff") { router.replace("/staff/dashboard"); return true; }
    if (profile.onboarding_completed === true) { router.replace(dashboardPath()); return true; }
    const { data: biz, error: businessError } = await supabase.from("businesses").select("*").eq("id", userId).maybeSingle();
    if (businessError) { setLoadFailed(true); return true; }
    const pExtra = record(profile.extra);
    const bExtra = record(biz?.extra);
    const matching = record(biz?.matching_profile);
    const settings = record(biz?.settings);
    const country = normalizeCountry(matching.country || pExtra.country || "GB");
    setBusinessCountry(country);
    const names = resolveOwnerName({ signupFirst: pExtra.firstName, signupLast: pExtra.lastName, displayName: profile.display_name });
    setSummary({ name: `${names.firstName} ${names.lastName}`.trim(), email: String(profile.email || ""), mobile: String(profile.phone_number || ""), country });
    const needs = !pExtra.ownerAgeVerifiedAt;
    setNeedsAge(needs);
    const unconfirmed = !countryConfirmed({ profileExtra: pExtra, onboardingCompleted: profile.onboarding_completed === true });
    setNeedsCountry(unconfirmed);

    // The business so far: the new keys, or what the old wizard stored.
    const services = Array.isArray(matching.services) ? matching.services.map(record) : [];
    const modes = Array.isArray(matching.deliveryModes) ? (matching.deliveryModes as unknown[]).map(String) : [];
    const kind = (typeof bExtra.businessKind === "string" ? bExtra.businessKind : modes.length === 1 && modes[0] === "mobile" ? "mobile" : "") as BusinessKind | "";
    const categories = Array.isArray(bExtra.signupCategories) && bExtra.signupCategories.length > 0
      ? (bExtra.signupCategories as unknown[]).map(String)
      : services.length > 0 ? [...new Set(services.map((service) => String(service.category || "")).filter(Boolean))]
      : typeof pExtra.primaryCategory === "string" && pExtra.primaryCategory ? [pExtra.primaryCategory] : [];
    const area = record(matching.serviceArea);
    const radius = Number(matching.serviceRadiusKm);
    const hours = Array.isArray(biz?.hours) && (biz?.hours as unknown[]).length === 7 ? (biz?.hours as OpeningDay[]) : defaultOpeningHours();
    const whereAnswered = Boolean(bExtra.whereConfirmedAt) || Boolean(matching.city);
    setBusiness({
      businessName: String(biz?.business_name || pExtra.businessName || ""),
      businessKind: kind,
      businessKindOther: typeof bExtra.businessKindOther === "string" ? bExtra.businessKindOther : "",
      teamSize: (typeof bExtra.teamSize === "string" ? bExtra.teamSize : settings.soloOperator === true ? "solo" : "") as TeamSize | "",
      categories,
      otherCategory: String(bExtra.otherCategory || pExtra.otherCategory || ""),
      audience: (typeof matching.audience === "string" ? matching.audience : "") as Audience | "",
      // What the row holds (new rows start with the country's language);
      // before the row exists, that same default.
      languages: Array.isArray(matching.languages) ? (matching.languages as unknown[]).map(String).filter(Boolean) : [country === "TR" ? "Turkish" : "English"],
      where: {
        city: String(matching.city || ""),
        localArea: String(matching.localArea || ""),
        postcode: String(matching.postcode || ""),
        addressLine: String(bExtra.businessAddress || ""),
        showOnlyArea: whereAnswered ? bExtra.publishAddress !== true : kind === "home",
        travelsToo: modes.includes("mobile") && modes.includes("physical"),
        baseTown: String(area.city || ""),
        travelRadiusKm: travelRadiusOptions(country).some((option) => option.km === radius) ? radius : null,
        travelPostcodes: Array.isArray(area.postcodes) ? (area.postcodes as unknown[]).map(String) : [],
      },
      hours,
    });

    const chosenMethods = bExtra.paymentMethodsChosenAt && isPaymentMethodsChoice(biz?.payment_methods) ? biz?.payment_methods : "";
    setPaymentMethods(choicesForCountry(country).length === 1 ? "cash" : (chosenMethods as PaymentMethodsChoice | ""));

    const resume = resumeStep({ onboarding: pExtra.onboarding, onboardingCompleted: profile.onboarding_completed === true, hasBusinessRow: Boolean(biz), needsAge: needs, needsCountry: unconfirmed });
    const skipped = record(pExtra.onboarding).skippedStepNames;
    setDeferDetails(Array.isArray(skipped) && SKIPPABLE_STEPS.every((name) => skipped.includes(name)));
    const target = resume === "done" ? LAST_BUSINESS_STEP : resume;
    setFurthest(target);
    setSignedIn(true);
    // A step in the URL is honoured if it is not beyond where they have got to.
    const chosen = requested && BUSINESS_STEPS.indexOf(requested) <= BUSINESS_STEPS.indexOf(target) ? requested : target;
    setView(chosen === "account" ? "summary" : "step");
    showStep(chosen, "replace");
    return true;
  }, [router, showStep]);

  useEffect(() => {
    let cancelled = false;
    try { window.localStorage.removeItem(LEGACY_DRAFT_KEY); } catch { /* nothing to remove */ }
    const params = new URLSearchParams(window.location.search);
    const requested = stepFromParam(params.get("step"));
    const ref = (params.get("ref") || "").slice(0, 8).toUpperCase();
    if (ref) setReferredByCode(ref);
    if (wasAgeRefused("business")) setAgeRefused(true);
    setCanCorrect(canCorrectAgeRefusal("business"));
    void (async () => {
      const user = await getSupabaseUser().catch(() => null);
      if (cancelled) return;
      // A form typed for another address is not this account's to see.
      const stored = readDraft();
      const draft = stored && signupDraftBelongsTo(stored.email, user?.email) ? stored : null;
      if (draft) {
        setAccount((current) => ({ ...current, email: draft.email, firstName: draft.firstName, lastName: draft.lastName, market: draft.market, euCountry: draft.euCountry, callingCode: draft.callingCode || current.callingCode, callingCodeChosen: true, mobile: draft.mobile, acceptedTerms: draft.acceptedTerms, dob: recallDob() ? isoToDobParts(recallDob()) : current.dob }));
        setPurpose(draft.purpose || "signup");
        if (draft.referredByCode && !ref) setReferredByCode(draft.referredByCode);
      }
      if (user) {
        const handled = await hydrateSignedIn(user.id, requested).catch(() => {
          if (!cancelled) setLoadFailed(true);
          return true;
        });
        if (cancelled || handled) return;
        // Signed in, no account row yet: sign-up stopped half-way.
        const email = String(user.email || "").toLowerCase();
        setAccount((current) => ({ ...current, email: current.email || email }));
        if (!user.email_confirmed_at) {
          setView("code");
          showStep("account", "replace");
          return;
        }
        setView("form");
        setAlert(t("acc.finishSignup"));
        showStep("account", "replace");
        return;
      }
      // Not signed in: back to the code screen if a code went out recently.
      if (draft && draft.codeSentAt && Date.now() - draft.codeSentAt < CODE_VALID_MS) setView("code");
      else setView("form");
      showStep("account", "replace");
    })();
    return () => { cancelled = true; };
    // One-time resume on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Browser Back / Forward move between steps (never past where they have got to).
  useEffect(() => {
    const onPop = () => {
      const requested = stepFromParam(new URLSearchParams(window.location.search).get("step")) ?? "account";
      if (!signedIn) {
        if (requested !== "account") writeUrl("account", "replace");
        return;
      }
      const allowed = BUSINESS_STEPS.indexOf(requested) <= BUSINESS_STEPS.indexOf(furthest) ? requested : furthest;
      if (allowed !== requested) writeUrl(allowed, "replace");
      setView(allowed === "account" ? "summary" : "step");
      showStep(allowed, "none");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [signedIn, furthest, showStep, writeUrl]);

  // ------------------------------------------------------------- step 1
  const country = accountCountry(account);
  // The same plans, and no commission, in every country.
  const priceLine = useMemo(() => {
    if (!country || !isSupportedCountry(country)) return "";
    return t("acc.price.plans", { plan: planName("free", locale) });
  }, [country, locale, t]);

  const refuseForAge = (dob: DobParts) => {
    rememberAgeRefusal("business");
    setAgeRefused(true);
    setCanCorrect(canCorrectAgeRefusal("business"));
    const iso = dobPartsToIso(dob);
    setRefusedDate(iso ? new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)) : "");
    setDobError("");
  };

  const correctAge = () => {
    if (!startAgeCorrection("business")) return;
    setAgeRefused(false);
    setRefusedDate("");
    setCanCorrect(false);
    setAccount((current) => ({ ...current, dob: EMPTY_DOB }));
  };

  const validateAccount = (): { errors: FieldErrors; mobile: string; dob: string } => {
    const out: FieldErrors = {};
    if (!accountCountry(account)) out.country = "required";
    if (!cleanRequiredText(account.firstName, 1, 60).ok) out.firstName = "required";
    if (!cleanRequiredText(account.lastName, 1, 60).ok) out.lastName = "required";
    const email = cleanEmail(account.email, true);
    if (!email.ok) out.email = email.error;
    const mobile = cleanMobileWithCallingCode(account.mobile, account.callingCode, true);
    if (!mobile.ok) out.mobile = mobile.error;
    if (!account.acceptedTerms) out.terms = "required";
    return { errors: out, mobile: mobile.ok ? mobile.value : "", dob: dobPartsToIso(account.dob) };
  };

  const showAccountErrors = (codes: FieldErrors, extra: FieldMessages = {}) => {
    const mapped = fieldMessages(codes, t, { country: country || "GB", callingCode: account.callingCode });
    if (codes.terms) mapped.terms = t("acc.termsRequired");
    setErrors({ ...mapped, ...extra });
    setAlert(t("wiz.fixFields"));
    focusFirstError();
  };

  /**
   * Creates the account row. Through authedFetch (verifyLaterClient.ts): it
   * names this browser's session (x-ta-session) so the server can keep exactly
   * this one and end every other session of the account the first time the
   * row is made, and it refreshes the token and retries on "session_refresh".
   * Forced first: the code just made a new session.
   */
  const bootstrap = async (mobile: string, dobIso: string): Promise<"ok" | "resumed" | "refused" | "fix" | "ended"> => {
    if (!(await getSupabaseAccessToken())) throw new Error("no_session");
    const response = await authedFetch("/api/account/bootstrap", {
      method: "POST",
      body: JSON.stringify({
        accountType: "business",
        displayName: `${account.firstName.trim()} ${account.lastName.trim()}`.trim(),
        firstName: account.firstName.trim(),
        lastName: account.lastName.trim(),
        acceptedTerms: account.acceptedTerms === true,
        phoneNumber: mobile,
        phoneCallingCode: account.callingCode,
        country,
        dateOfBirth: dobIso || undefined,
        referredByCode: referredByCode || undefined,
      }),
    }, 4, true);
    const result = await response.json().catch(() => ({}));
    // An account that already had a profile (another browser got further
    // with the same inbox): nothing typed here replaced it - resume instead.
    if (response.ok) return result.resumed === true ? "resumed" : "ok";
    if (result.code === SESSION_ENDED_CODE) {
      await restartWithNewCode();
      return "ended";
    }
    if (result.code === AGE_ERROR_CODES.underAge) {
      // The server refused and removed the half-made sign-in: nothing stays.
      clearDrafts();
      refuseForAge(account.dob);
      await signOutWithSupabase().catch(() => undefined);
      setView("form");
      return "refused";
    }
    setView("form");
    if (result.code === "phone_taken") showAccountErrors({ mobile: "phone_taken" });
    else if (result.code === "invalid_phone" || result.code === "phone_required") showAccountErrors({ mobile: result.code === "phone_required" ? "required" : "invalid_phone" });
    else if (result.code === "country_required") showAccountErrors({ country: "required" });
    else if (result.code === AGE_ERROR_CODES.required || result.code === AGE_ERROR_CODES.invalid) {
      setDobError(result.code === AGE_ERROR_CODES.invalid ? dobInvalidMessage(locale) : dobIncompleteMessage(locale));
      setAlert(t("wiz.fixFields"));
      focusFirstError();
    } else setAlert(typeof result.error === "string" && result.error ? result.error : t("acc.createFailed"));
    return "fix";
  };

  /**
   * The server ended EVERY session of this account for her safety (no session
   * could be proved to be hers - verifyLater.ts, "Session binding"). Back to
   * the code screen with a new sign-in code; the step-1 answers stay as typed
   * (in memory and in the device draft) and the date of birth stays in this
   * tab's sessionStorage, as before.
   */
  const restartWithNewCode = async () => {
    await signOutWithSupabase().catch(() => undefined);
    const email = account.email.trim().toLowerCase();
    setPurpose("sign_in");
    const draft = readDraft();
    if (draft) writeDraft({ ...draft, purpose: "sign_in", codeSentAt: Date.now() });
    setCodeError(""); setCodeNotice("");
    setCodeRound((round) => round + 1);
    setView("code");
    setAlert(tVerify("api.sessionEnded"));
    try {
      await requestLoginCode(email);
      setCodeNotice(t("code.resent", { email }));
      setResendWait(60);
    } catch (caught) {
      const code = (caught as { code?: string } | null)?.code;
      setCodeError(code === "over_email_send_rate_limit" || code === "over_request_rate_limit" ? t("code.rateLimit") : t("code.sendFailed"));
    }
    requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
  };

  const afterAccountCreated = async (resumed = false) => {
    clearDrafts();
    const user = await getSupabaseUser();
    if (!user) return;
    // A resumed account opens at the step it had reached, with its saved
    // answers (hydrateSignedIn reads them), not at step 2.
    await hydrateSignedIn(user.id, resumed ? null : "business");
    if (resumed) setResumeNote(t("acc.resumed"));
  };

  const submitAccount = async () => {
    if (busy) return;
    setAlert(""); setErrors({}); setDobError("");
    if (ageRefused) return;
    const { errors: codes, mobile, dob } = validateAccount();
    // The browser half of the 18+ check: before ANYTHING is created or sent.
    const ageState = checkDobParts(account.dob, OWNER_MIN_AGE);
    if (ageState === "under_age") { refuseForAge(account.dob); requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-age-refusal]")?.scrollIntoView({ block: "center" })); return; }
    if (ageState === "incomplete" || ageState === "invalid") setDobError(ageState === "invalid" ? dobInvalidMessage(locale) : dobIncompleteMessage(locale));
    if (Object.keys(codes).length > 0 || ageState !== "ok") {
      showAccountErrors(codes);
      return;
    }
    setBusy(true);
    const email = account.email.trim().toLowerCase();
    const stored = { email, firstName: account.firstName.trim(), lastName: account.lastName.trim(), market: account.market, euCountry: account.euCountry, callingCode: account.callingCode, mobile: account.mobile, acceptedTerms: true, referredByCode };
    try {
      // Verified session already (a half-finished sign-up): only the row is missing.
      const current = await getSupabaseUser().catch(() => null);
      if (current?.email && current.email.toLowerCase() === email && current.email_confirmed_at) {
        const outcome = await bootstrap(mobile, dob);
        if (outcome === "ok" || outcome === "resumed") await afterAccountCreated(outcome === "resumed");
        return;
      }
      const check = await fetch("/api/auth/check-availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, phone: mobile, accountType: "business" }),
      });
      const checkData = await check.json().catch(() => ({}));
      if (checkData?.available === false && checkData.field === "phone") { showAccountErrors({ mobile: "phone_taken" }); return; }
      if (!check.ok) { setAlert(check.status === 429 ? t("acc.rateLimit") : t("acc.createFailed")); return; }
      if (typeof checkData?.available !== "boolean") { setAlert(t("acc.createFailed")); return; }
      if (checkData.available === false && checkData.pending === true) {
        // Signed up before but never entered the code: a sign-in code verifies it.
        await requestLoginCode(email);
        rememberDob(dob);
        writeDraft({ ...stored, purpose: "sign_in", codeSentAt: Date.now() });
        setPurpose("sign_in");
        setResendWait(60);
        setView("code");
        return;
      }
      if (checkData.available === false) { setAlert(t("acc.exists")); return; }
      await registerBusinessWithSupabase(email, `${stored.firstName} ${stored.lastName}`, "", mobile, true);
      rememberDob(dob);
      writeDraft({ ...stored, purpose: "signup", codeSentAt: Date.now() });
      setPurpose("signup");
      setResendWait(60);
      setCodeError(""); setCodeNotice("");
      setView("code");
      requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setAlert(/already|exists|registered|taken/i.test(message) ? t("acc.exists") : /rate|too many/i.test(message) ? t("acc.rateLimit") : t("acc.createFailed"));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (code: string) => {
    setBusy(true); setCodeError(""); setCodeNotice("");
    try {
      try {
        await verifyEmailOtpWithSupabase(account.email, code, purpose);
      } catch (error) {
        setCodeError(isWrongCodeError(error) ? t("code.invalid") : tFull("state.error"));
        return;
      }
      const dob = recallDob() || dobPartsToIso(account.dob);
      const { errors: codes, mobile } = validateAccount();
      if (!dob || Object.keys(codes).length > 0) {
        // Something to ask again on this device (e.g. the date of birth, never kept).
        setView("form");
        setAlert(t("acc.finishSignup"));
        return;
      }
      const outcome = await bootstrap(mobile, dob);
      if (outcome === "ok" || outcome === "resumed") await afterAccountCreated(outcome === "resumed");
    } catch {
      setAlert(t("acc.createFailed"));
    } finally {
      setBusy(false);
    }
  };

  const resendCode = async () => {
    setCodeError(""); setCodeNotice("");
    try {
      if (purpose === "sign_in") await requestLoginCode(account.email);
      else await resendSignupEmailOtp(account.email, "/business/start");
      setCodeNotice(t("code.resent", { email: account.email }));
      setResendWait(60);
      const draft = readDraft();
      if (draft) writeDraft({ ...draft, codeSentAt: Date.now() });
    } catch (caught) {
      const code = (caught as { code?: string } | null)?.code;
      setCodeError(code === "over_email_send_rate_limit" || code === "over_request_rate_limit" ? t("code.rateLimit") : t("code.sendFailed"));
    }
  };

  const changeEmail = async (raw: string) => {
    const email = cleanEmail(raw, true);
    if (!email.ok) { setCodeError(fieldMessages({ email: email.error }, t, { country: country || "GB" }).email); return; }
    setBusy(true); setCodeError("");
    try {
      const session = await getSupabaseSession();
      if (session && session.user?.email_confirmed_at) {
        await changeEmailAndSendOtp(email.value);
        setPurpose("email_change");
      } else {
        if (session) await signOutWithSupabase().catch(() => undefined);
        const mobile = cleanMobileWithCallingCode(account.mobile, account.callingCode, true);
        await registerBusinessWithSupabase(email.value, `${account.firstName.trim()} ${account.lastName.trim()}`, "", mobile.ok ? mobile.value : "", true);
        setPurpose("signup");
      }
      setAccount((current) => ({ ...current, email: email.value }));
      const draft = readDraft();
      if (draft) writeDraft({ ...draft, email: email.value, codeSentAt: Date.now() });
      setCodeNotice(t("code.resent", { email: email.value }));
      setResendWait(60);
    } catch {
      setCodeError(t("code.sendFailed"));
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------------------------------ steps 1-5 (signed in)
  const stepData = (name: BusinessStepName): Record<string, unknown> => {
    if (name === "business") return { businessName: business.businessName, businessKind: business.businessKind, businessKindOther: business.businessKindOther, teamSize: business.teamSize };
    if (name === "offer") return { categories: business.categories, otherCategory: business.otherCategory, audience: business.audience, languages: business.languages };
    if (name === "where") return { ...business.where };
    if (name === "hours") return { hours: business.hours };
    if (name === "payments") return { paymentMethods: choicesForCountry(businessCountry).length === 1 ? "cash" : paymentMethods };
    return {};
  };

  const saveStep = async (name: BusinessStepName, skip = false) => {
    if (busy) return;
    setAlert(""); setErrors({});
    const data = stepData(name);
    if (name === "account") {
      if (!needsAge && !needsCountry) { showStep("business"); return; }
      if (needsCountry) {
        const chosen = accountCountry(account);
        if (!chosen) {
          setErrors(fieldMessages({ country: "required" }, t, { country: "GB" }));
          setAlert(t("wiz.fixFields"));
          focusFirstError();
          return;
        }
        data.country = chosen;
      }
      if (needsAge) {
        const state = checkDobParts(account.dob, OWNER_MIN_AGE);
        if (state === "under_age") { refuseForAge(account.dob); return; }
        if (state !== "ok") { setDobError(state === "invalid" ? dobInvalidMessage(locale) : dobIncompleteMessage(locale)); focusFirstError(); return; }
        data.ownerDateOfBirth = dobPartsToIso(account.dob);
      }
    } else if (!skip) {
      // The same rules the server applies, for an instant answer.
      const check = planBusinessStep(name, data, false, "client", {
        business: { matching_profile: { country: businessCountry, services: [] }, extra: { businessKind: business.businessKind } },
        profile: { country: businessCountry },
        now: Date.now(),
      });
      if (!check.ok && Object.keys(check.errors).length > 0) {
        setErrors(fieldMessages(check.errors, t, { country: businessCountry }));
        setAlert(t("wiz.fixFields"));
        focusFirstError();
        return;
      }
    }
    setBusy(true);
    try {
      // r54 E17: the map pin for the address, found in the browser (Mapbox).
      // Nothing found or no token: saved without one (the server may use the
      // UK postcode).
      if (name === "where" && !skip) Object.assign(data, await wherePin(data, businessCountry));
      const token = await getSupabaseAccessToken();
      if (!token) { router.push("/business/login"); return; }
      // authedFetch: a token minted before the account's session floor is
      // answered "session_refresh"; it refreshes and retries.
      const response = await authedFetch("/api/account/onboarding", {
        method: "POST",
        body: JSON.stringify({ version: 2, step: stepNumber(name), stepName: name, skip, data, deferDetails: name === "offer" && deferDetails }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (result.code === "onboarding_outdated") { setOutdated(true); return; }
        if (result.code === "business_first") { showStep("business"); return; }
        if (result.code === "country_required") { setNeedsCountry(true); setView("summary"); showStep("account"); return; }
        if (result.code === AGE_ERROR_CODES.required && name !== "account") { setNeedsAge(true); setView("summary"); showStep("account"); return; }
        if (result.code === AGE_ERROR_CODES.underAge) { refuseForAge(account.dob); return; }
        if (result.code === AGE_ERROR_CODES.invalid || result.code === AGE_ERROR_CODES.required) { setDobError(String(result.error || dobInvalidMessage(locale))); focusFirstError(); return; }
        if (result.code === "invalid_fields" && result.fields) {
          setErrors(fieldMessages(result.fields as FieldErrors, t, { country: businessCountry }));
          setAlert(t("wiz.fixFields"));
          focusFirstError();
          return;
        }
        setAlert(typeof result.error === "string" && result.error ? result.error : t("wiz.saveFailed"));
        return;
      }
      if (name === "account") {
        setNeedsAge(false);
        if (needsCountry) {
          const chosen = accountCountry(account);
          setNeedsCountry(false);
          setBusinessCountry(chosen);
          setSummary((current) => ({ ...current, country: chosen }));
        }
      }
      if (name === "where" && !skip) setBusiness((current) => ({ ...current, where: { ...current.where, postcode: normalisePostcode(businessCountry, current.where.postcode) } }));
      if (result.completed === true) {
        void fetch("/api/welcome-business", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ email: summary.email || account.email, businessName: business.businessName }) }).catch(() => undefined);
        router.push(safeInternalRedirect(dashboardPath(true), "/dashboard"));
        return;
      }
      const next = isBusinessStep(result.nextStep) ? result.nextStep : BUSINESS_STEPS[Math.min(BUSINESS_STEPS.length - 1, BUSINESS_STEPS.indexOf(name) + 1)];
      if (BUSINESS_STEPS.indexOf(next) > BUSINESS_STEPS.indexOf(furthest)) setFurthest(next);
      setView("step");
      showStep(next);
    } catch {
      setAlert(t("wiz.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const goBack = () => {
    const index = BUSINESS_STEPS.indexOf(step);
    if (index <= 0) return;
    const previous = step === "payments" && deferDetails ? "offer" : BUSINESS_STEPS[index - 1];
    setView(previous === "account" ? "summary" : "step");
    showStep(previous);
  };

  const signOut = async () => {
    // Once (logoutUser is the same sign-out again: it sent sign-out-device
    // a second time), awaited before the page changes.
    await signOutWithSupabase().catch(() => undefined);
    router.push("/business/login");
  };

  // --------------------------------------------------------------- render
  const termsCopy = { intro: tAny("terms.intro"), terms: tAny("terms.terms"), and: tAny("terms.and"), privacy: tAny("terms.privacy"), end: tAny("terms.end") };
  const index = stepNumber(step);
  const headerLabel = t("wiz.stepOf", { n: index, total: BUSINESS_STEPS.length, name: t(`wiz.step.${step}`) });
  const hoursCopy = {
    open: t("hours.open"), close: t("hours.close"), isOpen: t("hours.isOpen"), closed: t("hours.closed"), copy: t("hours.copy"), copied: t("hours.copied"),
    dayLabel: (day: string) => { const key = dayLabelKey(day); return key ? tAny(key) : day; },
    openOn: (day: string) => t("hours.openOn", { day }),
    errorFor: (day: string) => errors[`hours.${day}`],
  };

  let title = t(`wiz.step.${step}`);
  let intro: string | undefined;
  if (step === "account" && (view === "form")) { title = t("acc.title"); intro = t("acc.intro"); }
  if (step === "account" && view === "code") title = t("code.title");
  if (step === "offer") intro = undefined;
  if (step === "where") intro = t("where.help");
  if (step === "hours") intro = t("hours.help");
  if (step === "payments") { title = tAny("pm.title"); intro = tAny("pm.lede"); }

  return (
    <main className="studio-setup min-h-screen">
      <header data-on-dark className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap font-playfair text-lg font-bold sm:text-xl">
            <BrandMark /> Turkan Abla
          </Link>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            {signedIn && (
              <button type="button" onClick={() => void signOut()} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-gray-700 btn-hover">
                <LogOut size={16} aria-hidden="true" /> <span className="sr-only sm:not-sr-only">{t("wiz.signOut")}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <p aria-live="polite" className="sr-only">{announceStep ? t("wiz.stepOf", { n: stepNumber(announceStep), total: BUSINESS_STEPS.length, name: t(`wiz.step.${announceStep}`) }) : ""}</p>

      <div className="studio-setup-grid">
        <aside className="studio-rail" data-on-dark>
          <p className="eyebrow">{t("wiz.setup")}</p>
          <h2>{t("wiz.build")} <em>{t("wiz.profile")}</em></h2>
          <ol aria-label={t("wiz.progressLabel")}>
            {BUSINESS_STEPS.map((name, i) => (
              <li key={name} aria-current={name === step ? "step" : undefined}>
                <span>{i + 1}</span>{t(`wiz.step.${name}`)}
              </li>
            ))}
          </ol>
        </aside>
        <div className="studio-setup-content">
        {loadFailed ? (
          <StepAlert message={t("wiz.loadFailed")}>
            <button type="button" onClick={() => window.location.reload()} className="mt-3 min-h-[48px] rounded-xl bg-black px-5 font-semibold text-white btn-hover">{t("wiz.reload")}</button>
          </StepAlert>
        ) : view === "loading" ? (
          <p role="status" className="py-20 text-center text-gray-600">{t("wiz.loading")}</p>
        ) : (
          <section className="rounded-2xl border border-black/[.08] bg-white p-4 shadow-sm sm:p-8">
            <StepHeader ref={headingRef} label={headerLabel} title={title} intro={intro} index={index} total={BUSINESS_STEPS.length} progressLabel={t("wiz.progressLabel")} />
            {outdated && (
              <StepAlert message={t("wiz.outdated")}>
                <button type="button" onClick={() => window.location.reload()} className="mt-2 min-h-[44px] rounded-lg bg-red-700 px-4 text-white">{t("wiz.reload")}</button>
              </StepAlert>
            )}
            {resumeNote && (
              <p role="status" data-testid="wizard-resumed" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{resumeNote}</p>
            )}
            <StepAlert message={alert}>
              {alert === t("acc.exists") && <Link href="/business/login" className="mt-2 inline-flex min-h-[44px] items-center font-bold underline">{t("wiz.signIn")}</Link>}
            </StepAlert>

            <StepTransition stepKey={`${step}:${view}`} index={index}>
            {step === "account" && view === "form" && (
              <form noValidate onSubmit={(event) => { event.preventDefault(); void submitAccount(); }}>
                <StepAccountForm
                  draft={account}
                  onChange={(next) => {
                    const changed = (Object.keys(next) as (keyof AccountDraft)[]).filter((key) => next[key] !== account[key]);
                    setAccount(next);
                    clearFor([...changed.map(String), ...(changed.includes("market") || changed.includes("euCountry") ? ["country"] : []), ...(changed.includes("acceptedTerms") ? ["terms"] : []), ...(changed.includes("callingCode") ? ["mobile"] : [])]);
                    if (changed.includes("dob")) setDobError("");
                  }}
                  errors={errors}
                  t={t}
                  locale={locale}
                  priceLine={priceLine}
                  termsCopy={termsCopy}
                  ageRefusal={ageRefused ? { message: underAgeMessage(OWNER_MIN_AGE, locale), entered: refusedDate, canCorrect } : null}
                  dobError={dobError}
                  onCorrectAge={correctAge}
                />
                <StepActions continueLabel={t("acc.create")} busy={busy || ageRefused} busyLabel={ageRefused ? t("acc.create") : t("acc.sending")} />
                <p className="mt-4 text-center text-sm text-gray-700">{t("wiz.signInPrompt")} <Link href="/business/login" className="font-bold underline">{t("wiz.signIn")}</Link></p>
              </form>
            )}

            {step === "account" && view === "code" && (
              <StepCode key={codeRound} email={account.email} t={t} busy={busy} error={codeError} notice={codeNotice} resendWait={resendWait} onVerify={(code) => void verifyCode(code)} onResend={() => void resendCode()} onChangeEmail={(email) => void changeEmail(email)} />
            )}

            {step === "account" && view === "summary" && (
              <form noValidate onSubmit={(event) => { event.preventDefault(); void saveStep("account"); }}>
                <StepAccountSummary
                  name={summary.name}
                  email={summary.email}
                  mobile={summary.mobile}
                  countryLabel={regionName(summary.country, locale)}
                  t={t}
                  needsAge={needsAge}
                  dob={account.dob}
                  onDobChange={(dob) => { setAccount((current) => ({ ...current, dob })); setDobError(""); }}
                  dobError={dobError}
                  ageRefusal={ageRefused ? underAgeMessage(OWNER_MIN_AGE, locale) : undefined}
                  countryPicker={needsCountry ? (
                    <CountryChoice
                      draft={account}
                      onPick={(patch) => { setAccount((current) => ({ ...current, ...patch })); clearFor(["country", "euCountry"]); }}
                      errors={errors}
                      t={t}
                      locale={locale}
                      priceLine={priceLine}
                    />
                  ) : undefined}
                />
                <StepActions continueLabel={t("wiz.continue")} busy={busy || (needsAge && ageRefused)} busyLabel={t("wiz.saving")} />
              </form>
            )}

            {step !== "account" && view === "step" && (
              <form noValidate onSubmit={(event) => { event.preventDefault(); void saveStep(step); }}>
                {step === "business" && <StepBusiness draft={business} onChange={patchBusiness} errors={errors} t={t} />}
                {step === "offer" && <StepOffer draft={business} onChange={patchBusiness} errors={errors} t={t} categoryLabel={categoryLabel} languageLabel={(value) => { const key = `language.${value}`; const label = tAny(key); return label === key ? value : label; }} />}
                {step === "offer" && (
                  <label className="mt-6 flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 bg-cream p-4">
                    <input type="checkbox" checked={deferDetails} disabled={busy} onChange={(event) => setDeferDetails(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-black" />
                    <span>
                      <span className="block font-semibold">{t("wiz.defer")}</span>
                      <span className="mt-1 block text-sm text-gray-700">{t("wiz.deferHelp")}</span>
                    </span>
                  </label>
                )}
                {step === "where" && <WhereFields country={businessCountry} kind={business.businessKind || "salon"} value={business.where} onChange={(where) => {
                  const changed = (Object.keys(where) as (keyof typeof where)[]).filter((key) => where[key] !== business.where[key]);
                  setBusiness((current) => ({ ...current, where }));
                  clearFor(changed.map(String));
                }} errors={errors} t={t} />}
                {step === "hours" && (
                  <>
                    <p className="mb-4 rounded-xl bg-gray-50 p-3 text-sm text-gray-700">{t("hours.prefilled")}</p>
                    <HoursEditor hours={business.hours.length === 7 ? business.hours : WEEK_DAYS.map((day) => business.hours.find((entry) => entry.day === day) ?? { day, open: "09:00", close: "18:00", isClosed: true })} onChange={(hours) => patchBusiness({ hours })} copy={hoursCopy} groupError={errors.hours} />
                  </>
                )}
                {step === "payments" && (
                  <div className="space-y-5">
                    <PaymentMethodsOptions
                      country={businessCountry}
                      value={paymentMethods}
                      onChange={(value) => { setPaymentMethods(value); clearFor(["paymentMethods"]); }}
                      error={errors.paymentMethods}
                      name="wizard-payment-methods"
                    />
                    <PaymentsHelp cardAvailable={cardAvailableInCountry(businessCountry)} />
                  </div>
                )}
                <StepActions
                  backLabel={t("wiz.back")}
                  onBack={goBack}
                  continueLabel={step === LAST_BUSINESS_STEP ? t("wiz.finish") : step === "offer" && deferDetails ? t("wiz.toPayments") : t("wiz.continue")}
                  skipLabel={SKIPPABLE_STEPS.includes(step) ? t("wiz.skip") : undefined}
                  onSkip={SKIPPABLE_STEPS.includes(step) ? () => void saveStep(step, true) : undefined}
                  busy={busy}
                  busyLabel={t("wiz.saving")}
                />
              </form>
            )}
            </StepTransition>
          </section>
        )}
        <p className="mt-6 text-center text-sm text-gray-600">
          {t("wiz.help")} <a href="mailto:support@turkanabla.com" className="inline-flex min-h-[44px] max-w-full items-center [overflow-wrap:anywhere] font-semibold underline">support@turkanabla.com</a>
          {waUrl ? (
            <> {t("wiz.helpWa")} <a href={waUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold underline"><WhatsAppIcon className="h-4 w-4" />{t("wiz.helpWaLink")}</a></>
          ) : null}
        </p>
        </div>
      </div>
    </main>
  );
}
