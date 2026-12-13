"use client";

import { useEffect, useState } from "react";
import CodeInput from "@/components/verify/CodeInput";
import { useT } from "@/context/LocaleContext";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { changeUnverifiedEmail, confirmEmailCode, sendVerificationCode, type ConfirmResult } from "@/lib/verifyLaterClient";

/**
 * Code entry + "send a new code" + (optionally) "change email", shared by the
 * account banner and the confirm-email dialog. Never navigates: the caller
 * decides what happens after `onConfirmed`, so she stays where she was.
 */
export default function ConfirmEmailPanel({
  email,
  canChangeEmail,
  onEmailChanged,
  onConfirmed,
  idPrefix,
  autoFocus,
}: {
  email: string;
  canChangeEmail: boolean;
  onEmailChanged?: (email: string) => void;
  onConfirmed: (result: Extract<ConfirmResult, { ok: true }>) => void;
  idPrefix: string;
  autoFocus?: boolean;
}) {
  const t = useT(verifyMessages);
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [status, setStatus] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [editing, setEditing] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const submit = async (value: string) => {
    if (checking || value.length !== 6) return;
    setChecking(true);
    setCodeError("");
    const result = await confirmEmailCode(email, value);
    setChecking(false);
    if (result.ok) {
      onConfirmed(result);
      return;
    }
    if (result.reason === "signed_out") {
      // Her old session was ended with the others: sign in again (same browser,
      // so everything she added is kept).
      window.location.href = `/customer?mode=signin&redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      return;
    }
    setCode("");
    setCodeError(result.reason === "invalid_code" ? t("code.invalid") : t("code.sendFailed"));
  };

  const resend = async () => {
    if (cooldown > 0 || busy) return;
    setBusy(true);
    setStatus("");
    const result = await sendVerificationCode();
    setBusy(false);
    if (result.ok) {
      setCode("");
      setCodeError("");
      setCooldown(60);
      setStatus(t("code.sent", { email: result.email }));
    } else {
      if (result.rateLimited) setCooldown(60);
      setStatus(result.error || t("code.sendFailed"));
    }
  };

  const saveEmail = async () => {
    if (busy) return;
    setBusy(true);
    setEmailError("");
    const result = await changeUnverifiedEmail(newEmail);
    setBusy(false);
    if (!result.ok) {
      setEmailError(result.error || t("code.sendFailed"));
      return;
    }
    setEditing(false);
    setNewEmail("");
    setCode("");
    setCooldown(60);
    setStatus(t("code.sent", { email: result.email }));
    onEmailChanged?.(result.email);
  };

  return (
    <div className="space-y-3">
      <CodeInput
        id={`${idPrefix}-code`}
        value={code}
        onChange={(next) => { setCode(next); setCodeError(""); }}
        onComplete={(value) => void submit(value)}
        label={t("code.label")}
        help={checking ? t("code.checking") : t("code.help")}
        error={codeError}
        disabled={checking}
        autoFocus={autoFocus}
      />
      <p aria-live="polite" className="text-sm font-medium text-gray-700 empty:hidden">{status}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <button
          type="button"
          onClick={() => void resend()}
          disabled={cooldown > 0 || busy}
          className="min-h-[44px] text-sm font-bold underline underline-offset-2 disabled:no-underline disabled:opacity-60"
        >
          {cooldown > 0 ? t("code.resendIn", { seconds: cooldown }) : t("code.resend")}
        </button>
        {canChangeEmail && !editing && (
          <button type="button" onClick={() => setEditing(true)} className="min-h-[44px] text-sm font-semibold text-gray-600 underline underline-offset-2">
            {t("banner.changeEmail")}
          </button>
        )}
      </div>
      {editing && (
        <form
          onSubmit={(event) => { event.preventDefault(); void saveEmail(); }}
          className="space-y-2 rounded-xl border border-gray-200 bg-white p-3"
        >
          <label htmlFor={`${idPrefix}-new-email`} className="block text-sm font-semibold text-gray-800">{t("banner.newEmail")}</label>
          <input
            id={`${idPrefix}-new-email`}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={newEmail}
            onChange={(event) => { setNewEmail(event.target.value); setEmailError(""); }}
            aria-invalid={emailError ? true : undefined}
            aria-describedby={emailError ? `${idPrefix}-new-email-error` : undefined}
            className="min-h-[44px] w-full rounded-lg border border-gray-300 px-3 text-base outline-none focus:border-black"
          />
          {emailError && <p id={`${idPrefix}-new-email-error`} role="alert" className="text-sm font-medium text-red-600">{emailError}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="min-h-[44px] flex-1 rounded-lg bg-black px-4 text-sm font-bold text-white disabled:opacity-60 btn-hover">{t("banner.saveEmail")}</button>
            <button type="button" onClick={() => { setEditing(false); setEmailError(""); }} className="min-h-[44px] rounded-lg border border-gray-300 px-4 text-sm font-semibold btn-hover">{t("banner.cancel")}</button>
          </div>
        </form>
      )}
    </div>
  );
}
