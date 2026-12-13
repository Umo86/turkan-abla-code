"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { startPolling } from "@/lib/polling";
import { createClient } from "@/utils/supabase/client";
import { getLocalEmulatorMode } from "@/lib/localModeClient";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { requestVerificationEmail } from "@/lib/auth";
import { authedFetch, confirmEmailCode } from "@/lib/verifyLaterClient";

const POLL_INTERVAL_MS = 20000;

/**
 * One server sync shared by every component that uses this hook. The
 * dashboard mounts it several times (banner, calendar, ...) and each instance
 * used to POST /api/account/sync-verification on mount AND on every window
 * focus, verified or not - enough to hit the route's 30/hour limit within a
 * normal session (the 429s in the console). Now: concurrent callers share one
 * request, and once the address is verified and mirrored nothing is re-sent.
 */
let serverSyncInFlight: Promise<boolean> | null = null;
let serverSyncInFlightFor = "";
// Keyed by user id: a sign-out and sign-in as someone else in the same tab
// (no reload) must not inherit the previous account's "verified".
let serverSyncedVerifiedFor = "";

async function syncServerVerification(userId: string): Promise<boolean> {
  if (userId && serverSyncedVerifiedFor === userId) return true;
  if (serverSyncInFlight && serverSyncInFlightFor === userId) return serverSyncInFlight;
  serverSyncInFlightFor = userId;
  serverSyncInFlight = (async () => {
    try {
      const token = await getSupabaseAccessToken();
      if (!token) return false;
      // authedFetch refreshes the token when the server asks (verify later).
      const syncRes = await authedFetch("/api/account/sync-verification", { method: "POST" });
      if (!syncRes.ok) return false;
      const syncData = await syncRes.json().catch(() => ({}));
      if (syncData.emailVerified && userId) serverSyncedVerifiedFor = userId;
      return syncData.emailVerified === true;
    } catch {
      return false;
    } finally {
      // Let a later, genuinely new check through.
      setTimeout(() => { serverSyncInFlight = null; }, 0);
    }
  })();
  return serverSyncInFlight;
}
export const VERIFICATION_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface EmailVerificationState {
  loading: boolean;
  emailVerified: boolean;
  createdAt: number | null;
  /** True once the 7-day grace period has elapsed and the user still hasn't verified. */
  isRestricted: boolean;
  msRemaining: number;
  resend: () => Promise<void>;
  resendCooldown: number;
  /** "" | "rate_limited" | "failed" - a code, so the banner can translate it. */
  resendError: "" | "rate_limited" | "failed";
  /** Checks the emailed code. Resolves true when the address is now verified. */
  verifyCode: (code: string) => Promise<boolean>;
}

/**
 * Reads the Supabase Auth user's email-confirmation status (on an interval +
 * window focus) and mirrors it onto the profiles row via /api/account/sync-verification
 * so it's usable server-side too. Replaces the old Firebase reload()/Firestore pattern.
 */
export function useEmailVerification(): EmailVerificationState {
  const [loading, setLoading] = useState(true);
  const [emailVerified, setEmailVerified] = useState(false);
  const verifiedRef = useRef(false);
  useEffect(() => { verifiedRef.current = emailVerified; }, [emailVerified]);
  const [createdAt, setCreatedAt] = useState<number | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendError, setResendError] = useState<"" | "rate_limited" | "failed">("");

  const syncVerification = useCallback(async () => {
    if (await getLocalEmulatorMode()) {
      setEmailVerified(true);
      setLoading(false);
      return;
    }
    try {
      const supabase = createClient();
      const { data } = await supabase.auth.getUser();
      const user = data.user;
      if (!user) {
        setLoading(false);
        return;
      }
      if (user.created_at) setCreatedAt(new Date(user.created_at).getTime());
      const verified = Boolean(user.email_confirmed_at);
      if (verified) setEmailVerified(true);

      if (await syncServerVerification(String(user.id || ""))) setEmailVerified(true);
    } catch (e) {
      console.error("Failed to sync email verification status:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setNow(Date.now());
    void syncVerification();
    // Only while unverified, visible and in use: once verified there is
    // nothing left to wait for, and an idle tab should let the database sleep.
    const stopPolling = startPolling(() => {
      if (!verifiedRef.current) void syncVerification();
    }, POLL_INTERVAL_MS);
    // Focus only matters while still waiting for the address to be confirmed.
    const onFocus = () => { if (!verifiedRef.current) void syncVerification(); };
    window.addEventListener("focus", onFocus);
    const clock = setInterval(() => setNow(Date.now()), 60000);
    return () => {
      stopPolling();
      clearInterval(clock);
      window.removeEventListener("focus", onFocus);
    };
  }, [syncVerification]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  const deadline = createdAt ? createdAt + VERIFICATION_GRACE_PERIOD_MS : null;
  const msRemaining = deadline && now !== null ? Math.max(0, deadline - now) : VERIFICATION_GRACE_PERIOD_MS;
  const isRestricted = !emailVerified && deadline !== null && now !== null && now > deadline;

  const resend = async () => {
    if (resendCooldown > 0) return;
    if (await getLocalEmulatorMode()) return;
    setResendError("");
    try {
      const { ok, status } = await requestVerificationEmail();
      if (!ok) {
        setResendError(status === 429 ? "rate_limited" : "failed");
        return;
      }
      setResendCooldown(60);
    } catch (err) {
      console.warn("verification resend failed:", err);
      setResendError("failed");
    }
  };

  const verifyCode = async (code: string): Promise<boolean> => {
    const clean = code.trim();
    if (!clean) return false;
    try {
      const supabase = createClient();
      const { data } = await supabase.auth.getUser();
      const email = data.user?.email;
      if (!email) return false;
      // Verify later: confirmEmailCode also lets the server finish (end older
      // sessions, keep or clear data made while unverified) - see verifyLater.ts.
      const result = await confirmEmailCode(email, clean);
      if (!result.ok && result.reason === "invalid_code") return false;
      await syncVerification();
      // The auth user is confirmed even if the sync call lagged behind.
      setEmailVerified(true);
      return true;
    } catch (err) {
      console.warn("email code verification failed:", err);
      return false;
    }
  };

  return { loading, emailVerified, createdAt, isRestricted, msRemaining, resend, resendCooldown, resendError, verifyCode };
}
