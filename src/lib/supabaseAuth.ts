import { createClient } from "@/utils/supabase/client";
import { observeAccount } from "@/lib/accountScope";
// Neon Auth's Supabase-compatible adapter returns errors of this shape.
type AuthError = { message: string; code?: string; status?: number };

export type SupabaseUserRole = "customer" | "business" | "staff";

/**
 * Which OTP the user is holding. This MUST match the type that was dispatched:
 * a 'signup' code cannot be redeemed as 'email_change' and vice versa, so the
 * sender and the verifier always name the same purpose.
 *
 * 'sign_in' is the recovery path for an abandoned signup: the auth account
 * exists (so signUp refuses the address) but no profile was ever bootstrapped
 * (so the login pages report "no account"). A sign-in code works for any
 * existing account, verified or not, and redeeming it verifies the email.
 */
export type EmailOtpPurpose = "signup" | "email_change" | "sign_in";

export interface SupabaseUserProfile {
  id: string;
  email: string;
  role: SupabaseUserRole;
  displayName: string;
  nickname?: string;
  avatar?: string;
  dateOfBirth?: string;
  birthdayDay?: number | null;
  birthdayMonth?: number | null;
  birthdayConfirmed?: boolean;
  ageVerifiedAt?: number | null;
  onboardingCompleted?: boolean;
  recommendationPreferences?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Carries the Supabase error code through to getFriendlyErrorMessage, which
 * maps codes to safe copy. Without this the UI showed raw SDK text.
 */
export class AuthFlowError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "AuthFlowError";
    this.code = code;
  }
}

/** One failed dispatch/redemption attempt, kept so we can report the RIGHT one. */
interface Attempt {
  label: string;
  error: AuthError;
}

/**
 * Logs every attempt with its label and throws the LAST error - the one that
 * actually ended the cascade. The previous code threw `first || second || ...`,
 * which always described the first attempt even when a later one was the real
 * failure, and never logged anything at all.
 */
function failFromAttempts(channel: string, attempts: Attempt[], fallback: string): never {
  for (const { label, error } of attempts) {
    console.warn(`[supabaseAuth] ${channel} — ${label} failed:`, error.code ?? error.status ?? "", error.message);
  }
  const last = attempts[attempts.length - 1];
  if (!last) throw new AuthFlowError(fallback);
  throw new AuthFlowError(last.error.message || fallback, last.error.code);
}

function appOrigin(): string | undefined {
  if (typeof window !== "undefined") return window.location.origin;
  return process.env.NEXT_PUBLIC_APP_URL || undefined;
}

/**
 * Final destination after a confirmation LINK is redeemed. Supabase exposes this
 * to the templates as {{ .RedirectTo }}, which supabase/templates/*.html pass to
 * /auth/confirm as `next`. Codes remain the primary flow; this only makes the
 * link in the same email work, which it previously did not.
 */
function emailRedirectUrl(path: string): string | undefined {
  const origin = appOrigin();
  if (!origin) return undefined;
  return `${origin}${path}`;
}

/**
 * Registers a customer with Supabase Auth. The public.profiles (and, for
 * businesses, public.businesses) rows are created server-side by the auth
 * trigger (supabase/migrations/0002_auth_profile_trigger.sql), so we don't
 * write them from the client here — pre-confirmation there's no session yet and
 * RLS would reject a client insert anyway. Role and display name are carried in
 * the signup metadata for the trigger to consume.
 */
/**
 * Sends the 6-digit email verification code. Neon Auth does not send one on
 * sign-up unless "Verify at Sign-up" is switched on in the Neon console (it is
 * off by default), and the adapter's resend({ type: "signup" }) sends a
 * verification LINK, which the shared Neon mailer cannot deliver. Asking the
 * emailOtp plugin directly works either way and produces exactly the code
 * verifyOtp({ type: "signup" }) redeems.
 */
export async function sendEmailVerificationCode(email: string): Promise<AuthError | null> {
  const supabase = createClient();
  const { error } = await supabase.auth.getBetterAuthInstance().emailOtp.sendVerificationOtp({
    email,
    type: "email-verification",
  });
  return error ? { message: error.message || "Could not send the email code.", code: error.code, status: error.status } : null;
}

/**
 * Registration is PASSWORDLESS: every login is a 6-digit email code, so no
 * password is ever chosen by (or shown to) the user. Neon Auth's sign-up API
 * still requires one, so a long random throwaway is generated per account and
 * immediately forgotten - it exists only to satisfy the API shape.
 */
function throwawayPassword(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return "A1!" + Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("");
}

export const registerCustomerWithSupabase = async (
  email: string,
  name: string,
  nickname = "",
  acceptedTerms = false,
  phoneNumber = "",
  // Verify later: the one-screen registration sends the code itself, AFTER
  // the account row exists, through the rate-limited /api/account/verification.
  options: { sendCode?: boolean } = {}
) => {
  const supabase = createClient();

  const { data: authData, error: authErr } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password: throwawayPassword(),
    // Only the display name goes to Neon Auth. Role, terms and phone are not
    // auth data: /api/account/bootstrap records them on the profile once the
    // email is verified (the job a Supabase auth.users trigger used to do).
    options: {
      emailRedirectTo: emailRedirectUrl("/customer/onboarding"),
      data: { displayName: name },
    },
  });
  void nickname;
  void phoneNumber;
  void acceptedTerms;

  if (authErr) throw new AuthFlowError(authErr.message, authErr.code);
  const user = authData.user;
  if (!user) throw new AuthFlowError("Could not create user account.");
  if (!user.email_confirmed_at && options.sendCode !== false) {
    const sendErr = await sendEmailVerificationCode(email.trim().toLowerCase());
    // Not fatal: the account now exists, and the code screen that follows
    // has a resend button. Throwing here would strand the user on the form,
    // where signing up again fails with "already registered".
    if (sendErr) console.warn("[supabaseAuth] signup code send failed:", sendErr.code ?? "", sendErr.message);
  }

  if (authData.session?.user) observeAccount(authData.session.user.id, authData.session.user.email);
  return { user, session: authData.session };
};

export const registerBusinessWithSupabase = async (
  email: string,
  name: string,
  companyName: string,
  phoneNumber = "",
  acceptedTerms = false
) => {
  const supabase = createClient();

  const { data: authData, error: authErr } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password: throwawayPassword(),
    // See registerCustomerWithSupabase: only the name is auth data.
    options: {
      emailRedirectTo: emailRedirectUrl("/business/start"),
      data: { displayName: name },
    },
  });
  void companyName;
  void phoneNumber;
  void acceptedTerms;

  if (authErr) throw new AuthFlowError(authErr.message, authErr.code);
  const user = authData.user;
  if (!user) throw new AuthFlowError("Could not create business account.");
  // The throwaway password above was generated in THIS browser, so whoever
  // typed the address knows it. Our server removes it now, before the code is
  // even sent (an unproved account with no profile: passwordClearAllowed in
  // verifyLater.ts), and the binding at the first profile removes it again.
  await clearPasswordBeforeCode(email);
  if (!user.email_confirmed_at) {
    const sendErr = await sendEmailVerificationCode(email.trim().toLowerCase());
    // Not fatal: the account now exists, and the code screen that follows
    // has a resend button. Throwing here would strand the user on the form,
    // where signing up again fails with "already registered".
    if (sendErr) console.warn("[supabaseAuth] signup code send failed:", sendErr.code ?? "", sendErr.message);
  }

  if (authData.session?.user) observeAccount(authData.session.user.id, authData.session.user.email);
  return { user, session: authData.session };
};

/**
 * Asks our server to remove the credential password of a still-unproved
 * account with this address (/api/account/before-code). Always the same
 * answer, best effort, at most 3 s; it never blocks what follows.
 *
 * r27: this used AbortSignal.timeout(3000) and never read the answer, so 3 s
 * later the timeout aborted the unread body and the browser logged the same
 * request a second time, as FAILED, beside its 200 (one request, two log
 * lines). The answer is now read and the timer cleared once it has arrived.
 */
async function clearPasswordBeforeCode(email: string): Promise<void> {
  /* best effort: the binding step still fails closed */
  await postAndRead("/api/account/before-code", { email: email.trim().toLowerCase() });
}

/**
 * A best-effort POST: at most 3 s, never throws, and the answer is READ
 * before the timer is cleared, so the timeout can never abort a body that
 * already arrived (which logs the request a second time, as FAILED).
 */
async function postAndRead(path: string, body?: unknown): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(path, {
      method: "POST",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      credentials: "same-origin",
      signal: controller.signal,
    });
    await response.text();
  } catch {
    /* best effort */
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Step 1 of login: emails a 6-digit sign-in code. Uses the same Better Auth
 * emailOtp plugin that already powers signup verification and email change,
 * just with the "sign-in" type. Sent by this browser straight to Neon Auth:
 * our server's limits do not apply here; hard limits need the send.otp
 * webhook (src/app/api/webhooks/neon-auth/route.ts).
 *
 * First, our server removes any password from an unproved customer account
 * with this address (/api/account/before-code), BEFORE the code exists, so a
 * password chosen by whoever registered it cannot open a session once the
 * inbox owner signs in. Best effort, at most 3 s; it never blocks the code.
 */
export const requestLoginCode = async (email: string): Promise<void> => {
  await clearPasswordBeforeCode(email);
  const supabase = createClient();
  const { error } = await supabase.auth.getBetterAuthInstance().emailOtp.sendVerificationOtp({
    email: email.trim().toLowerCase(),
    type: "sign-in",
  });
  if (error) throw new AuthFlowError(error.message || "Could not send the sign-in code.", error.code);
};

/**
 * Step 2 of login: redeems the 6-digit sign-in code and mints the session.
 * Also counts as proof of the email address, so a legacy account that never
 * finished verification arrives verified.
 */
export const signInWithEmailCode = async (email: string, code: string) => {
  const supabase = createClient();
  const { error } = await supabase.auth.getBetterAuthInstance().signIn.emailOtp({
    email: email.trim().toLowerCase(),
    otp: code.trim(),
  });
  if (error) throw new AuthFlowError(error.message || "That code has expired or is invalid.", error.code);
  // The adapter caches the session; force-fetch so callers get the fresh one.
  const { data: refreshed } = await supabase.auth.getSession({ forceFetch: true });
  // Same-tab sign-in is never reported to onAuthStateChange: say so here,
  // so whatever the previous account left in this tab is emptied first.
  if (refreshed.session?.user) observeAccount(refreshed.session.user.id, refreshed.session.user.email);
  return { user: refreshed.session?.user ?? null, session: refreshed.session ?? null };
};

/**
 * One sign-out at a time (r28): two callers racing (a sign-out button and a
 * page reacting to the session ending) used to send sign-out-device twice,
 * the second cut off by the page change. Concurrent calls share this one,
 * and every caller awaits it before navigating.
 */
let signingOut: Promise<void> | null = null;

export const signOutWithSupabase = (): Promise<void> => {
  if (!signingOut) signingOut = runSignOut().finally(() => { signingOut = null; });
  return signingOut;
};

const runSignOut = async () => {
  // A job form typed while signed in lives only on this device. On an
  // explicit sign-out it is handed to the server draft first and the device
  // copy is cleared only once the server holds it, so the next person on a
  // shared device does not find it pre-filled, and nothing is lost.
  // (A session that simply expires never comes through here: kept.)
  try {
    const { handOverJobDraftOnSignOut } = await import("@/lib/jobDraftClient");
    await handOverJobDraftOnSignOut();
  } catch {
    // never block signing out
  }
  // The "I started this account" device cookie goes too (httpOnly, so the
  // server removes it): the next person to prove an inbox in this browser
  // must not be taken for the one who registered.
  // The answer is read and the 3 s timer cleared once it is in (final check
  // r28, live: an unread body was aborted by AbortSignal.timeout 3 s later,
  // so the one request was logged twice, once as FAILED - the r27
  // before-code defect again).
  await postAndRead("/api/account/sign-out-device");
  const supabase = createClient();
  const { error } = await supabase.auth.signOut();
  if (error) console.error("Error signing out from Supabase:", error.message);
  // Everything this tab held for the account goes now, not on the next load.
  observeAccount(null);
};

// ---------------------------------------------------------------------------
// Email verification
//
// Two DIFFERENT flows that were previously conflated into one function:
//
//   resendSignupEmailOtp   -> re-sends the 'signup' code to the SAME address
//   changeEmailAndSendOtp  -> moves a signed-in user to a NEW address ('email_change')
//
// They dispatch different templates and mint different token types. The old
// code fell through from 'signup' to 'email_change' to updateUser, so a failed
// signup resend would send a Change-Email code that the verifier — which only
// ever tried 'signup' and 'email' — could never redeem.
// ---------------------------------------------------------------------------

/**
 * Re-sends the 6-digit signup code to an address that already has a pending
 * signup. `destination` is where the link in that email lands; business signups
 * must pass their own, or they'd be sent to the customer onboarding flow.
 */
export const resendSignupEmailOtp = async (
  email: string,
  destination = "/customer/onboarding"
): Promise<void> => {
  const cleanEmail = email.trim().toLowerCase();
  // The link destination only mattered for Supabase's link-in-email; Neon
  // sends a code only (see sendEmailVerificationCode).
  void destination;
  const error = await sendEmailVerificationCode(cleanEmail);

  // Deliberately no fallback tier. If the signup resend fails the account is
  // either already confirmed or doesn't exist, and both of the old fallbacks
  // sent a code the user could not use.
  if (error) failFromAttempts("email resend", [{ label: "resend(signup)", error }], "Could not resend the email code.");
};

/**
 * Changes the signed-in user's email address; Supabase sends an 'email_change'
 * code to the new address. Requires an active session — pre-confirmation there
 * is no session, and the caller should re-run signUp with the new address
 * instead (see handleUpdateEmailAndResend in the registration pages).
 */
export const changeEmailAndSendOtp = async (newEmail: string): Promise<void> => {
  const supabase = createClient();
  const cleanEmail = newEmail.trim().toLowerCase();

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    throw new AuthFlowError(
      "Please sign in before changing your email address.",
      "session_required"
    );
  }

  // Neon Auth changes email through its own endpoint (a code to the new
  // address), not updateUser({ email }).
  const { error } = await supabase.auth.getBetterAuthInstance().emailOtp.requestEmailChange({ newEmail: cleanEmail });

  if (error) {
    // The adapter files every 400 from this endpoint under the generic
    // "validation_failed" code, which the UI turns into "check the details you
    // entered" - useless when the real cause is e.g. "Change email with OTP is
    // disabled" or "Email is the same". Keep the server's sentence instead;
    // only a rate limit keeps its code (it has dedicated copy).
    const keepCode = error.code && /rate_limit/.test(error.code) ? error.code : undefined;
    failFromAttempts("email change", [{ label: "requestEmailChange", error: { message: error.message || "", code: keepCode } }], "Could not send a code to the new email address.");
  }
};

/**
 * Redeems an email OTP. `purpose` must be the type that was dispatched; the
 * other type is tried afterwards only as a recovery path for a page reload that
 * lost the purpose (verifying costs nothing and sends nothing).
 *
 * REPORTING THE RIGHT ERROR MATTERS HERE.
 * The fallback attempt always fails for a normal signup (there is no pending
 * email change), and the generic "report the last error" helper therefore
 * turned EVERY signup failure - a rate limit, an expired code, a database
 * error inside the auth trigger - into the same misleading "Token has expired
 * or is invalid". Users were told their code was wrong when it wasn't, and the
 * real cause never reached anyone. The error for the purpose we actually
 * dispatched is the truthful one, so that is the one we raise.
 */
export const verifyEmailOtpWithSupabase = async (
  email: string,
  token: string,
  purpose: EmailOtpPurpose = "signup"
) => {
  const supabase = createClient();
  const cleanEmail = email.trim().toLowerCase();
  const cleanToken = token.trim();

  if (purpose === "sign_in") return signInWithEmailCode(cleanEmail, cleanToken);

  const order: EmailOtpPurpose[] = purpose === "signup" ? ["signup", "email_change"] : ["email_change", "signup"];
  const attempts: Attempt[] = [];

  for (const type of order) {
    if (type === "sign_in") continue; // handled above; never in `order`
    if (type === "email_change") {
      // Neon Auth confirms an email change on its own endpoint; the adapter's
      // verifyOtp() only knows signup/recovery codes. Needs a session, which
      // an email change always has.
      const { error } = await supabase.auth.getBetterAuthInstance().emailOtp.changeEmail({ newEmail: cleanEmail, otp: cleanToken });
      if (!error) {
        const { data: refreshed } = await supabase.auth.getSession({ forceFetch: true });
        if (refreshed.session?.user) observeAccount(refreshed.session.user.id, refreshed.session.user.email);
        return { user: refreshed.session?.user ?? null, session: refreshed.session ?? null };
      }
      attempts.push({ label: "changeEmail(otp)", error: { message: error.message || "", code: error.code } });
      continue;
    }
    const { data, error } = await supabase.auth.verifyOtp({ email: cleanEmail, token: cleanToken, type });
    if (!error) {
      if (data?.session?.user) observeAccount(data.session.user.id, data.session.user.email);
      return data;
    }
    attempts.push({ label: `verifyOtp(${type})`, error });
  }

  // Log every attempt (diagnosing this bug live needed exactly this), then
  // raise the PRIMARY purpose's error rather than the last one tried.
  for (const { label, error } of attempts) {
    console.warn(`[supabaseAuth] email verify — ${label} failed:`, error.code ?? error.status ?? "", error.message);
  }
  const primary = attempts[0];
  if (!primary) throw new AuthFlowError("That code has expired or is invalid.");
  throw new AuthFlowError(primary.error.message || "That code has expired or is invalid.", primary.error.code);
};

/** Current Supabase session, or null if the user isn't signed in. */
export const getSupabaseSession = async () => {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  // Only a signed-in answer is reported: "no session" here may be a lookup
  // that failed, and only a real sign-out empties the tab.
  if (data.session?.user) observeAccount(data.session.user.id, data.session.user.email);
  return data.session;
};

/** Current Supabase Auth user, or null if not signed in. */
export const getSupabaseUser = async () => {
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) observeAccount(data.user.id, data.user.email);
  return data.user ?? null;
};

/** Access token for the current Supabase session (used to authenticate API routes). */
export const getSupabaseAccessToken = async () => {
  const session = await getSupabaseSession();
  return session?.access_token ?? null;
};

export const getSupabaseUserProfile = async (userId: string, options?: { throwOnError?: boolean }) => {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    if (options?.throwOnError) throw error;
    console.warn("Supabase fetch profile notice:", error.message);
    return null;
  }
  return data;
};
