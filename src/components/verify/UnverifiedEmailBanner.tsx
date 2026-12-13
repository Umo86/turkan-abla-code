"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { CheckCircle2, MailWarning, X } from "lucide-react";
import ConfirmEmailPanel from "@/components/verify/ConfirmEmailPanel";
import KeepDetailsConfirm from "@/components/verify/KeepDetailsConfirm";
import { useT } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { createClient } from "@/utils/supabase/client";
import { VERIFY_ATTENTION_ATTR } from "@/lib/verifyLater";
import { accountMarker } from "@/lib/accountScope";
import { EMAIL_VERIFIED_EVENT, getVerificationStatus, sendVerificationCode, type VerificationStatus } from "@/lib/verifyLaterClient";

/**
 * The slim, non-blocking "Please confirm your email" bar on the customer's
 * account pages (mounted by src/app/customer/layout.tsx). Nothing for a
 * signed-out visitor or a confirmed account. "Enter code" opens the code box
 * in place, so confirming never takes her off the page she is on.
 */
export default function UnverifiedEmailBanner() {
  const t = useT(verifyMessages);
  const pathname = usePathname();
  const { celebrate } = useDelight();
  const accountIdRef = useRef("");
  const [status, setStatus] = useState<VerificationStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [done, setDone] = useState<string>("");
  const [resendNote, setResendNote] = useState("");
  const onAuthPage = pathname === "/customer";

  useEffect(() => {
    if (onAuthPage) return;
    let active = true;
    (async () => {
      const { data } = await createClient().auth.getSession();
      const user = data.session?.user;
      if (!user) return;
      accountIdRef.current = user.id;
      try {
        if (sessionStorage.getItem("ta:verify:retry")) {
          setResendNote(t("code.sendFailed"));
          sessionStorage.removeItem("ta:verify:retry");
        }
      } catch { /* Storage may be disabled. */ }
      // Ask the server even when the session says "verified": the first call
      // after a sign-in by code is what finishes a pending verification.
      const next = await getVerificationStatus();
      if (active && next) setStatus(next);
    })();
    const onVerified = (event: Event) => {
      const detail = (event as CustomEvent<VerificationStatus>).detail;
      if (detail) setStatus(detail);
    };
    window.addEventListener(EMAIL_VERIFIED_EVENT, onVerified);
    return () => {
      active = false;
      window.removeEventListener(EMAIL_VERIFIED_EVENT, onVerified);
    };
  }, [onAuthPage]);

  // Tells the install prompt to stay away while there is something to do
  // here (r27). Left set when the banner unmounts: she is still unconfirmed.
  useEffect(() => {
    if (!status) return;
    const root = document.documentElement;
    if (!status.verified || status.confirmKeep) root.setAttribute(VERIFY_ATTENTION_ATTR, status.verified ? "keep" : "unconfirmed");
    else root.removeAttribute(VERIFY_ATTENTION_ATTR);
  }, [status]);

  useEffect(() => {
    if (!status?.verified || !status.outcome) return;
    // "Is this you?" is open: nothing is released until she answers.
    if (status.confirmKeep) return;
    if (status.outcome === "wiped") {
      setDone(t("banner.reset"));
      const timer = setTimeout(() => { window.location.href = "/customer?finish=1"; }, 2500);
      return () => clearTimeout(timer);
    }
    setDone(status.releasedJobs > 0 ? `${t("banner.confirmed")} ${t("banner.jobsReleased", { count: status.releasedJobs })}` : t("banner.confirmed"));
    // The held job just went live: NOW is the "job posted" moment (JobForm
    // skipped it while the job was held).
    // Keyed by a hash of the account, never the email address (r28: the key
    // is stored on the device).
    if (status.releasedJobs > 0) celebrate("job_posted", { once: `job_released:${accountMarker(accountIdRef.current || String(status.email || ""))}` });
    const timer = setTimeout(() => setDone(""), 6000);
    return () => clearTimeout(timer);
  }, [status, t, celebrate]);

  if (onAuthPage) return null;

  if (status?.verified && status.confirmKeep) {
    const keep = status.confirmKeep;
    return (
      <div className="mx-auto mt-3 w-full max-w-5xl px-4">
        <KeepDetailsConfirm
          firstName={keep.firstName}
          jobCategory={keep.jobCategory}
          onDone={(result) => {
            if (result.outcome === "wiped") {
              setStatus((prev) => (prev ? { ...prev, confirmKeep: null, outcome: "wiped" } : prev));
              return;
            }
            if (result.outcome === "refused") {
              setStatus((prev) => (prev ? { ...prev, confirmKeep: null, outcome: null } : prev));
              setDone(t("keep.refused"));
              return;
            }
            // Announced like a confirmation, so the jobs list reloads and
            // shows the job that has just been released.
            const next: VerificationStatus = { ...status, confirmKeep: null, outcome: "kept", releasedJobs: result.releasedJobs };
            window.dispatchEvent(new CustomEvent(EMAIL_VERIFIED_EVENT, { detail: next }));
          }}
        />
      </div>
    );
  }

  if (done) {
    return (
      <div className="mx-auto mt-3 w-full max-w-5xl px-4">
        <div role="status" data-verify-banner="done" className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{done}</span>
        </div>
      </div>
    );
  }
  if (!status || status.verified || hidden) return null;

  const quickResend = async () => {
    const result = await sendVerificationCode().catch(() => ({ok: false as const, error: ""}));
    setResendNote(result.ok ? t("code.sent", { email: result.email }) : result.error || t("code.sendFailed"));
  };

  return (
    <div data-verify-banner="pending" className="mx-auto mt-3 w-full max-w-5xl px-4">
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-amber-950">
        <div className="flex items-center gap-3">
          <MailWarning className="h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm font-semibold">{t("banner.title")}</p>
          {!open && (
            <div className="hidden items-center gap-3 sm:flex">
              <button type="button" onClick={() => setOpen(true)} className="min-h-[44px] rounded-lg bg-black px-3 text-sm font-bold text-white btn-hover">{t("banner.enterCode")}</button>
              <button type="button" onClick={() => void quickResend()} className="min-h-[44px] px-1 text-sm font-bold underline underline-offset-2">{t("banner.resend")}</button>
            </div>
          )}
          <button type="button" onClick={() => (open ? setOpen(false) : setHidden(true))} aria-label={t("banner.hide")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg btn-hover">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {!open && (
          <div className="flex items-center gap-3 pb-1 sm:hidden">
            <button type="button" onClick={() => setOpen(true)} className="min-h-[44px] flex-1 rounded-lg bg-black px-3 text-sm font-bold text-white btn-hover">{t("banner.enterCode")}</button>
            <button type="button" onClick={() => void quickResend()} className="min-h-[44px] px-2 text-sm font-bold underline underline-offset-2">{t("banner.resend")}</button>
          </div>
        )}
        <p aria-live="polite" className="pb-1 text-xs font-medium empty:hidden">{resendNote}</p>
        {open && (
          <div className="pb-2 pt-1">
            <p className="mb-3 text-sm">{t("banner.body", { email: status.email })}</p>
            <ConfirmEmailPanel
              idPrefix="banner"
              email={status.email}
              canChangeEmail={status.canChangeEmail}
              onEmailChanged={(email) => setStatus((prev) => (prev ? { ...prev, email } : prev))}
              onConfirmed={() => { /* the EMAIL_VERIFIED_EVENT updates the status */ }}
              autoFocus
            />
          </div>
        )}
      </div>
    </div>
  );
}
