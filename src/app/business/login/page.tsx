"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { createClient } from "@/utils/supabase/client";
import { acceptStaffInviteWithCode, requestLoginCode } from "@/lib/auth";
import { useEmailCodeLogin } from "@/hooks/useEmailCodeLogin";
import { getSupabaseUser } from "@/lib/supabaseAuth";
import { getFriendlyErrorMessage, isWrongCodeError } from "@/lib/errors";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { homeMessages } from "@/lib/i18n/messages/home";
import { businessAuthMessages } from "@/lib/i18n/messages/businessAuth";

const messages = mergeMessages(mergeMessages(commonMessages, homeMessages), businessAuthMessages);

/**
 * Business and staff SIGN-IN, and staff invitation acceptance.
 *
 * Registering a business moved to /business/start (five steps, the step in
 * the URL). Old links - ?mode=register, ?onboarding=1, ?ref= - are redirected
 * there by next.config.ts, and the "Register Business" pill is a link to it.
 * A signed-in business that has not finished sign-up is sent there too.
 */
export default function BusinessAuth() {
  const t = useT(messages);
  const { locale } = useLocale();
  const router = useRouter();
  const [authMode, setAuthMode] = useState<"login" | "staffLogin">("login");
  const [isStaffMode, setIsStaffMode] = useState(false);
  const [inviteId, setInviteId] = useState("");
  const [inviteBusiness, setInviteBusiness] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Staff invitation form.
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [inviteReady, setInviteReady] = useState(false);
  const [resendAfter, setResendAfter] = useState(0);
  useEffect(() => {
    if (!resendAfter) return;
    const timer = setTimeout(() => setResendAfter(n => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendAfter]);
  const [staffCodeSent, setStaffCodeSent] = useState(false);
  const [staffCode, setStaffCode] = useState("");

  const routeSignedInUser = async () => {
    const user = await getSupabaseUser();
    if (!user) return;
    const supabase = createClient();
    const { data: profile } = await supabase.from("profiles").select("role, onboarding_completed").eq("id", user.id).maybeSingle();
    // No account row yet (sign-up stopped half-way) or sign-up not finished:
    // the wizard resumes at the right step.
    if (!profile) { router.replace("/business/start"); return; }
    if (profile.role === "customer") { router.replace("/customer/dashboard"); return; }
    if (profile.role === "staff") { router.replace("/staff/dashboard"); return; }
    const plan = new URLSearchParams(window.location.search).get("plan");
    const billing = plan === "small" || plan === "big" ? "?tab=settings&plan=" + plan : "";
    router.replace(profile.onboarding_completed ? "/dashboard" + billing : "/business/start" + billing);
  };

  useEffect(() => {
    // The old wizard kept the date of birth in localStorage: remove it.
    try { window.localStorage.removeItem("ta_business_signup_draft"); } catch { /* nothing to remove */ }
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("inviteId");
    if (!invite) {
      // Already signed in: carry on where the account is.
      void getSupabaseUser().then((user) => (user ? routeSignedInUser() : undefined)).catch(() => undefined);
      return;
    }
    setInviteId(invite);
    setIsStaffMode(true);
    fetch(`/api/staff-invites?id=${encodeURIComponent(invite)}`).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("error.invalidInvite"));
      if (!result.invite?.email) throw new Error(t("error.invalidInvite"));
      setEmail(result.invite.email);
      setInviteReady(true);
      setInviteBusiness(result.invite.businessName || "");
      const names = String(result.invite.name || "").split(" ");
      setFirstName(names[0] || "");
      setLastName(names.slice(1).join(" "));
    }).catch((caught) => setError(caught instanceof Error ? caught.message : t("error.invalidInvite")));
    // Read once, from the URL the user landed on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useEmailCodeLogin(async () => {
    if (!(await getSupabaseUser())) throw new Error("no_session");
    await routeSignedInUser();
  });

  const loginErrorText = !login.error
    ? ""
    : login.error === "login_failed" || login.error === "no_session" ? t("state.error")
    : login.error === "no_account"
      ? t("login.code.noAccount")
      : login.error === "invalid_code" || login.error === "access_denied"
          ? t("login.code.wrongOrExpired")
          : t("login.code.sendFailed");

  const sendStaffCode = async () => {
    if (resendAfter > 0 || !inviteReady) return;
    setLoading(true);
    setError("");
    try {
      await requestLoginCode(email);
      setStaffCodeSent(true);
      setStaffCode("");
      setResendAfter(60);
    } catch {
      setError(t("login.code.sendFailed"));
    } finally {
      setLoading(false);
    }
  };

  const acceptInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !email.trim()) { setError(t("validate.nameEmail")); return; }
    if (!acceptedTerms) { setError(t("validate.acceptTerms")); return; }
    setLoading(true); setError("");
    try {
      if (!staffCodeSent) {
        await sendStaffCode();
      } else {
        await acceptStaffInviteWithCode(email, staffCode, `${firstName.trim()} ${lastName.trim()}`, inviteId, nickname, acceptedTerms);
        router.push("/staff/dashboard");
      }
    } catch (caught) {
      // Every session was ended for her safety (a first acceptance bound to
      // one session, verifyLater.ts): the next press sends a new code.
      if ((caught as { code?: string } | null)?.code === "session_ended") { setStaffCodeSent(false); setStaffCode(""); setResendAfter(0); }
      // A wrong or expired code gets the code message, not the generic
      // "check the details you entered" the auth adapter's code maps to.
      setError(isWrongCodeError(caught) ? t("login.code.wrongOrExpired") : getFriendlyErrorMessage(caught, t("error.couldNotCreate"), locale));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      {/* r43: the header carries the logo; this names the account type. */}
      <p className="eyebrow mb-5">{isStaffMode ? (inviteBusiness ? t("auth.joinTeam", { business: inviteBusiness }) : t("auth.joinYourTeam")) : t("auth.portal")}</p>
      {!isStaffMode && (
        <div className="mb-6 flex gap-1 rounded bg-gray-100 p-1">
          <button type="button" onClick={() => setAuthMode("login")} className={`min-h-[44px] flex-auto whitespace-nowrap rounded px-2 py-2.5 text-sm font-semibold transition sm:flex-1 sm:px-3 sm:text-[15px] ${authMode === "login" ? "bg-ink text-white" : "text-gray-700 hover:text-ink"}`}>{t("auth.tab.loginShort")}</button>
          {/* Registration is its own five-step page now. Under 640px the pills
              size to their words (r30 check). All three use the short words at
              every width: the page already says "Business account", and the
              long ones ("Create business account") wrapped onto two lines in
              the equal-width pills from 640px up, three at 1024 (r34 check). */}
          <Link href="/business/start" className="flex min-h-[44px] flex-auto items-center justify-center whitespace-nowrap rounded px-2 py-2.5 text-sm font-semibold text-gray-700 transition hover:text-ink sm:flex-1 sm:px-3 sm:text-[15px]">{t("auth.tab.registerShort")}</Link>
          <button type="button" onClick={() => setAuthMode("staffLogin")} className={`min-h-[44px] flex-auto whitespace-nowrap rounded px-2 py-2.5 text-sm font-semibold transition sm:flex-1 sm:px-3 sm:text-[15px] ${authMode === "staffLogin" ? "bg-ink text-white" : "text-gray-700 hover:text-ink"}`}>{t("auth.tab.staff")}</button>
        </div>
      )}
      {error && <div role="alert" className="my-5 rounded border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">{error}</div>}

      {!isStaffMode ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (login.step === "email") void login.sendCode();
            else void login.submitCode();
          }}
          className="space-y-5"
        >
          <h1 className="font-playfair text-[2rem] leading-tight">{authMode === "staffLogin" ? t("auth.staffTitle") : t("login.title")}</h1>
          {authMode === "staffLogin" && <p className="-mt-3 text-sm text-gray-600">{t("auth.staffHint")}</p>}
          {loginErrorText && <div role="alert" className="rounded border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">{loginErrorText}</div>}
          {login.step === "email" ? (
            <>
              <div>
                <label htmlFor="business-login-email" className="label">{t("field.email")}</label>
                <input id="business-login-email" type="email" inputMode="email" autoComplete="email" value={login.email} onChange={(event) => login.setEmail(event.target.value)} required className="control" />
              </div>
              <button disabled={login.loading} className="primary">{login.loading ? t("action.sending") : t("login.code.sendButton")}</button>
              {authMode === "login" && <p className="text-center text-sm text-gray-700">{t("login.newHere")} <Link href="/business/start" className="font-bold underline">{t("login.listBusiness")}</Link></p>}
            </>
          ) : (
            <>
              <p className="text-sm text-gray-600">{t("login.code.sentTo", { email: login.email })}</p>
              <div>
                <label htmlFor="business-login-code" className="label">{t("login.code.label")}</label>
                <input id="business-login-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={login.code} onChange={(event) => login.setCode(event.target.value.replace(/\D/g, ""))} placeholder="123456" className="control text-center font-mono text-2xl tracking-[0.4em]" required />
                <p className="mt-2 text-xs text-gray-500">{t("login.code.help")}</p>
              </div>
              <button disabled={login.loading || login.code.length < 6} className="primary">{login.loading ? t("action.signingIn") : t("login.code.submit")}</button>
              <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
                <button type="button" disabled={login.resendWait > 0 || login.loading} onClick={() => void login.sendCode()} className="min-h-[44px] font-semibold text-accent-ink hover:underline disabled:no-underline disabled:opacity-60">
                  {login.resendWait > 0 ? t("login.code.resendWait", { seconds: login.resendWait }) : t("login.code.resend")}
                </button>
                <button type="button" onClick={login.backToEmail} className="min-h-[44px] font-semibold text-gray-500 hover:text-black">{t("login.code.changeEmail")}</button>
              </div>
            </>
          )}
          {/* r30: the customer's sign-in, for someone who came here to book. */}
          {authMode === "login" && login.step === "email" && (
            <p className="text-center text-sm text-gray-700" data-cross-signin>
              {t("auth.lookingToBook")}{" "}
              <Link href="/customer" className="inline-flex min-h-[44px] items-center font-bold underline">{t("nav.customerSignIn")}</Link>
            </p>
          )}
        </form>
      ) : (
        !inviteReady ? (
          error ? <button onClick={() => window.location.reload()} className="primary">{t("action.retry")}</button> : <p role="status">{t("state.loading")}</p>
        ) : <form onSubmit={acceptInvite} className="space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <Field label={t("field.firstName")} autoComplete="given-name" value={firstName} setValue={setFirstName} />
            <Field label={t("field.lastName")} autoComplete="family-name" value={lastName} setValue={setLastName} />
          </div>
          <Field label={t("field.nickname")} value={nickname} setValue={setNickname} />
          <Field label={t("field.email")} type="email" autoComplete="email" value={email} setValue={setEmail} disabled />
          <label htmlFor="staff-consent" className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2.5 text-sm text-gray-700">
            <input id="staff-consent" type="checkbox" aria-label={`${t("terms.intro")} ${t("terms.terms")} ${t("terms.and")} ${t("terms.privacy")}${t("terms.end")}`} checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-black" />
            <span>{t("terms.intro")} <Link href="/terms" className="font-bold underline">{t("terms.terms")}</Link> {t("terms.and")} <Link href="/privacy" className="font-bold underline">{t("terms.privacy")}</Link>{t("terms.end")}</span>
          </label>
          {staffCodeSent && (
            <div>
              <label htmlFor="staff-invite-code" className="label">{t("login.code.label")}</label>
              <input id="staff-invite-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={staffCode} onChange={(event) => setStaffCode(event.target.value.replace(/\D/g, ""))} placeholder="123456" className="control text-center font-mono text-2xl tracking-[0.4em]" required />
              <p className="mt-2 text-xs text-gray-500">{t("login.code.sentTo", { email })}</p>
                <button type="button" className="min-h-11 underline" disabled={loading || resendAfter > 0} onClick={() => void sendStaffCode()}>
                  {resendAfter ? t("login.code.resendWait", { seconds: resendAfter }) : t("login.code.resend")}
                </button>
            </div>
          )}
          <button disabled={loading || (staffCodeSent && staffCode.length < 6)} className="primary">
            {loading ? t("action.creatingAccount") : staffCodeSent ? t("auth.acceptInvitation") : t("login.code.sendButton")}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

function AuthShell({ children }: { children: React.ReactNode }) {
  const t = useT(messages);
  return (
    <main className="flex flex-col bg-white lg:min-h-[calc(100vh-72px)] lg:flex-row">
      <div className="relative z-10 flex w-full items-center justify-center bg-white px-6 py-10 sm:p-8 md:p-12 lg:flex-1"><div className="w-full max-w-md">{children}</div></div>
      {/* On a phone the photo is a short banner below the form, never above it;
          it never grows past its own 896px width. */}
      <div data-on-dark className="relative min-h-[24vh] w-full bg-black sm:min-h-[45vh] lg:order-last lg:min-h-0 lg:w-1/2 lg:max-w-[896px]">
        <Image src="/business_auth_model.jpg" alt={t("hero.imageAlt")} fill sizes="(max-width: 1024px) 100vw, 50vw" loading="eager" className="object-cover" />
        <div className="absolute inset-0 flex flex-col justify-end bg-[linear-gradient(to_bottom,transparent_40%,rgba(0,0,0,.7))] p-6 text-white sm:p-8 md:p-12 xl:p-16">
          <h2 className="font-playfair text-2xl sm:text-4xl">{t("hero.title")}</h2>
          <p className="mt-3 hidden max-w-md text-lg leading-relaxed text-white/85 sm:block">{t("hero.body")}</p>
        </div>
      </div>
    </main>
  );
}

function Field({ label, value, setValue, type = "text", disabled = false, autoComplete }: { label: string; value: string; setValue: (value: string) => void; type?: string; disabled?: boolean; autoComplete?: string }) {
  const id = `staff-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} type={type} autoComplete={autoComplete} value={value} onChange={(event) => setValue(event.target.value)} disabled={disabled} className="control disabled:bg-gray-100" />
    </div>
  );
}
