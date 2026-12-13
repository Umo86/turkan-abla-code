"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import ConfirmEmailPanel from "@/components/verify/ConfirmEmailPanel";
import { useT } from "@/context/LocaleContext";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { createClient } from "@/utils/supabase/client";
import { getVerificationStatus } from "@/lib/verifyLaterClient";
import { finishSetupUrl } from "@/lib/onboarding";

/**
 * "Confirm your email to continue", in place.
 *
 *   const gate = useConfirmEmailGate();
 *   async function pay() {
 *     if (!(await gate.ensureVerified())) return;   // dialog, then carries on
 *     ...the action exactly as before...
 *   }
 *   return <>{...}{gate.dialog}</>;
 *
 * Resolves true straight away for a confirmed (or signed-out) account - the
 * server still has the final word. For an unconfirmed one it opens a small
 * dialog with the code box and one-tap resend; when the code is accepted it
 * resolves true and the caller continues the same action. "Not now" resolves
 * false and nothing else happens.
 *
 * Confirmed on ANOTHER device (verify later "wipe"): the account starts
 * fresh, so the action cannot carry on. The dialog says so in plain words
 * and "Continue" goes to "Finish setting up", which then returns to
 * `wipedReturnTo` (e.g. the booking with the chosen slot) - r54 E7.
 */
export function useConfirmEmailGate(options?: { wipedReturnTo?: string }) {
  const t = useT(verifyMessages);
  const [open, setOpen] = useState<{ email: string; canChangeEmail: boolean } | null>(null);
  const [success, setSuccess] = useState(false);
  const [wiped, setWiped] = useState(false);
  const wipedReturnTo = options?.wipedReturnTo;
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // The control that opened the dialog gets focus back when it closes.
  const returnFocus = useRef<HTMLElement | null>(null);

  const settle = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpen(null);
    setSuccess(false);
    setWiped(false);
    const back = returnFocus.current;
    returnFocus.current = null;
    if (back && back.isConnected) setTimeout(() => back.focus(), 0);
  }, []);

  // After a "wipe" every way out (Continue, X, Esc, the backdrop) goes to
  // "Finish setting up": the account here has no profile any more.
  const wipedRef = useRef(false);
  useEffect(() => { wipedRef.current = wiped; }, [wiped]);
  const dismiss = useCallback(() => {
    if (wipedRef.current) {
      const target = finishSetupUrl(wipedReturnTo);
      settle(false);
      window.location.href = target;
      return;
    }
    settle(false);
  }, [settle, wipedReturnTo]);

  const ensureVerified = useCallback(async (): Promise<boolean> => {
    const { data } = await createClient().auth.getSession();
    const user = data.session?.user;
    if (!user || user.email_confirmed_at) return true;
    const status = await getVerificationStatus();
    if (!status || status.verified) return true;
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen({ email: status.email, canChangeEmail: status.canChangeEmail });
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
        return;
      }
      // Keep Tab inside the dialog (aria-modal alone does not).
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismiss]);

  const dialog = open ? (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 sm:items-center" onClick={dismiss}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-email-gate-title"
        data-confirm-email-gate
        onClick={(event) => event.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="confirm-email-gate-title" className="font-playfair text-2xl font-bold">{t("gate.title")}</h2>
          <button type="button" onClick={dismiss} aria-label={t("gate.close")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full btn-hover">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {wiped ? (
          <div className="space-y-4">
            <p role="status" className="rounded-xl bg-green-50 p-4 text-sm font-semibold text-green-800">{t("gate.wiped.confirmed")}</p>
            <p className="text-sm text-gray-700">{t("gate.wiped.body")}</p>
            {wipedReturnTo ? <p className="text-sm text-gray-700">{t("gate.wiped.return")}</p> : null}
            <button type="button" onClick={dismiss} className="btn-rose min-h-[44px] w-full" autoFocus>{t("gate.wiped.continue")}</button>
          </div>
        ) : success ? (
          <p role="status" className="rounded-xl bg-green-50 p-4 text-sm font-semibold text-green-800">{t("gate.success")}</p>
        ) : (
          <>
            <p className="mb-4 text-sm text-gray-600">{t("gate.body", { email: open.email })}</p>
            <ConfirmEmailPanel
              idPrefix="gate"
              email={open.email}
              canChangeEmail={open.canChangeEmail}
              onEmailChanged={(email) => setOpen((prev) => (prev ? { ...prev, email } : prev))}
              onConfirmed={(result) => {
                if (result.outcome === "wiped") {
                  // A clean account now: there is nothing to carry on with.
                  // Say so (r54 E7) instead of a silent jump; the return
                  // address keeps the chosen booking slot.
                  setWiped(true);
                  return;
                }
                setSuccess(true);
                setTimeout(() => settle(true), 900);
              }}
              autoFocus
            />
            <button type="button" onClick={() => settle(false)} className="mt-4 min-h-[44px] w-full rounded-xl border border-gray-300 text-sm font-semibold btn-hover">{t("gate.close")}</button>
          </>
        )}
      </div>
    </div>
  ) : null;

  return { ensureVerified, dialog };
}
