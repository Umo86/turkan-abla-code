"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorLine, TextField } from "./FormFields";
import type { WizardT } from "./wizardTypes";

/**
 * The emailed code, still part of step 1. Submits by itself on the sixth digit
 * (typed or pasted - the field keeps digits only), and goes straight on to
 * step 2: there is no "Continue" screen in between.
 */
export default function StepCode({
  email,
  t,
  busy,
  error,
  notice,
  resendWait,
  onVerify,
  onResend,
  onChangeEmail,
}: {
  email: string;
  t: WizardT;
  busy: boolean;
  error: string;
  notice: string;
  resendWait: number;
  onVerify: (code: string) => void;
  onResend: () => void;
  onChangeEmail: (email: string) => void;
}) {
  const [code, setCode] = useState("");
  const [editing, setEditing] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSubmitted = useRef("");

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // The code went to the new address (the parent now shows it): close the
  // "New email address" box instead of leaving it open under the notice.
  const shownEmail = useRef(email);
  useEffect(() => {
    if (shownEmail.current === email) return;
    shownEmail.current = email;
    setEditing(false);
    setNewEmail("");
    inputRef.current?.focus();
  }, [email]);

  // A wrong code clears the field so the next attempt starts fresh.
  useEffect(() => {
    if (error) {
      setCode("");
      lastSubmitted.current = "";
      inputRef.current?.focus();
    }
  }, [error]);

  const handle = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && !busy && lastSubmitted.current !== digits) {
      lastSubmitted.current = digits;
      onVerify(digits);
    }
  };

  return (
    <div className="space-y-5">
      <p className="text-base text-gray-800">{t("code.text", { email })}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (code.length === 6 && !busy) {
            lastSubmitted.current = code;
            onVerify(code);
          }
        }}
        className="space-y-3"
      >
        <label htmlFor="business-signup-code" className="block text-sm font-semibold text-gray-900">{t("code.label")}</label>
        <input
          ref={inputRef}
          id="business-signup-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          value={code}
          onChange={(event) => handle(event.target.value)}
          onPaste={(event) => {
            event.preventDefault();
            handle(event.clipboardData.getData("text"));
          }}
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "business-signup-code-error" : undefined}
          className={`min-h-[56px] w-full max-w-xs rounded-xl border bg-white px-4 text-center font-mono text-3xl tracking-[0.4em] ${error ? "border-red-500" : "border-gray-300"}`}
        />
        <ErrorLine id="business-signup-code-error" message={error} />
        <p aria-live="polite" className="text-sm font-semibold text-gray-700 empty:hidden">{busy ? t("code.verifying") : ""}</p>
        <button type="submit" disabled={busy || code.length < 6} className="min-h-[48px] rounded-xl bg-black px-6 font-bold text-white disabled:opacity-50 btn-hover">{t("code.verify")}</button>
      </form>

      <p className="text-sm text-gray-700">{t("code.noEmail")}</p>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <button type="button" onClick={onResend} disabled={resendWait > 0 || busy} className="inline-flex min-h-[44px] items-center font-semibold text-black underline underline-offset-4 disabled:text-gray-500 disabled:no-underline">
          {resendWait > 0 ? t("code.resendWait", { seconds: resendWait }) : t("code.resend")}
        </button>
        <button type="button" onClick={() => setEditing((value) => !value)} disabled={busy} className="inline-flex min-h-[44px] items-center font-semibold text-black underline underline-offset-4">
          {t("code.change")}
        </button>
      </div>
      <p aria-live="polite" className="text-sm font-semibold text-green-800 empty:hidden">{notice}</p>

      {editing && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onChangeEmail(newEmail);
          }}
          className="space-y-3 rounded-2xl border border-gray-200 bg-gray-50 p-4"
        >
          <TextField label={t("code.newEmail")} type="email" inputMode="email" autoComplete="email" value={newEmail} onChange={setNewEmail} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !newEmail.trim()} className="min-h-[48px] flex-1 rounded-xl bg-black px-4 font-bold text-white disabled:opacity-50 btn-hover">{t("code.sendToNew")}</button>
            <button type="button" onClick={() => setEditing(false)} className="min-h-[48px] rounded-xl border border-gray-300 bg-white px-4 font-semibold btn-hover">{t("code.cancel")}</button>
          </div>
        </form>
      )}
    </div>
  );
}
