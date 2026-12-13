"use client";

import { useState } from "react";
import { useEmailVerification, VERIFICATION_GRACE_PERIOD_MS } from "@/hooks/useEmailVerification";
import { useT } from "@/context/LocaleContext";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";
import type { TFunction } from "@/lib/i18n/t";

/** "3d 4h" / "3 gün 4 sa" - the unit abbreviations are translated too. */
function formatCountdown(t: TFunction<typeof dashboardMessages.en>, ms: number): string {
  if (ms <= 0) return t("email.remaining.hm", { hours: 0, minutes: 0 });
  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return t("email.remaining.dh", { days, hours });
  return t("email.remaining.hm", { hours, minutes });
}

export default function EmailVerificationBanner() {
  const { loading, emailVerified, isRestricted, msRemaining, resend, resendCooldown, resendError, verifyCode } = useEmailVerification();
  const t = useT(dashboardMessages);
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState(false);

  const submitCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (checking || !code.trim()) return;
    setChecking(true);
    setCodeError(false);
    const ok = await verifyCode(code);
    setChecking(false);
    if (!ok) setCodeError(true);
  };

  if (loading || emailVerified) return null;

  return (
    <div
      className={`px-4 sm:px-6 py-4 rounded-xl mb-6 flex flex-col gap-3 ${
        isRestricted ? "bg-red-50 border border-red-200 text-red-800" : "bg-amber-50 border border-amber-200 text-amber-800"
      }`}
    >
      <div className="flex items-start gap-3">
        <span className={`mt-1.5 w-2 h-2 shrink-0 rounded-full block ${isRestricted ? "bg-red-500" : "bg-amber-500 animate-pulse"}`}></span>
        <p className="font-medium text-sm">
          {isRestricted
            ? t("email.restricted")
            : t("email.countdown", { time: formatCountdown(t, msRemaining) })}
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <form onSubmit={submitCode} className="flex flex-1 flex-wrap items-center gap-2">
          <label htmlFor="email-verify-code" className="sr-only">{t("email.code.label")}</label>
          <input
            id="email-verify-code"
            value={code}
            onChange={(event) => { setCode(event.target.value.replace(/\s/g, "")); setCodeError(false); }}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            placeholder={t("email.code.placeholder")}
            className="min-h-[44px] w-36 rounded-lg border border-[color-mix(in_srgb,currentColor_30%,transparent)] bg-white px-3 text-sm tracking-widest text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose"
          />
          <button
            type="submit"
            disabled={checking || !code.trim()}
            className="btn-rose min-h-[44px] rounded-lg px-4 text-sm font-bold disabled:opacity-50"
          >
            {checking ? t("email.code.verifying") : t("email.code.submit")}
          </button>
          <span role="alert" className="w-full text-xs text-red-600 empty:hidden">{codeError ? t("email.code.invalid") : ""}</span>
        </form>
        <div className="flex items-center gap-3">
          <span role="status" className="text-xs text-red-600 empty:hidden">
            {resendError === "rate_limited" ? t("email.resendRateLimited") : resendError === "failed" ? t("email.resendFailed") : ""}
          </span>
          <button
            type="button"
            onClick={() => void resend()}
            disabled={resendCooldown > 0}
            className="min-h-[44px] text-sm font-bold underline hover:no-underline disabled:opacity-50 whitespace-nowrap"
          >
            {resendCooldown > 0 ? t("email.resendIn", { seconds: resendCooldown }) : t("email.resend")}
          </button>
        </div>
      </div>
    </div>
  );
}

export { VERIFICATION_GRACE_PERIOD_MS };
