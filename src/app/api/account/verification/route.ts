import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { clientIp, enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { isValidEmail } from "@/lib/validation";
import { EMAIL_UNVERIFIED_CODE, SESSION_ENDED_CODE, SESSION_REFRESH_CODE, UNVERIFIED_LIMITS } from "@/lib/verifyLater";
import {
  EmailUnverifiedError,
  SessionEndedError,
  SessionRefreshError,
  changeUnverifiedEmail,
  clearedDeviceCookie,
  confirmKeptData,
  keepConfirmationFor,
  startFresh,
} from "@/lib/verifyLaterServer";

/**
 * The signed-in customer's email confirmation ("verify later").
 *
 *   GET   her status. Because every authenticated request goes through
 *         requireServerUser, this is also what FINISHES a verification: the
 *         first call after she proved the inbox answers 401 session_refresh
 *         (other sessions ended), the next one - with a fresh token - answers
 *         { verified: true, outcome: "kept" | "wiped" }. While "kept" waits
 *         for "Is this you?", `confirmKeep` carries what is shown.
 *   POST  { action: "send" }               may this browser ask for a code
 *                                          now? Limits per account, per
 *                                          address and per IP. ADVISORY: the
 *                                          browser then asks Neon Auth itself,
 *                                          and anyone can call Neon Auth's
 *                                          send endpoint directly. Every code
 *                                          email is hard-limited only when the
 *                                          send.otp webhook is switched on
 *                                          (webhooks/neon-auth/route.ts).
 *         { action: "change_email", email } correct a mistyped address while
 *                                          still unverified (no elevation:
 *                                          the account stays unverified and a
 *                                          code goes to the new address)
 *         { action: "confirm_keep" }       "Yes, keep them": release her held
 *                                          jobs, sync consent, welcome email
 *         { action: "start_fresh" }        "No, start fresh": the guarded wipe
 *
 * The verification email itself never contains anything she typed (see the
 * send.otp webhook route and Neon Auth's built-in template).
 */

export const dynamic = "force-dynamic";

type T = ReturnType<typeof makeT<typeof verifyMessages.en>>;

const DAY = 24 * 60 * 60 * 1000;

function errorResponse(error: unknown, t: T, locale: ReturnType<typeof localeFromRequest>) {
  if (error instanceof SessionRefreshError) {
    return NextResponse.json({ error: error.message, code: SESSION_REFRESH_CODE, reason: error.reason, ...(typeof error.retryAfterMs === "number" ? { retryAfterMs: error.retryAfterMs } : {}) }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  if (error instanceof SessionEndedError) {
    return NextResponse.json({ error: error.message, code: SESSION_ENDED_CODE }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  if (error instanceof EmailUnverifiedError) {
    return NextResponse.json({ error: error.message, code: EMAIL_UNVERIFIED_CODE }, { status: 403 });
  }
  return NextResponse.json({ error: publicErrorMessage(error, t("code.sendFailed"), locale) }, { status: serverErrorStatus(error) });
}

/**
 * Every limit on asking for a verification code: one a minute and five a day
 * per account, five a day per address (whoever asks), ten an hour per IP.
 * Returns which one tripped, or null.
 */
async function sendLimitHit(request: Request, uid: string, email: string): Promise<"too_soon" | "limit" | null> {
  const address = email.trim().toLowerCase();
  try {
    await enforceDurableRateLimit(`verify-send-gap:${uid}`, 1, UNVERIFIED_LIMITS.sendIntervalSeconds * 1000);
  } catch {
    return "too_soon";
  }
  try {
    await enforceDurableRateLimit(`verify-send-day:${uid}`, UNVERIFIED_LIMITS.sendsPerAccountPerDay, DAY);
    await enforceDurableRateLimit(`verify-send-email:${address}`, UNVERIFIED_LIMITS.sendsPerEmailPerDay, DAY);
    await enforceDurableRateLimit(`verify-send-ip:${clientIp(request)}`, UNVERIFIED_LIMITS.sendsPerIpPerHour, 60 * 60 * 1000);
  } catch {
    return "limit";
  }
  return null;
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(verifyMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    await enforceDurableRateLimit(`verify-status:${user.uid}`, 240, 60 * 60 * 1000);
    const confirmKeep = !user.verifyLater.unverified && user.verifyLater.hasRow ? await keepConfirmationFor(getSupabaseAdmin(), user.uid) : null;
    return NextResponse.json(
      {
        verified: !user.verifyLater.unverified,
        email: user.email,
        hasProfile: typeof user.profile.id === "string",
        canChangeEmail: user.verifyLater.unverified && user.verifyLater.hasRow && user.verifyLater.emailChanges < UNVERIFIED_LIMITS.emailChanges,
        outcome: user.verifyLater.finished?.outcome ?? (confirmKeep ? "kept" : null),
        releasedJobs: user.verifyLater.finished?.releasedJobs ?? 0,
        confirmKeep,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error, t, locale);
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(verifyMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    // "Is this you?" (only while that question is open; once each).
    if (action === "confirm_keep" || action === "start_fresh") {
      if (user.verifyLater.unverified) return NextResponse.json({ error: t("api.emailUnverified"), code: EMAIL_UNVERIFIED_CODE }, { status: 403 });
      await enforceDurableRateLimit(`verify-keep:${user.uid}`, 10, 60 * 60 * 1000);
      const admin = getSupabaseAdmin();
      let response: NextResponse;
      if (action === "confirm_keep") {
        const done = await confirmKeptData(admin, user.uid, user.email);
        response = done
          ? NextResponse.json({ ok: true, outcome: "kept", releasedJobs: done.releasedJobs })
          : NextResponse.json({ error: t("api.unknownAction"), code: "nothing_pending" }, { status: 409 });
      } else {
        const done = await startFresh(admin, user.uid);
        response = done
          ? NextResponse.json({ ok: true, outcome: done, releasedJobs: 0 })
          : NextResponse.json({ error: t("api.unknownAction"), code: "nothing_pending" }, { status: 409 });
      }
      // The registering browser's cookie has done its job either way.
      response.headers.append("Set-Cookie", clearedDeviceCookie());
      return response;
    }

    if (!user.verifyLater.unverified) {
      return NextResponse.json({ error: t("api.alreadyVerified"), code: "already_verified", verified: true }, { status: 409 });
    }

    if (action === "send") {
      const hit = await sendLimitHit(request, user.uid, user.email);
      if (hit) return NextResponse.json({ error: t(hit === "too_soon" ? "api.resendTooSoon" : "api.resendLimit"), code: "rate_limited", limit: hit }, { status: 429 });
      return NextResponse.json({ ok: true, email: user.email });
    }

    if (action === "change_email") {
      if (!user.verifyLater.hasRow) return NextResponse.json({ error: t("api.changeEmailVerified") }, { status: 409 });
      const next = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!next || !isValidEmail(next) || next.length > 254) return NextResponse.json({ error: t("api.changeEmailInvalid"), field: "email" }, { status: 400 });
      try {
        await enforceDurableRateLimit(`verify-change:${user.uid}`, 3, 60 * 60 * 1000);
      } catch {
        return NextResponse.json({ error: t("api.changeEmailLimit"), code: "rate_limited" }, { status: 429 });
      }
      const hit = await sendLimitHit(request, user.uid, next);
      if (hit) return NextResponse.json({ error: t(hit === "too_soon" ? "api.resendTooSoon" : "api.resendLimit"), code: "rate_limited", limit: hit }, { status: 429 });
      const result = await changeUnverifiedEmail(getSupabaseAdmin(), user.uid, user.email, next, UNVERIFIED_LIMITS.emailChanges);
      if (result === "same") return NextResponse.json({ error: t("api.changeEmailSame"), field: "email" }, { status: 400 });
      if (result === "taken") return NextResponse.json({ error: t("api.changeEmailTaken"), code: "email_taken", field: "email" }, { status: 409 });
      if (result === "verified") return NextResponse.json({ error: t("api.changeEmailVerified") }, { status: 409 });
      if (result === "limit") return NextResponse.json({ error: t("api.changeEmailLimit"), code: "change_limit" }, { status: 429 });
      return NextResponse.json({ ok: true, email: next });
    }

    return NextResponse.json({ error: t("api.unknownAction") }, { status: 400 });
  } catch (error) {
    return errorResponse(error, t, locale);
  }
}
