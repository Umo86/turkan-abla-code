import { NextResponse } from 'next/server';
import { publicErrorMessage } from "@/lib/publicError";
import React from 'react';
import { BusinessWelcomeEmail } from '@/emails/BusinessWelcomeEmail';
import { getEmailFrom, getResend } from '@/lib/resendServer';
import { enforceDurableRateLimit, requireServerRole, serverErrorStatus } from '@/lib/serverAuth';
import { isLocalContactVerificationBypassEnabled } from '@/lib/localEnvironment';
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { businessCountry } from "@/lib/entitlements";
import { cardAvailableInCountry } from "@/lib/paymentMethods";

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  const tEmail = makeT(emailMessages, locale);
  try {
    const user = await requireServerRole(request, ['business']);
    await enforceDurableRateLimit(`welcome-business:${user.uid}`, 2, 60 * 60 * 1000);
    const { email, businessName } = await request.json();

    if (isLocalContactVerificationBypassEnabled()) {
      return NextResponse.json({ success: true, delivered: false, local: true });
    }

    if (!email) {
      return NextResponse.json(
        { error: t("emailRoute.missingFields") },
        { status: 400 }
      );
    }

    if (email.toLowerCase() !== user.email.toLowerCase()) {
      return NextResponse.json({ error: t("emailRoute.accountMismatch") }, { status: 403 });
    }
    // The email's "next steps" follow the business's REGISTERED country, read
    // on the server (never from the request): where Stripe exists it can turn
    // on card payments; in Turkey customers pay at the salon.
    const cardAvailable = cardAvailableInCountry(await businessCountry(user.uid).catch(() => "GB"));
    const data = await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [email],
      subject: tEmail("subject.welcomeBusiness", { name: businessName || tEmail("value.partner") }),
      react: React.createElement(BusinessWelcomeEmail, { locale, businessName, cardAvailable }),
    });

    return NextResponse.json(data);
  } catch (error: unknown) {
    console.error('Resend API Error:', error);
    const message = publicErrorMessage(error, t("emailRoute.sendFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
