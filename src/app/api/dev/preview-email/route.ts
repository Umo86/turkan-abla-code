import { NextResponse } from "next/server";
import * as React from "react";
import { render } from "@react-email/render";
import { getEmailFrom, getResend } from "@/lib/resendServer";

import { StaffInviteEmail } from "@/emails/StaffInviteEmail";
import { CustomerWelcomeEmail } from "@/emails/CustomerWelcomeEmail";
import { BusinessWelcomeEmail } from "@/emails/BusinessWelcomeEmail";
import { BookingConfirmationEmail } from "@/emails/BookingConfirmationEmail";
import { AppointmentReminderEmail } from "@/emails/AppointmentReminderEmail";
import { VoucherPurchaseEmail } from "@/emails/VoucherPurchaseEmail";
import { CampaignEmail } from "@/emails/CampaignEmail";
import { LifecycleEmail } from "@/emails/LifecycleEmail";
import { giftCardEmailContent } from "@/emails/giftCardEmail";

/**
 * DEV-ONLY email preview. Renders a template to HTML so the design (padding,
 * spacing) can be reviewed in a browser without sending a live email.
 * 404s in production — never a shipping surface.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TEMPLATES: Record<string, { Comp: React.ComponentType<any>; props: Record<string, unknown> }> = {
  staffInvite: {
    Comp: StaffInviteEmail,
    props: { locale: "en", businessName: "Turkan QA Salon", inviteLink: "https://turkanabla.com/business/login?inviteId=demo" },
  },
  customerWelcome: {
    Comp: CustomerWelcomeEmail,
    props: { locale: "en", customerName: "Alex Taylor" },
  },
  businessWelcome: {
    Comp: BusinessWelcomeEmail,
    props: { locale: "en", businessName: "Turkan QA Salon", ownerName: "Alex Taylor" },
  },
  bookingConfirmation: {
    Comp: BookingConfirmationEmail,
    props: {
      locale: "en", customerName: "Alex Taylor", businessName: "Turkan QA Salon",
      serviceName: "Deposit Test Cut", staffName: "QA Test Staff",
      appointmentDate: "Monday, 1 September 2026", appointmentTime: "14:30",
      businessAddress: "1 Test Street, London", depositAmount: "£13.50", priceAmount: "£45.00",
    },
  },
  reminder: {
    Comp: AppointmentReminderEmail,
    props: {
      locale: "en", customerName: "Alex Taylor", businessName: "Turkan QA Salon",
      serviceName: "Deposit Test Cut", staffName: "QA Test Staff",
      appointmentDate: "Monday, 1 September 2026", appointmentTime: "14:30",
      businessAddress: "1 Test Street, London", dashboardUrl: "https://turkanabla.com/customer/dashboard",
    },
  },
  voucher: {
    Comp: VoucherPurchaseEmail,
    props: {
      locale: "en", customerName: "Alex Taylor", businessName: "Turkan QA Salon",
      offerTitle: "Signature Facial", code: "TA-DEMO-1234", amountPaid: "£29.00", expiresAt: "31 December 2026",
    },
  },
  campaign: {
    Comp: CampaignEmail,
    props: { locale: "en", businessName: "Turkan QA Salon", subject: "Autumn treatments", body: "A little something for the new season." },
  },
  lifecycle: {
    Comp: LifecycleEmail,
    props: { locale: "en", customerName: "Alex Taylor" },
  },
};

export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const params = new URL(request.url).searchParams;
  const key = params.get("t") || "staffInvite";
  let element: React.ReactElement;
  if (key === "giftCard") {
    // ?t=giftCard&kind=issued|bought|gift&lang=en|tr - the same builder the
    // live gift-card email uses (src/emails/giftCardEmail.ts).
    const kind = params.get("kind") === "bought" ? "bought" : params.get("kind") === "gift" ? "gift" : "issued";
    const { props } = giftCardEmailContent({
      locale: params.get("lang") === "tr" ? "tr" : "en",
      businessName: "Turkan QA Salon",
      businessUrl: "https://turkanabla.com/business/turkan-qa-salon",
      code: "0123456789ABCDEF",
      amountMinor: 5000,
      currency: "GBP",
      expiresAt: Date.UTC(2027, 11, 6),
      kind,
      recipientName: "Alex Taylor",
      fromName: kind === "gift" ? "Deniz" : undefined,
      message: kind === "gift" ? "Happy birthday!" : undefined,
    });
    element = React.createElement(LifecycleEmail, props) as React.ReactElement;
  } else {
    const entry = TEMPLATES[key];
    if (!entry) {
      return NextResponse.json({ error: "Unknown template", available: [...Object.keys(TEMPLATES), "giftCard"] }, { status: 400 });
    }
    element = React.createElement(entry.Comp, entry.props) as React.ReactElement;
  }
  const html = await render(element);

  // ?send=<email> — dev-only: mail this rendered template to an address so the
  // real design (padding, hero) can be reviewed in an inbox before deploying.
  const to = new URL(request.url).searchParams.get("send");
  if (to) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
      return NextResponse.json({ error: "Invalid 'send' email address." }, { status: 400 });
    }
    const result = await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [to],
      subject: `[TEST] ${key} email preview`,
      html,
    });
    return NextResponse.json({ sent: !result.error, to, template: key, id: result.data?.id ?? null, error: result.error?.message ?? null });
  }

  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
