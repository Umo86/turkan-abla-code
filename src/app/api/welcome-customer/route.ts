import { NextResponse } from 'next/server';
import { publicErrorMessage } from "@/lib/publicError";
import React from 'react';
import { CustomerWelcomeEmail } from '@/emails/CustomerWelcomeEmail';
import { getEmailFrom, getResend } from '@/lib/resendServer';
import { enforceDurableRateLimit, requireServerRole, serverErrorStatus } from '@/lib/serverAuth';
import { isLocalContactVerificationBypassEnabled } from '@/lib/localEnvironment';
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { emailMessages } from "@/lib/i18n/messages/emails";

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  const tEmail = makeT(emailMessages, locale);
  try {
    const user = await requireServerRole(request, ['customer']);
    await enforceDurableRateLimit(`welcome-customer:${user.uid}`, 2, 60 * 60 * 1000);

    const apiKey = process.env.RESEND_API_KEY;
    const isMockedOrMissing = !apiKey || apiKey === "mock" || apiKey.includes("mock");
    if (isLocalContactVerificationBypassEnabled() || isMockedOrMissing) {
      return NextResponse.json({ success: true, bypassed: true });
    }

    const { email, customerName } = await request.json();

    if (!email) {
      return NextResponse.json(
        { error: t("emailRoute.missingFields") },
        { status: 400 }
      );
    }

    if (email.toLowerCase() !== user.email.toLowerCase()) {
      return NextResponse.json({ error: t("emailRoute.accountMismatch") }, { status: 403 });
    }
    const data = await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [email],
      subject: tEmail("subject.welcomeCustomer", { name: customerName || tEmail("shell.defaultName") }),
      react: React.createElement(CustomerWelcomeEmail, { locale, customerName }),
    });

    return NextResponse.json(data);
  } catch (error: unknown) {
    console.error('Resend API Error:', error);
    const message = publicErrorMessage(error, t("emailRoute.sendFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
