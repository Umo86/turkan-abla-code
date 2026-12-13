"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { isWrongCodeError } from "@/lib/errors";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import {
  registerCustomerWithSupabase,
  signInWithEmailCode,
  getSupabaseUserProfile,
  getSupabaseUser,
  signOutWithSupabase,
} from "@/lib/supabaseAuth";
import { requestLoginCode } from "@/lib/auth";
import { AnimatePresence, motion } from "framer-motion";
import { Check, MailCheck } from "lucide-react";
import { useEmailCodeLogin } from "@/hooks/useEmailCodeLogin";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { sanitizeText, underAgeMessage, dobIncompleteMessage, dobInvalidMessage } from "@/lib/validation";
import { AGE_ERROR_CODES, CUSTOMER_MIN_AGE, EMPTY_DOB, checkDobParts, dobPartsToIso, type DobParts } from "@/lib/ageCheck";
import { rememberAgeRefusal, wasAgeRefused } from "@/lib/ageRefusal";
import DateOfBirthSelect from "@/components/DateOfBirthSelect";
import CodeInput from "@/components/verify/CodeInput";
import { isJobPostReturn } from "@/lib/jobDraft";
import { discardJobDraft, isJobPostPending } from "@/lib/jobDraftClient";
import { safeInternalRedirect } from "@/lib/onboarding";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { customerMessages } from "@/lib/i18n/messages/customer";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { REGISTER_FIELD_ORDER, SESSION_ENDED_CODE, validateShortRegistration, type RegisterField } from "@/lib/verifyLater";
import { authedFetch, finishVerificationHere, sendVerificationCode } from "@/lib/verifyLaterClient";
import { useDelight } from "@/context/DelightContext";

const messages = mergeMessages(commonMessages, customerMessages);

/**
 * Customer sign in / register.
 *
 * REGISTER is one short screen (verify later, src/lib/verifyLater.ts): first
 * name, email, date of birth (the 16+ check, before any account exists) and
 * the terms. She is signed in at once with an unconfirmed email; the 6-digit
 * code is sent in the background and entered whenever she likes (the bar on
 * her account pages, or the dialog in front of a payment/booking). Last name,
 * mobile, city, interests, photo and consent to offers are in onboarding.
 *
 * An email that already has an account NEVER signs anyone in or attaches
 * anything to it from here: she gets the normal emailed sign-in code, on this
 * same screen, and only after redeeming it does a saved job get posted.
 */
export default function CustomerAuth() {
  return (
    // r34 (B10): the fallback holds the page's own height, so the footer
    // does not jump when the form replaces it.
    <Suspense fallback={<main aria-hidden="true" className="min-h-screen bg-white" />}>
      <CustomerAuthInner />
    </Suspense>
  );
}

type Screen = "form" | "existing" | "finish";

function CustomerAuthInner() {
  const { locale } = useLocale();
  const t = useT(messages);
  const tv = useT(verifyMessages);
  const { celebrateAfterNavigation } = useDelight();
  const searchParams = useSearchParams();
  const requestedRedirect = searchParams.get("redirect");
  // Refer-a-friend: /customer?ref=CODE links carry the code to bootstrap.
  const referralParam = (searchParams.get("ref") || "").trim();
  const redirectTo = safeInternalRedirect(requestedRedirect, "/customer/dashboard");
  // Keep the selected service and time intact. Booking still requires email verification.
  const bookingReturn = /^\/(?:book|business)\/[^/?#]+/.test(redirectTo) && new URL(redirectTo, "https://local.invalid").searchParams.get("book") === "1";
  const onboardingUrl =
    redirectTo && redirectTo !== "/customer/dashboard"
      ? `/customer/onboarding?next=${encodeURIComponent(redirectTo)}`
      : "/customer/onboarding";
  const verifyError = searchParams.get("verifyError");
  const resetExpired = searchParams.get("reset") === "expired";
  const wantsFinish = searchParams.get("finish") === "1";

  // A saved "Post a job" form waiting for an account: back to the form (which
  // posts it) instead of through onboarding.
  const [jobWaiting, setJobWaiting] = useState(false);
  useEffect(() => {
    if (isJobPostReturn(redirectTo) && isJobPostPending()) setJobWaiting(true);
  }, [redirectTo]);
  const afterSignIn = useCallback(
    (onboarded: boolean) => (onboarded || bookingReturn || (isJobPostReturn(redirectTo) && isJobPostPending()) ? redirectTo : onboardingUrl),
    [redirectTo, onboardingUrl, bookingReturn],
  );

  const [isLogin, setIsLogin] = useState(searchParams.get("mode") !== "register" && !wantsFinish);
  const [screen, setScreen] = useState<Screen>(wantsFinish ? "finish" : "form");
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [dob, setDob] = useState<DobParts>(EMPTY_DOB);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RegisterField, string>>>({});
  const [ageRefused, setAgeRefused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(verifyError ? sanitizeText(verifyError, 200) : "");
  // "You already have an account": the sign-in code typed on this screen.
  const [existingCode, setExistingCode] = useState("");
  const [existingError, setExistingError] = useState("");
  const [existingResendWait, setExistingResendWait] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (wasAgeRefused("customer")) setAgeRefused(true);
  }, []);

  useEffect(() => {
    if (existingResendWait <= 0) return;
    const timer = setTimeout(() => setExistingResendWait((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [existingResendWait]);

  /** Turns the registration down for age and keeps it turned down. */
  const refuseForAge = () => {
    rememberAgeRefusal("customer");
    setAgeRefused(true);
    // A job she filled in before registering is not kept either.
    setJobWaiting(false);
    void discardJobDraft();
    setFieldErrors({});
    setError("");
  };

  /** Field-by-field check of the short form. Returns the date of birth to send, or "". */
  const checkForm = (requireEmail: boolean): string => {
    if (ageRefused) return "";
    const errors: Partial<Record<RegisterField, string>> = {};
    const basic = validateShortRegistration({ firstName, email: requireEmail ? email : "ok@example.com", acceptedTerms });
    if (basic.firstName) errors.firstName = tv(`register.error.firstName.${basic.firstName}` as "register.error.firstName.required");
    if (basic.email) errors.email = tv(basic.email === "required" ? "register.error.email.required" : "register.error.email.invalid");
    if (basic.terms) errors.terms = tv("register.error.terms.required");
    const age = checkDobParts(dob, CUSTOMER_MIN_AGE);
    if (age === "under_age") {
      // Before ANYTHING is created or sent: no account, no code, no profile.
      refuseForAge();
      return "";
    }
    if (age === "incomplete") errors.dob = dobIncompleteMessage(locale);
    if (age === "invalid") errors.dob = dobInvalidMessage(locale);
    setFieldErrors(errors);
    const first = REGISTER_FIELD_ORDER.find((field) => errors[field]);
    if (first) {
      setError(tv("register.error.summary"));
      const target = formRef.current?.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] select`);
      target?.focus();
      return "";
    }
    setError("");
    return dobPartsToIso(dob);
  };

  /**
   * Creates the profile row (unverified for a new account) and moves on. The
   * server makes the real age decision; a refusal removes the sign-in identity
   * and any saved job there (bootstrap/route.ts).
   */
  const createProfile = async (dateOfBirth: string, name: string): Promise<boolean> => {
    const response = await authedFetch("/api/account/bootstrap", {
      method: "POST",
      body: JSON.stringify({
        accountType: "customer",
        displayName: name,
        firstName: name,
        acceptedTerms: true,
        dateOfBirth,
        ...(referralParam ? { referredByCode: referralParam } : {}),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (response.ok) {
      // Welcome email: straight away for an address that is already proved;
      // for a new (unconfirmed) one the server sends it when she confirms.
      if (result.emailVerified === true) {
        void authedFetch("/api/welcome-customer", { method: "POST", body: JSON.stringify({ email: email || (await getSupabaseUser().catch(() => null))?.email, customerName: name }) }).catch(() => undefined);
      }
      return true;
    }
    if (result.code === SESSION_ENDED_CODE) {
      // Every session of this account was ended for her safety (verifyLater.ts,
      // "Session binding"): sign in again with a new emailed code.
      await signOutWithSupabase().catch(() => undefined);
      setScreen("form");
      setIsLogin(true);
      setError(tv("api.sessionEnded"));
      return false;
    }
    if (result.code === AGE_ERROR_CODES.underAge) {
      refuseForAge();
      await signOutWithSupabase().catch(() => undefined);
      setScreen("form");
      setIsLogin(false);
      return false;
    }
    if (result.code === AGE_ERROR_CODES.required || result.code === AGE_ERROR_CODES.invalid) {
      setFieldErrors({ dob: typeof result.error === "string" && result.error ? result.error : dobIncompleteMessage(locale) });
      return false;
    }
    setError(typeof result.error === "string" && result.error ? result.error : t("auth.error.registerFailed"));
    return false;
  };

  /** Signed in (any way): finish a pending verification, then go where she was going. */
  const continueSignedIn = async () => {
    await finishVerificationHere();
    const user = await getSupabaseUser().catch(() => null);
    const profile = user ? await getSupabaseUserProfile(user.id) : null;
    if (!profile) {
      // Signed in without a profile (an account started and never finished,
      // or a fresh start after a takeover reset): the short form, minus email.
      if (user?.email) setEmail(user.email);
      setScreen("finish");
      setIsLogin(false);
      setLoading(false);
      return;
    }
    window.location.href = afterSignIn(Boolean(profile.onboarding_completed));
  };

  const login = useEmailCodeLogin(async () => {
    await continueSignedIn();
  });

  // Already signed in when the page opens (back button, a second tab).
  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await createClient().auth.getSession();
      if (!active || !data.session?.user) return;
      await continueSignedIn();
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startExistingAccount = async (cleanEmail: string) => {
    setEmail(cleanEmail);
    try {
      await requestLoginCode(cleanEmail);
      setExistingCode("");
      setExistingError("");
      setExistingResendWait(60);
      setScreen("existing");
    } catch (sendErr) {
      setError(getFriendlyErrorMessage(sendErr, t("auth.error.registerFailed"), locale));
    }
  };

  async function sendInitialVerification() {
    // Wait briefly before navigation cancels in-flight requests.
    const sent = await Promise.race([
      sendVerificationCode().then(result => result.ok).catch(() => false),
      new Promise<boolean>(resolve => setTimeout(() => resolve(false), 5000)),
    ]);
    try {
      if (!sent) sessionStorage.setItem("ta:verify:retry", "1");
      else sessionStorage.removeItem("ta:verify:retry");
    } catch { /* The account is still available. */ }
  }

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    const dateOfBirth = checkForm(true);
    if (!dateOfBirth) return;
    setLoading(true);
    const cleanName = sanitizeText(firstName).trim();
    const cleanEmail = sanitizeText(email).trim().toLowerCase();
    try {
      const checkRes = await fetch("/api/auth/check-availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const checkData = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok) {
        setError(typeof checkData.error === "string" && checkData.error ? checkData.error : t("auth.error.registerFailed"));
        return;
      }
      if (checkData.available === false) {
        // Never sign up over an existing account: the normal sign-in code.
        await startExistingAccount(cleanEmail);
        return;
      }
      try {
        await registerCustomerWithSupabase(cleanEmail, cleanName, "", true, "", { sendCode: false });
      } catch (signUpError) {
        const msg = signUpError instanceof Error ? signUpError.message : "";
        if (/already|exists|registered|taken/i.test(msg)) {
          await startExistingAccount(cleanEmail);
          return;
        }
        throw signUpError;
      }
      setEmail(cleanEmail);
      if (!(await createProfile(dateOfBirth, cleanName))) return;
      await sendInitialVerification();
      const destination = afterSignIn(false);
      // The (unverified) account now exists - bootstrap confirmed it; a refusal
      // or an error returned above. A small welcome on the next page. Not on
      // the job-draft path: the job is posted a moment later.
      if (destination === onboardingUrl) celebrateAfterNavigation("account_created");
      window.location.href = destination;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(/rate|limit|too many|exceeded/i.test(msg) ? t("auth.error.emailRateLimit") : getFriendlyErrorMessage(err, t("auth.error.registerFailed"), locale));
    } finally {
      setLoading(false);
    }
  };

  const redeemExisting = async (code: string) => {
    setLoading(true);
    setExistingError("");
    try {
      const { session } = await signInWithEmailCode(email, code);
      if (!session) throw new Error("no session");
      await continueSignedIn();
    } catch (error) {
      setExistingCode("");
      setExistingError(isWrongCodeError(error) ? tv("code.invalid") : t("state.error"));
      setLoading(false);
      return;
    }
  };

  const handleFinish = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    const dateOfBirth = checkForm(false);
    if (!dateOfBirth) return;
    setLoading(true);
    try {
      const name = sanitizeText(firstName).trim();
      if (await createProfile(dateOfBirth, name)) {
        const destination = afterSignIn(false);
        if (destination === onboardingUrl) celebrateAfterNavigation("account_created");
        window.location.href = destination;
      }
    } finally {
      setLoading(false);
    }
  };

  const consentLabel = t("auth.consent").replace("{terms}", t("auth.consent.terms")).replace("{privacy}", t("auth.consent.privacy"));
  const loginErrorText = !login.error
    ? ""
    : login.error === "login_failed" || login.error === "no_session" ? t("state.error")
    : login.error === "no_account"
      ? t("login.code.noAccount")
      : login.error === "invalid_code" || login.error === "access_denied"
        ? t("login.code.wrongOrExpired")
        : t("login.code.sendFailed");

  const inputClass = (field: RegisterField) =>
    `w-full min-h-[48px] px-4 rounded border bg-white text-base focus:outline-none focus:border-ink transition ${fieldErrors[field] ? "border-red-700" : "border-gray-400"}`;

  const termsField = (
    <div data-field="terms">
      <label htmlFor="customer-register-consent" className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2.5 text-sm text-gray-700">
        <input
          id="customer-register-consent"
          type="checkbox"
          aria-label={consentLabel}
          aria-invalid={fieldErrors.terms ? true : undefined}
          aria-describedby={fieldErrors.terms ? "customer-register-consent-error" : undefined}
          checked={acceptedTerms}
          onChange={(e) => { setAcceptedTerms(e.target.checked); setFieldErrors((prev) => ({ ...prev, terms: undefined })); setError(""); }}
          className="mt-1 h-5 w-5 shrink-0 accent-black"
        />
        <span>
          {t("auth.consent").split(/(\{terms\}|\{privacy\})/).map((part, index) => {
            if (part === "{terms}") return <Link key={index} href="/terms" className="font-semibold text-black underline">{t("auth.consent.terms")}</Link>;
            if (part === "{privacy}") return <Link key={index} href="/privacy" className="font-semibold text-black underline">{t("auth.consent.privacy")}</Link>;
            return <span key={index}>{part}</span>;
          })}
        </span>
      </label>
      {fieldErrors.terms && <p id="customer-register-consent-error" role="alert" className="mt-1.5 text-sm font-medium text-red-700">{fieldErrors.terms}</p>}
    </div>
  );

  const firstNameField = (
    <div data-field="firstName">
      <label htmlFor="customer-register-first-name" className="mb-2 block text-sm font-medium text-gray-800">{tv("register.firstName")}</label>
      <input
        id="customer-register-first-name"
        type="text"
        autoComplete="given-name"
        autoCapitalize="words"
        enterKeyHint="next"
        value={firstName}
        onChange={(e) => { setFirstName(e.target.value); setFieldErrors((prev) => ({ ...prev, firstName: undefined })); setError(""); }}
        aria-invalid={fieldErrors.firstName ? true : undefined}
        aria-describedby={fieldErrors.firstName ? "customer-register-first-name-error" : undefined}
        className={inputClass("firstName")}
      />
      {fieldErrors.firstName && <p id="customer-register-first-name-error" role="alert" className="mt-1.5 text-sm font-medium text-red-700">{fieldErrors.firstName}</p>}
    </div>
  );

  const dobField = (
    <div data-field="dob">
      {/* The 16+ check, before any account exists. */}
      <DateOfBirthSelect
        value={dob}
        onChange={(next) => { setDob(next); setFieldErrors((prev) => ({ ...prev, dob: undefined })); setError(""); }}
        minimumAge={CUSTOMER_MIN_AGE}
        disabled={ageRefused}
        refusal={ageRefused ? underAgeMessage(CUSTOMER_MIN_AGE, locale) : undefined}
        error={fieldErrors.dob}
      />
    </div>
  );

  return (
    <main className="flex flex-col lg:flex-row bg-white lg:min-h-[calc(100vh-72px)]">
      <div className="w-full lg:flex-1 flex items-start lg:items-center justify-center px-6 py-10 md:p-12 relative z-10 bg-white">
        <div className="w-full max-w-md">
          {/* r43: the header already carries the logo; the page has a real H1. */}
          <div className="mb-8">
            <p className="eyebrow mb-3">{t("auth.portal")}</p>
            <h1 className="font-playfair text-[2rem] leading-tight">{(isLogin && screen === "form") || screen === "existing" ? t("auth.signInTitle") : tv("register.title")}</h1>
            {screen === "form" && (
              <div className="mt-6 grid grid-cols-2 gap-1 rounded bg-gray-100 p-1" role="group">
                <button type="button" aria-pressed={isLogin} onClick={() => { if (!isLogin && login.step === "email") login.setEmail(email); setIsLogin(true); setError(""); setFieldErrors({}); login.setError(""); }} className={`min-h-[44px] rounded px-4 text-[15px] font-semibold transition ${isLogin ? "bg-ink text-white" : "text-gray-700 hover:text-ink"}`}>
                  {t("auth.tabSignIn")}
                </button>
                <button type="button" aria-pressed={!isLogin} onClick={() => { if (isLogin) setEmail(login.email); setIsLogin(false); setError(""); login.setError(""); }} className={`min-h-[44px] rounded px-4 text-[15px] font-semibold transition ${!isLogin ? "bg-ink text-white" : "text-gray-700 hover:text-ink"}`}>
                  {t("auth.tabSignUp")}
                </button>
              </div>
            )}
          </div>

          {jobWaiting && (
            <div role="status" data-job-saved className="mb-5 flex items-start gap-3 rounded border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-800">
              <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("auth.jobSaved")}</span>
            </div>
          )}

          {resetExpired && (
            <div role="status" className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded mb-5 text-sm text-center font-medium">
              {t("login.resetExpired")}
            </div>
          )}

          {error && (
            <div role="alert" className="bg-red-50 border border-red-100 text-red-700 p-4 rounded mb-5 text-sm font-medium text-center">
              {error}
            </div>
          )}

          <AnimatePresence mode="wait">
            {screen === "existing" ? (
              <motion.div key="existing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-5" data-screen="existing">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-700">
                  <MailCheck className="h-7 w-7" aria-hidden="true" />
                </div>
                <div className="text-center">
                  <h2 className="font-playfair text-2xl font-bold">{tv("register.existing.title")}</h2>
                  <p className="mt-2 text-sm text-gray-600">{tv("register.existing.body", { email })}</p>
                </div>
                <CodeInput
                  id="customer-existing-code"
                  value={existingCode}
                  onChange={(next) => { setExistingCode(next); setExistingError(""); }}
                  onComplete={(code) => void redeemExisting(code)}
                  label={tv("code.label")}
                  help={loading ? tv("code.checking") : tv("code.help")}
                  error={existingError}
                  disabled={loading}
                  autoFocus
                />
                <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
                  <button type="button" disabled={existingResendWait > 0 || loading} onClick={() => void startExistingAccount(email)} className="min-h-[44px] font-semibold underline underline-offset-2 disabled:no-underline disabled:opacity-60">
                    {existingResendWait > 0 ? tv("code.resendIn", { seconds: existingResendWait }) : tv("code.resend")}
                  </button>
                  <button type="button" onClick={() => { setScreen("form"); setExistingCode(""); setError(""); }} className="min-h-[44px] font-semibold text-gray-600 hover:text-black">
                    {tv("register.existing.other")}
                  </button>
                </div>
              </motion.div>
            ) : screen === "finish" ? (
              <motion.form key="finish" ref={formRef} noValidate initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onSubmit={handleFinish} className="space-y-5" data-screen="finish">
                <div>
                  <h2 className="font-playfair text-2xl font-bold">{tv("register.finish.title")}</h2>
                  <p className="mt-1 text-sm text-gray-600">{tv("register.finish.body")}</p>
                </div>
                {firstNameField}
                {dobField}
                {termsField}
                <button type="submit" disabled={loading} className="btn-rose w-full disabled:opacity-70">
                  {loading ? tv("register.creating") : t("action.continue")}
                </button>
              </motion.form>
            ) : isLogin ? (
              <motion.form
                key="login"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (login.step === "email") void login.sendCode();
                  else void login.submitCode();
                }}
                className="space-y-5"
              >
                {loginErrorText && (
                  <div role="alert" className="bg-red-50 border border-red-100 text-red-600 p-4 rounded text-sm font-medium text-center">
                    {loginErrorText}
                  </div>
                )}
                {login.step === "email" ? (
                  <>
                    <div>
                      <label htmlFor="customer-login-email" className="block text-sm font-medium text-gray-800 mb-2">{t("auth.field.email")}</label>
                      <input id="customer-login-email" type="email" inputMode="email" autoComplete="email" value={login.email} onChange={(e) => login.setEmail(e.target.value)} className="w-full min-h-[48px] px-4 rounded border border-gray-400 focus:outline-none focus:border-ink bg-white transition text-base" required />
                    </div>
                    <button type="submit" disabled={login.loading} className="btn-rose mt-2 w-full disabled:opacity-50">
                      {login.loading ? t("auth.signingIn") : t("login.code.sendButton")}
                    </button>
                    <p className="text-center text-sm text-gray-700" data-cross-signin>
                      {t("auth.haveBusiness")}{" "}
                      <Link href="/business/login" className="inline-flex min-h-[44px] items-center font-bold underline">{t("nav.businessSignIn")}</Link>
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm text-gray-600 text-center">{t("login.code.sentTo", { email: login.email })}</p>
                    <CodeInput
                      id="customer-login-code"
                      value={login.code}
                      onChange={(next) => login.setCode(next)}
                      onComplete={() => { /* the form submits on the 6th digit below */ }}
                      label={t("login.code.label")}
                      help={t("login.code.help")}
                      disabled={login.loading}
                      autoFocus
                    />
                    <button type="submit" disabled={login.loading} className="btn-rose mt-2 w-full disabled:opacity-50">
                      {login.loading ? t("auth.signingIn") : t("login.code.submit")}
                    </button>
                    <AutoSubmitOnSix code={login.code} busy={login.loading} submit={() => void login.submitCode()} />
                    <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
                      <button type="button" disabled={login.resendWait > 0 || login.loading} onClick={() => void login.sendCode()} className="min-h-[44px] font-semibold text-accent-ink hover:underline disabled:opacity-50 disabled:no-underline">
                        {login.resendWait > 0 ? t("login.code.resendWait", { seconds: login.resendWait }) : t("login.code.resend")}
                      </button>
                      <button type="button" onClick={login.backToEmail} className="min-h-[44px] font-semibold text-gray-500 hover:text-black">
                        {t("login.code.changeEmail")}
                      </button>
                    </div>
                  </>
                )}
              </motion.form>
            ) : (
              <motion.form key="register" ref={formRef} noValidate initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} onSubmit={handleRegister} className="space-y-5" data-screen="register">
                <p className="text-[15px] text-gray-600">{tv(bookingReturn ? "register.returnToBooking" : "register.subtitle")}</p>
                {firstNameField}
                <div data-field="email">
                  <label htmlFor="customer-register-email" className="mb-2 block text-sm font-medium text-gray-800">{tv("register.email")}</label>
                  <input
                    id="customer-register-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setFieldErrors((prev) => ({ ...prev, email: undefined })); setError(""); }}
                    aria-invalid={fieldErrors.email ? true : undefined}
                    aria-describedby={fieldErrors.email ? "customer-register-email-error customer-register-email-help" : "customer-register-email-help"}
                    className={inputClass("email")}
                  />
                  {fieldErrors.email && <p id="customer-register-email-error" role="alert" className="mt-1.5 text-sm font-medium text-red-700">{fieldErrors.email}</p>}
                  <p id="customer-register-email-help" className="mt-1 text-xs text-gray-500">{tv("register.emailHelp")}</p>
                </div>
                {dobField}
                {termsField}
                {/* Always pressable: a missing answer is explained on its
                    field instead of a silently greyed-out button. Offer-email
                    choices are asked in onboarding, never here. */}
                <button type="submit" aria-disabled={loading} className="btn-rose w-full aria-disabled:opacity-70">
                  {loading ? tv("register.creating") : tv("register.submit")}
                </button>
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Right side - image (hidden on phones: the form comes first) */}
      {/* The photo is 896px wide: the panel never grows past it. */}
      <div className="hidden lg:block w-full lg:w-1/2 lg:max-w-[896px] relative lg:min-h-[calc(100vh-72px)] bg-black">
        <Image src="/customer_auth_model.jpg" alt={t("auth.hero.imageAlt")} fill sizes="(min-width: 1024px) 50vw, 1px" preload={false} loading="eager" fetchPriority="high" className="object-cover" />
        <div data-on-dark className="absolute inset-0 flex flex-col justify-end bg-[linear-gradient(to_bottom,transparent_45%,rgba(0,0,0,.7))] p-12 xl:p-16">
          <h2 className="mb-4 font-playfair text-4xl text-white">{t("auth.hero.title")}</h2>
          <p className="max-w-md text-lg leading-relaxed text-white/85">{t("auth.hero.body")}</p>
        </div>
      </div>
    </main>
  );
}

/** Sign-in code: submit by itself on the 6th digit (typed or pasted), once per code. */
function AutoSubmitOnSix({ code, busy, submit }: { code: string; busy: boolean; submit: () => void }) {
  const last = useRef("");
  useEffect(() => {
    if (code.length === 6 && !busy && last.current !== code) {
      last.current = code;
      submit();
    }
    if (code.length < 6) last.current = "";
  }, [code, busy, submit]);
  return null;
}
