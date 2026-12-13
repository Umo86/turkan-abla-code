import "server-only";

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { sanitizeAndFormatPhone } from "@/lib/validation";
import { clientIp, enforceDurableRateLimit, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { publicErrorMessage } from "@/lib/publicError";
import { apiMessages } from "@/lib/i18n/messages/api";
import { IDENTITY_ERROR_CODES, canonicalPhone } from "@/lib/accountIdentity";
import { isBusinessPhoneTaken } from "@/lib/businessIdentityServer";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    // Unauthenticated by necessity (it runs during signup, before an account
    // exists), so throttle per caller IP: without this it is a free account
    // enumeration oracle - a match returns "registered", a miss "available" -
    // and an unauthenticated service-role DB load amplifier. 30 checks / 15
    // min is generous for a real person filling one form, ruinous for a
    // wordlist.
    const ip = clientIp(request);
    await enforceDurableRateLimit(`check-availability:${ip}`, 30, 15 * 60 * 1000);

    const rawBody = await request.json().catch(() => null);
    const body = rawBody && typeof rawBody === "object" && !Array.isArray(rawBody) ? rawBody : {};
    const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
    const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
    // Only business sign-up asks whether a phone number is free (one number
    // per business account). Customers' numbers stay plain contact info.
    const forBusiness = body.accountType === "business";

    if (!rawEmail && !rawPhone) {
      return NextResponse.json(
        { error: t("auth.emailOrPhoneRequired") },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();

    if (rawEmail) {
      const normalizedEmail = rawEmail.toLowerCase();
      // The LOGIN email (neon_auth."user", unique) decides, not the copy in
      // profiles.email: that copy is made at sign-up and goes stale after an
      // email change, which wrongly refused the old address and misreported
      // the new one. Falls back to the profile copy only if the lookup fails.
      const loginRows = (await admin.sql(
        `select (p.id is not null) as has_profile
           from neon_auth."user" u left join public.profiles p on p.id = u.id
          where lower(u.email) = $1 limit 1`,
        [normalizedEmail],
      ).catch(() => null)) as Record<string, unknown>[] | null;
      let registered: boolean;
      let pending = false;
      if (loginRows) {
        registered = loginRows.length > 0 && loginRows[0].has_profile === true;
        // An auth account with no profile row: someone who signed up and then
        // reloaded or left before entering the code. It is NOT free (signing
        // up again fails), and "no account found" on Business Login was a dead
        // end. `pending` lets both forms send a sign-in code and resume.
        pending = loginRows.length > 0 && !registered;
      } else {
        const { data } = await admin.from("profiles").select("id").eq("email", normalizedEmail).limit(1);
        registered = Boolean(data && data.length > 0);
      }

      if (registered) {
        return NextResponse.json(
          {
            available: false,
            field: "email",
            code: IDENTITY_ERROR_CODES.emailTaken,
            message: t("auth.emailRegistered"),
          },
          { status: 200 }
        );
      }
      if (pending) {
        return NextResponse.json({ available: false, pending: true, field: "email" }, { status: 200 });
      }
    }

    // Phone numbers are optional contact info (auth is email-code only), so
    // for customers they are only format-checked. For a BUSINESS sign-up the
    // number must not already belong to another business account: compared in
    // canonical E.164, so "+44 7911 123456" and "07911 123456" are one number.
    // The answer is only ever "already linked" - nothing about the account.
    // (This sits behind the same per-IP limit as the email check above.)
    if (rawPhone && forBusiness) {
      const canonical = canonicalPhone(rawPhone);
      if (canonical && await isBusinessPhoneTaken(admin, canonical)) {
        return NextResponse.json(
          { available: false, field: "phone", code: IDENTITY_ERROR_CODES.phoneTaken, message: t("account.phoneTaken") },
          { status: 200 }
        );
      }
    }
    if (rawPhone && !sanitizeAndFormatPhone(rawPhone)) {
      return NextResponse.json(
        {
          available: false,
          field: "phone",
          message: t("auth.invalidPhoneFormat"),
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ available: true }, { status: 200 });
  } catch (err: unknown) {
    const status = serverErrorStatus(err);
    return NextResponse.json(
      { error: publicErrorMessage(err, t("common.unexpected"), localeFromRequest(request)) },
      { status }
    );
  }
}
