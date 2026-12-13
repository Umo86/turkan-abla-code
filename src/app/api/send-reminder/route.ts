import { NextResponse } from 'next/server';
import { publicErrorMessage } from '@/lib/publicError';
import React from 'react';
import { AppointmentReminderEmail } from '@/emails/AppointmentReminderEmail';
import { sendSms } from '@/lib/infobip';
import { getEmailFrom, getResend } from '@/lib/resendServer';
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from '@/lib/serverAuth';
import { consumeSmsAllowanceOrCredit, releaseSmsSend } from '@/lib/entitlements';
import { resolveBusinessPlan } from '@/lib/subscriptionsServer';
import { canUseSms } from '@/lib/plans';
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { DEFAULT_LOCALE, toLocale, type Locale } from "@/lib/i18n/config";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { mayMessageBookingContact } from "@/lib/bookingServer";
import { isKeepConfirmPending } from "@/lib/keepConfirmGate";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://turkanabla.com';

/** The recipient's own language, from where the switcher stored it. */
async function customerLocale(email: string): Promise<Locale> {
  try {
    const { data } = await getSupabaseAdmin()
      .from('profiles')
      .select('extra')
      .eq('email', String(email).toLowerCase())
      .maybeSingle();
    const extra = (data?.extra && typeof data.extra === 'object' ? data.extra : {}) as Record<string, unknown>;
    return toLocale(extra.locale);
  } catch {
    return DEFAULT_LOCALE;
  }
}

function sanitizePhoneNumber(phone: string): string {
  let cleaned = phone.replace(/[\s\-\(\)]/g, '');
  if (cleaned && !cleaned.startsWith('+')) {
    cleaned = '+' + cleaned;
  }
  return cleaned;
}

export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ['business', 'staff']);
    // Email not set up on this server: say so plainly (503), before any text
    // is sent or paid for - not a generic 500 after the fact.
    if (!process.env.RESEND_API_KEY) {
      console.error('[send-reminder] RESEND_API_KEY is not set - reminders cannot be emailed.');
      return NextResponse.json({ error: t("reminder.emailUnavailable") }, { status: 503 });
    }
    // Durable, not the in-memory limiter this used before: that one lived in a
    // per-instance Map and reset on every cold start, so it capped nothing.
    await enforceDurableRateLimit(`reminder:${user.uid}`, 60, 60 * 60 * 1000);
    const body = await request.json();

    // Everything about the reminder - recipient, phone, names, date - comes
    // from the BOOKING ROW, never from the request body. The old shape took
    // every field free-text, which let an authenticated business/staff account
    // send "Turkan Abla"-branded email AND SMS to arbitrary addresses/numbers
    // with arbitrary content, riding the platform's sending reputation.
    const bookingId = String(body.bookingId || "");
    if (!bookingId) {
      return NextResponse.json({ error: t("reminder.customerEmailRequired") }, { status: 400 });
    }

    // A staff member's texts are billed to the business they work for.
    const billingBusinessId = user.role === 'business' ? user.uid : String(user.profile.businessId || '');
    if (!billingBusinessId) {
      return NextResponse.json({ error: t("reminder.notYourCustomer") }, { status: 403 });
    }

    const { data: booking } = await getSupabaseAdmin()
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .maybeSingle();
    // The booking must belong to the caller's business, be live, and still be
    // in the future - there is nothing legitimate about "reminding" someone of
    // an appointment that is over or cancelled.
    if (!booking || String(booking.business_id) !== billingBusinessId) {
      return NextResponse.json({ error: t("reminder.notYourCustomer") }, { status: 403 });
    }
    // L10: a staff member reminds THEIR OWN clients only. The owner can
    // remind anyone; staff texts are billed to the owner, so a staff account
    // must not be able to spend the business's SMS credit on every booking.
    if (user.role === 'staff' && String(booking.staff_id || '') !== user.uid) {
      return NextResponse.json({ error: t("reminder.notYourCustomer") }, { status: 403 });
    }
    if (!["booked", "confirmed"].includes(String(booking.status)) || Number(booking.start_ms) <= Date.now()) {
      return NextResponse.json({ error: t("reminder.notYourCustomer") }, { status: 400 });
    }

    // A contact the business typed in by hand is only messaged for a
    // published/verified business and within its daily allowance.
    if (!(await mayMessageBookingContact(getSupabaseAdmin(), booking as Record<string, unknown>))) {
      return NextResponse.json({ error: t("reminder.contactNotAllowed") }, { status: 403 });
    }

    const customerEmail = String(booking.customer_email || "");
    const customerPhone = String(booking.customer_phone || "");
    const customerName = String(booking.customer_name || "");
    const businessName = String(booking.business_name || "");
    const serviceName = String(booking.service_name || "");
    const staffName = String(booking.staff_name || "");
    const appointmentDate = String(booking.date_str || "");
    const appointmentTime = String(booking.time_str || "");

    if (!customerEmail) {
      return NextResponse.json(
        { error: t("reminder.customerEmailRequired") },
        { status: 400 }
      );
    }

    // Display-only extra: the salon's public address for the email footer.
    let businessAddress = "";
    try {
      const { data: businessRow } = await getSupabaseAdmin()
        .from('businesses')
        .select('extra')
        .eq('id', billingBusinessId)
        .maybeSingle();
      businessAddress = String(((businessRow?.extra || {}) as Record<string, unknown>).businessAddress || "");
    } catch {
      // best-effort
    }

    // The reminder is read by the CUSTOMER, so it is composed in their stored
    // language - not the language of the salon staff member who pressed send.
    const recipientLocale = await customerLocale(customerEmail);
    const tEmail = makeT(emailMessages, recipientLocale);

    let smsId: string | null = null;
    let smsSkippedNoCredit = false;
    let smsSkippedPlan = false;
    // "Is this you?" still unanswered: the number may have been planted by
    // whoever pre-registered her address (keepConfirmGate) - email only.
    const phoneUnconfirmed = Boolean(booking.customer_id) && (await isKeepConfirmPending(getSupabaseAdmin(), booking.customer_id));
    if (!phoneUnconfirmed && customerPhone && typeof customerPhone === 'string' && customerPhone.trim()) {
      const sanitizedPhone = sanitizePhoneNumber(customerPhone);
      if (!/^\+[1-9]\d{6,14}$/.test(sanitizedPhone)) {
        console.warn('Invalid customerPhone format for SMS:', customerPhone);
      } else if (!billingBusinessId) {
        console.warn('No business to bill for this SMS; sending email only.');
      } else {
        // EVERY SMS-side failure is contained here. The email below is free,
        // always allowed, and is the part the customer actually depends on, so
        // nothing about texting may prevent it - not the plan lookup, not the
        // debit RPC, not the provider. consumeSmsAllowanceOrCredit throws when
        // its RPC errors, and that throw used to escape to the route's outer
        // catch and return 500 with no email sent at all.
        try {
          // PLAN GATE, and it runs BEFORE the debit: SMS is a Small/Big
          // feature, so a Free business must never lose a prepaid credit to a
          // message its tier does not include. Credits alone used to be the
          // only gate here. The plan is also what says how many texts are
          // INCLUDED this month.
          const plan = await resolveBusinessPlan(billingBusinessId);
          if (!canUseSms(plan)) {
            smsSkippedPlan = true;
          } else {
            // Included allowance first, prepaid credit only once that is spent
            // - one atomic RPC decides and records it. Either way the debit
            // happens BEFORE dispatch and is refunded to the pot it came from
            // if the provider rejects it. This route previously had no gate at
            // all - any business or staff account could send unlimited texts
            // at the platform's expense.
            const spent = await consumeSmsAllowanceOrCredit(billingBusinessId, plan, 'manual_reminder', null);
            if (!spent) {
              smsSkippedNoCredit = true;
            } else {
              const rawText = tEmail("sms.reminder", {
                name: customerName || tEmail("shell.defaultName"),
                service: serviceName || tEmail("value.appointment"),
                business: businessName || "Turkan Abla",
                date: appointmentDate || "",
                time: appointmentTime || "",
              });
              const smsText = rawText.slice(0, 160);
              try {
                const smsResult = await sendSms(sanitizedPhone, smsText);
                if (smsResult.sent) {
                  smsId = 'sent';
                } else {
                  console.warn('SMS reminder skipped:', smsResult.skipped);
                  await releaseSmsSend(billingBusinessId, spent, null);
                }
              } catch (smsError) {
                console.warn('Unexpected error sending SMS reminder:', smsError);
                await releaseSmsSend(billingBusinessId, spent, null);
              }
            }
          }
        } catch (smsGateError) {
          // Plan lookup or the debit RPC itself failed. Nothing was dispatched
          // and nothing is known to have been spent, so there is nothing to
          // refund; log it and fall through to the email.
          console.error('SMS gate/debit failed; sending the reminder email only:', smsGateError);
        }
      }
    }

    const dashboardUrl = `${APP_URL}/customer/dashboard?tab=bookings`;

    const data = await getResend().emails.send({
      from: `Turkan Abla <${getEmailFrom()}>`,
      to: [customerEmail],
      // Same dictionary key as the reminder cron in src/lib/bookingEmails.ts.
      subject: tEmail("subject.reminder", {
        service: serviceName || tEmail("value.appointment"),
        business: businessName || "Turkan Abla",
      }),
      react: React.createElement(AppointmentReminderEmail, {
        locale: recipientLocale,
        customerName,
        businessName,
        serviceName,
        staffName,
        appointmentDate,
        appointmentTime,
        businessAddress,
        dashboardUrl,
      }),
    });

    if (data.error) {
      // Resend refused it (it returns the error rather than throwing). Logged
      // for us; the owner gets a plain message, not the provider's text.
      console.error('[send-reminder] email provider refused the reminder:', data.error.name, data.error.message);
      return NextResponse.json({ error: t("reminder.emailFailed"), smsId }, { status: 502 });
    }
    const emailId = data.data?.id ?? null;

    // The email always goes out - it's free. smsSkippedNoCredit means BOTH pots
    // are empty (the month's included texts are spent and there is no prepaid
    // credit), so the UI prompts a top-up rather than silently dropping the
    // text; smsSkippedPlan says the tier is the reason, so the prompt is an
    // upgrade instead.
    return NextResponse.json({ success: true, smsId, emailId, smsSkippedNoCredit, smsSkippedPlan });
  } catch (error: unknown) {
    console.error('Reminder email error:', error);
    const message = publicErrorMessage(error, t("reminder.sendFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
