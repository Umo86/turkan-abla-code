import { getFriendlyErrorMessage, isWrongCodeError } from "./errors";
import { getAppCheckHeader } from "./appCheck";
import {
  registerCustomerWithSupabase,
  registerBusinessWithSupabase,
  requestLoginCode as requestLoginCodeWithSupabase,
  signInWithEmailCode,
  signOutWithSupabase,
  resendSignupEmailOtp,
  getSupabaseAccessToken,
  getSupabaseUser,
} from "./supabaseAuth";

/** Supabase signals throttling with an explicit code; message-sniffing was brittle. */
const RATE_LIMIT_CODES = new Set([
  "over_email_send_rate_limit",
  "over_sms_send_rate_limit",
  "over_request_rate_limit",
]);

function isRateLimited(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code && RATE_LIMIT_CODES.has(code)) return true;
  const message = error instanceof Error ? error.message : "";
  return /rate|too many/i.test(message);
}

export class AuthError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export type UserRole = "customer" | "business" | "staff";

/**
 * Re-requests the Supabase signup verification email (the 6-digit code). Returns
 * { ok, status } so the resend UI can tell a rate-limit rejection apart from a
 * generic failure. Supabase now owns all auth emails; the old Firebase/Resend
 * `/api/auth-email` bridge is gone.
 */
export async function requestVerificationEmail(): Promise<{ ok: boolean; status: number }> {
  try {
    const user = await getSupabaseUser();
    if (!user?.email) return { ok: false, status: 0 };
    await resendSignupEmailOtp(user.email);
    return { ok: true, status: 200 };
  } catch (error) {
    return { ok: false, status: isRateLimited(error) ? 429 : 0 };
  }
}

export async function requestAuthEmailWithStatus(): Promise<{ ok: boolean; status: number; fallbackToClientSdk?: boolean }> {
  try {
    const user = await getSupabaseUser();
    if (!user?.email) return { ok: false, status: 0, fallbackToClientSdk: false };
    await resendSignupEmailOtp(user.email);
    return { ok: true, status: 200, fallbackToClientSdk: false };
  } catch (error) {
    const status = isRateLimited(error) ? 429 : 0;
    return { ok: false, status, fallbackToClientSdk: status !== 429 };
  }
}

export interface UserData {
  uid: string;
  email: string | null;
  displayName: string | null;
  role: UserRole;
  createdAt: number;
}

export const registerUser = async (
  email: string,
  name: string,
  role: Exclude<UserRole, "staff">,
  nickname?: string,
  acceptedTerms = false,
  referredByCode?: string,
  phoneNumber?: string,
) => {
  try {
    const { user } =
      role === "business"
        ? await registerBusinessWithSupabase(email, name, name, phoneNumber ?? "", acceptedTerms)
        : await registerCustomerWithSupabase(email, name, nickname ?? "", acceptedTerms, phoneNumber ?? "");

    // User account created in Neon Auth. Profile details in public.profiles
    // are only saved once the email code is redeemed (see /api/account/bootstrap).
    return user;
  } catch (error: unknown) {
    console.error("Error registering user:", error);
    throw new AuthError(getFriendlyErrorMessage(error), (error as { code?: string })?.code);
  }
};

/** Step 1 of login (all roles): emails the 6-digit sign-in code. */
export const requestLoginCode = async (email: string) => {
  try {
    await requestLoginCodeWithSupabase(email);
  } catch (error) {
    console.error("Error requesting sign-in code:", error);
    throw new AuthError(getFriendlyErrorMessage(error), (error as { code?: string })?.code);
  }
};

/** Step 2 of login (all roles): redeems the code and mints the session. */
export const loginWithCode = async (email: string, code: string) => {
  try {
    const { user } = await signInWithEmailCode(email, code);
    return user;
  } catch (error) {
    console.error("Error logging in with code:", error);
    // Tagged so no caller can show the adapter's generic "check the details
    // you entered" for what is a wrong or expired code.
    throw new AuthError(getFriendlyErrorMessage(error), isWrongCodeError(error) ? "invalid_code" : (error as { code?: string })?.code);
  }
};

export const logoutUser = async () => {
  try {
    await signOutWithSupabase();
  } catch (error) {
    console.error("Error logging out:", error);
    throw new Error(getFriendlyErrorMessage(error));
  }
};

/**
 * Accepts a staff invite with the email-code flow. The sign-in code both
 * creates the account when the invitee is new (Better Auth's OTP sign-in
 * registers unknown emails) and signs in a returning invitee, so one path
 * serves both cases that previously needed separate register/password
 * functions. The invite is then accepted against that session - the server
 * checks the invite email matches the (now verified) account email.
 */
export const acceptStaffInviteWithCode = async (
  email: string,
  code: string,
  name: string,
  inviteId: string,
  nickname = "",
  acceptedTerms = false,
) => {
  try {
    // A refused code is tagged "invalid_code" so the page can say the code is
    // wrong or expired (the adapter's own code is the generic validation_failed).
    // Only a refused code: a network failure or a rate limit keeps its own
    // code and message (final check r28: every failure read "wrong code").
    const { user } = await signInWithEmailCode(email, code).catch((error: unknown) => {
      throw new AuthError(
        error instanceof Error ? error.message : "That code has expired or is invalid.",
        isWrongCodeError(error) ? "invalid_code" : (error as { code?: string } | null)?.code,
      );
    });
    if (!user) throw new Error("Could not sign you in to accept the invitation.");
    // authedFetch names this session (x-ta-session) so a first acceptance can
    // keep exactly it and end every other session of the account, and it
    // refreshes and retries on "session_refresh". Forced first: the code just
    // made a new session and the cached token may name the old one.
    const { authedFetch } = await import("./verifyLaterClient");
    const response = await authedFetch("/api/account/accept-staff-invite", {
      method: "POST",
      body: JSON.stringify({ inviteId, displayName: name, nickname, acceptedTerms }),
    }, 4, true);
    const result = await response.json().catch(() => ({}));
    if (!response.ok && result.code === "session_ended") {
      // Every session was ended for her safety: sign in again with a new code.
      await signOutWithSupabase().catch(() => undefined);
      throw new AuthError(result.error || "For your security, please sign in again with a new code.", "session_ended");
    }
    if (!response.ok) throw new Error(result.error || "Could not accept staff invitation.");
    return user;
  } catch (error) {
    throw new AuthError(getFriendlyErrorMessage(error), (error as { code?: string })?.code);
  }
};

/**
 * Fully deletes the current user's account. The heavy lifting (deleting the auth
 * user, which cascades to all their rows via the schema's `on delete cascade`
 * foreign keys, plus best-effort Stripe cleanup) happens server-side in
 * /api/account/delete using the service role. Then we sign out locally.
 */
export const deleteCurrentUserAccount = async () => {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("No user is currently signed in.");
  try {
    const appCheckHeaders = await getAppCheckHeader().catch(() => ({}));
    const response = await fetch("/api/account/delete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...appCheckHeaders,
      },
      body: JSON.stringify({ confirm: true, confirmText: "delete" }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not delete your account.");
    await signOutWithSupabase();
  } catch (error) {
    console.error("Error deleting account:", error);
    throw error;
  }
};
