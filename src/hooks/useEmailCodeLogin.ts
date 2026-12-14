"use client";

import { useEffect, useRef, useState } from "react";
import type { User } from "@/utils/supabase/client";
import { loginWithCode, requestLoginCode } from "@/lib/auth";

export type EmailCodeStep = "email" | "code";

/**
 * Headless state machine for the passwordless sign-in used by every role:
 * enter email -> receive a 6-digit code -> redeem it for a session. Markup
 * stays per-page (the staff/admin screens are dark, customer/business light);
 * this hook owns the shared behaviour - sending, redeeming, the 60s resend
 * hold, and error reporting.
 *
 * `onSignedIn` receives the auth user so each page can run its own role check
 * and redirect.
 */
export function useEmailCodeLogin(onSignedIn: (user: User) => Promise<void> | void) {
  const [step, setStep] = useState<EmailCodeStep>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resendWait, setResendWait] = useState(0);
  const [ready, setReady] = useState(false);
  const busy = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setReady(true);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const startResendHold = () => {
    setResendWait(60);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setResendWait((current) => {
        if (current <= 1 && timerRef.current) clearInterval(timerRef.current);
        return Math.max(0, current - 1);
      });
    }, 1000);
  };

  /** Step 1: email the code. `requireExisting` guards the login pages from
   * silently creating an account for a typo'd/unknown address (Better Auth's
   * OTP sign-in registers unknown emails by default). */
  const sendCode = async (opts?: { requireExisting?: boolean }) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || busy.current) return false;
    busy.current = true;
    setLoading(true);
    setError("");
    try {
      if (opts?.requireExisting !== false) {
        const check = await fetch("/api/auth/check-availability", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cleanEmail }),
        });
        // An unknown address can create an account at the OTP provider.
        // Never treat a failed or malformed lookup as an existing account.
        if (!check.ok) throw new Error("account_lookup_failed");
        const result = await check.json();
        if (typeof result?.available !== "boolean") throw new Error("account_lookup_failed");
        if (result.available === true) {
          setError("no_account");
          return false;
        }
      }
      await requestLoginCode(cleanEmail);
      setStep("code");
      setCode("");
      startResendHold();
      return true;
    } catch (err) {
      console.error("sign-in code send failed:", err);
      setError("send_failed");
      return false;
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  /** Step 2: redeem the code. */
  const submitCode = async () => {
    if (busy.current) return false;
    const cleanCode = code.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setError("invalid_code");
      return false;
    }
    busy.current = true;
    setLoading(true);
    setError("");
    try {
      const user = await loginWithCode(email, cleanCode);
      if (!user) throw new Error("no_session");
      await onSignedIn(user as unknown as User);
      return true;
    } catch (err) {
      console.error("sign-in code redeem failed:", err);
      // A page's onSignedIn may refuse the signed-in user (wrong role for this
      // portal) - keep that distinct from a bad code.
      const message = err instanceof Error ? err.message : "";
      const code = (err as { code?: string } | null)?.code;
      setError(message === "access_denied" ? "access_denied" : message === "no_session" ? "no_session" : code === "invalid_code" ? "invalid_code" : "login_failed");
      return false;
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  const backToEmail = () => {
    setStep("email");
    setCode("");
    setError("");
  };

  return {
    ready,
    step,
    email,
    setEmail,
    code,
    setCode,
    loading,
    setLoading,
    error,
    setError,
    resendWait,
    sendCode,
    submitCode,
    backToEmail,
  };
}
