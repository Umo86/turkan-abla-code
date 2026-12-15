import "server-only";

import React from "react";
import { BookingConfirmationEmail } from "@/emails/BookingConfirmationEmail";
import { AppointmentReminderEmail } from "@/emails/AppointmentReminderEmail";
import { LifecycleEmail } from "@/emails/LifecycleEmail";
import { getEmailFrom, getResend } from "@/lib/resendServer";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { sendSms } from "@/lib/infobip";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import type { Locale } from "@/lib/i18n/config";
import { DEFAULT_LOCALE, toLocale } from "@/lib/i18n/config";
import { formatLongDate, formatMoney, formatTime } from "@/lib/i18n/format";
import { makeT } from "@/lib/i18n/t";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { businessEmailLocale } from "@/lib/businessLocale";

// Shared lifecycle-email helpers for the booking engine (roadmap Phase 2).
// Both the bookings API route (confirmation on create) and the reminder cron
// reuse these so the field mapping / formatting lives in exactly one place.
//
// Emails are best-effort: callers should not block or fail the underlying
// booking action if sending throws. When the local emulator contact-bypass is
// on, sending is skipped entirely (no RESEND_API_KEY needed for local testing).
//
// LANGUAGE FOLLOWS THE RECIPIENT. There is no request here - reminders come
// from a cron job and confirmations can come from a Stripe webhook - so the
// locale is read from where the reader stored it: `profiles.extra.locale` for a
// customer (written by POST /api/account/locale) and `businesses.settings.locale`
// for a salon. Both are existing jsonb buckets, so no migration is needed.

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://turkanabla.com";

/** Stored bookings.cancellation_reason when the business deleted its account (shown translated). */
export const BUSINESS_CLOSED_REASON = "The business has closed its account";
/** Stored bookings.cancellation_reason when the customer deleted their account (shown translated). */
export const CUSTOMER_DELETED_ACCOUNT_REASON = "Customer deleted their account";

// Minimal shape both callers can satisfy from a stored booking document.
export interface BookingEmailData {
  businessId: string;
  /** Enables the deep reschedule link; absent on older callers. */
  bookingId?: string;
  customerId?: string;
  /** Signed one-click unsubscribe link — set for marketing-nature nurture emails. */
  unsubscribeUrl?: string;
  customerEmail?: string;
  customerName?: string;
  businessName?: string;
  serviceName?: string;
  staffName?: string;
  dateStr: string; // "yyyy-MM-dd"
  time: string; // "HH:mm"
  /**
   * The CUSTOMER's language, when the caller already knows it (a route that
   * held the request can pass localeFromRequest()). Otherwise it is looked up
   * from the profile row. Ignored by the business-facing sends, which follow
   * the salon's own preference.
   */
  locale?: Locale;
}

// "2026-07-18" -> "Saturday, 18 July 2026" / "18 Temmuz 2026 Cumartesi".
// Parsed at noon to dodge any DST/TZ edge that could roll the date across
// midnight. Display only - the yyyy-MM-dd string itself stays the storage key.
function longDate(locale: Locale, dateStr: string): string {
  const parsed = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return formatLongDate(locale, parsed);
}

/** "14:30" -> "2:30 PM" in English, "14:30" in Turkish. */
function clockTime(locale: Locale, time: string): string {
  return formatTime(locale, time);
}

/**
 * r58 round 7 (J2): Resend's SDK reports API errors (a 422, a bad address) and
 * network failures in its result's `error` rather than throwing, so a send
 * counts as delivered only when no error came back. A thrown error counts as
 * not delivered too. Never throws; logs the failure (no address).
 */
async function deliver(what: string, send: () => Promise<unknown>): Promise<boolean> {
  try {
    const result = await send();
    const error = result && typeof result === "object" ? (result as { error?: unknown }).error : null;
    if (error) {
      const name = typeof error === "object" && error ? String((error as { name?: unknown }).name || "error") : "error";
      console.warn(`[email] ${what} not sent:`, name);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(`[email] ${what} not sent:`, error instanceof Error ? error.name : typeof error);
    return false;
  }
}

/** A jsonb bucket's `locale` key, widened to a supported language. */
function localeFromBucket(bucket: unknown): Locale {
  if (!bucket || typeof bucket !== "object") return DEFAULT_LOCALE;
  return toLocale((bucket as Record<string, unknown>).locale);
}

/**
 * Pulls the business's public-facing address/contact for the email body.
 *
 * Reads public.businesses. The publish* flags and the free-text address fields
 * never got dedicated columns, so they live in the `extra` jsonb blob - same
 * convention as profiles (see src/lib/profileMapping.ts). The salon's own
 * language rides along from `settings` at no extra query cost.
 */
async function loadBusinessContact(businessId: string) {
  const fallback = { address: "", email: "", phone: "", locale: DEFAULT_LOCALE };
  try {
    const { data: row } = await getSupabaseAdmin()
      .from("businesses")
      .select("business_phone, matching_profile, settings, extra")
      .eq("id", businessId)
      .maybeSingle();
    if (!row) return fallback;

    const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
    const matching = (row.matching_profile && typeof row.matching_profile === "object" ? row.matching_profile : {}) as Record<string, unknown>;

    const address =
      extra.publishAddress === true
        ? extra.businessAddress || extra.serviceLocation || ""
        : extra.serviceLocation || matching.city || "";

    return {
      address: String(address),
      email: extra.publishEmail === true ? String(extra.businessEmail || "") : "",
      phone: extra.publishPhone === true ? String(row.business_phone || extra.phone || "") : "",
      locale: localeFromBucket(row.settings),
    };
  } catch {
    return fallback;
  }
}

/**
 * The CUSTOMER's language. Prefers what the caller already knows, then the
 * preference the language switcher stored on the profile, then English.
 */
async function customerLocale(booking: BookingEmailData): Promise<Locale> {
  if (booking.locale) return booking.locale;
  const id = String(booking.customerId || "");
  const email = String(booking.customerEmail || "").toLowerCase();
  if (!id && !email) return DEFAULT_LOCALE;
  try {
    const query = getSupabaseAdmin().from("profiles").select("extra");
    const { data } = await (id ? query.eq("id", id) : query.eq("email", email)).maybeSingle();
    return localeFromBucket(data?.extra);
  } catch {
    return DEFAULT_LOCALE;
  }
}

export async function sendBookingConfirmationEmail(
  booking: BookingEmailData
): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (!booking.customerEmail) return { sent: false };
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };

  const locale = await customerLocale(booking);
  const t = makeT(emailMessages, locale);
  const contact = await loadBusinessContact(booking.businessId);
  const businessName = booking.businessName || "Turkan Abla";
  const serviceName = booking.serviceName || t("value.appointment");

  const accepted = await getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [booking.customerEmail],
    subject: t("subject.confirmation", { service: serviceName, business: businessName }),
    react: React.createElement(BookingConfirmationEmail, {
      locale,
      customerName: booking.customerName || undefined,
      businessName,
      serviceName,
      staffName: booking.staffName || undefined,
      appointmentDate: longDate(locale, booking.dateStr),
      appointmentTime: clockTime(locale, booking.time),
      businessAddress: contact.address,
      businessEmail: contact.email || undefined,
      businessPhone: contact.phone || undefined,
      // Deep link to the booking itself, not the dashboard index. /reschedule
      // requires a signed-in session and loads the booking under RLS, so an
      // intercepted link still cannot expose or move someone else's booking.
      rescheduleUrl: booking.bookingId
        ? `${APP_URL}/reschedule?bookingId=${encodeURIComponent(booking.bookingId)}`
        : `${APP_URL}/customer/dashboard?tab=bookings`,
    }),
  },booking.bookingId ? {idempotencyKey:"confirmation-"+booking.bookingId}:undefined);
  if(accepted.error||!accepted.data?.id)throw new Error("Confirmation not accepted");
  return { sent: true };
}

export async function sendAppointmentReminderEmail(
  booking: BookingEmailData
): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (!booking.customerEmail) return { sent: false };
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };

  const locale = await customerLocale(booking);
  const t = makeT(emailMessages, locale);
  const contact = await loadBusinessContact(booking.businessId);
  const businessName = booking.businessName || "Turkan Abla";
  const serviceName = booking.serviceName || t("value.appointment");

  await getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [booking.customerEmail],
    // One dictionary key for this subject; /api/send-reminder uses the same one.
    subject: t("subject.reminder", { service: serviceName, business: businessName }),
    react: React.createElement(AppointmentReminderEmail, {
      locale,
      customerName: booking.customerName || undefined,
      businessName,
      serviceName,
      staffName: booking.staffName || undefined,
      appointmentDate: longDate(locale, booking.dateStr),
      appointmentTime: clockTime(locale, booking.time),
      businessAddress: contact.address,
      dashboardUrl: `${APP_URL}/customer/dashboard?tab=bookings`,
    }),
  });
  return { sent: true };
}

/**
 * Booking-confirmation text message, sent alongside the confirmation email
 * when an SMS provider is configured (see src/lib/infobip.ts). Best-effort and
 * currently free of charge to the business - unlike manual reminders, no SMS
 * credit is debited (owner decision pending on whether confirmations should
 * bill).
 */
export async function sendBookingConfirmationSms(
  booking: BookingEmailData,
  customerPhone: string
): Promise<{ sent: boolean; skipped?: string }> {
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, skipped: "local-bypass" };
  const trimmed = customerPhone.trim();
  if (!trimmed) return { sent: false, skipped: "no-phone" };

  const locale = await customerLocale(booking);
  const t = makeT(emailMessages, locale);
  // bookings.customer_phone is stored without the leading + (447...).
  const phone = trimmed.startsWith("+") ? trimmed : `+${trimmed}`;
  const text = t("sms.confirmation", {
    name: booking.customerName || t("shell.defaultName"),
    service: booking.serviceName || t("value.appointment"),
    business: booking.businessName || "Turkan Abla",
    date: longDate(locale, booking.dateStr),
    time: clockTime(locale, booking.time),
    url: `${APP_URL}/customer/dashboard`,
  });
  return sendSms(phone, text);
}

type Translate = ReturnType<typeof makeT<(typeof emailMessages)["en"]>>;

/**
 * bookings.cancellation_reason is free text, but the app itself writes exactly
 * two sentinel values (see updateBookingStatus / deleteBooking in lib/bookings).
 * Those are STORED in English - they are data, and rows already hold them - so
 * they are mapped to copy here, at the render site, the same way the discover
 * page translates nextAvailabilityLabel. Anything a business owner typed by
 * hand falls through unchanged; we cannot translate free text.
 */
const CANCELLATION_REASON_KEYS: Record<string, "reason.cancelledByCustomer" | "reason.cancelledByBusiness" | "reason.businessClosed" | "reason.customerDeletedAccount"> = {
  "Cancelled by customer": "reason.cancelledByCustomer",
  "Cancelled by business": "reason.cancelledByBusiness",
  // r58 round 7 (J4): written by account deletion (stored on the booking
  // without the full stop; the email used to pass it with one).
  [BUSINESS_CLOSED_REASON]: "reason.businessClosed",
  "The business has closed its account.": "reason.businessClosed",
  "The business closed its account": "reason.businessClosed",
  [CUSTOMER_DELETED_ACCOUNT_REASON]: "reason.customerDeletedAccount",
};

function cancellationIntro(t: Translate, refund: CancellationRefundNote | null | undefined, businessName: string, businessClosed = false): string {
  if (!refund || !(refund.amountMinor > 0)) return t("cancellation.intro");
  const amount = formatMoney(refund.amountMinor, String(refund.currency || "gbp").toUpperCase());
  if (refund.status === "owed") {
    // J4: never "contact them" about a business that has closed.
    return businessClosed
      ? t("cancellation.introRefundOwedClosed", { amount, business: businessName })
      : t("cancellation.introRefundOwed", { amount, business: businessName });
  }
  return t("cancellation.introRefunded", { amount });
}

function cancellationNote(t: Translate, reason: string | undefined): string | undefined {
  if (!reason) return undefined;
  const key = CANCELLATION_REASON_KEYS[reason];
  return t("detail.reason", { reason: key ? t(key) : reason });
}

// Shared detail rows every appointment-scoped lifecycle email shows. The row
// LABELS are copy, so they are translated; the values are booking data.
function appointmentDetails(
  t: Translate,
  locale: Locale,
  booking: BookingEmailData,
  contact: { address: string }
) {
  return [
    { label: t("detail.service"), value: booking.serviceName || t("value.appointment") },
    { label: t("detail.specialist"), value: booking.staffName || t("value.yourSpecialist") },
    { label: t("detail.salon"), value: booking.businessName || "Turkan Abla" },
    { label: t("detail.date"), value: longDate(locale, booking.dateStr) },
    { label: t("detail.time"), value: clockTime(locale, booking.time) },
    ...(contact.address ? [{ label: t("detail.address"), value: contact.address }] : []),
  ];
}

/**
 * Where to reach the BUSINESS itself - deliberately different from
 * loadBusinessContact(), which returns only what the salon has agreed to
 * PUBLISH to customers. A notification about their own diary goes to their
 * account email regardless of publish flags; a dedicated bookings inbox in
 * `extra.businessEmail` wins when they have set one. The salon's language comes
 * back with it, from the same row.
 */
async function loadBusinessNotifyEmail(businessId: string): Promise<{ email: string; locale: Locale }> {
  try {
    const admin = getSupabaseAdmin();
    const { data: business } = await admin
      .from("businesses")
      .select("owner_id, settings, extra, matching_profile")
      .eq("id", businessId)
      .maybeSingle();
    const extra = (business?.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
    const settings = (business?.settings && typeof business.settings === "object" ? business.settings : {}) as Record<string, unknown>;
    const matching = (business?.matching_profile && typeof business.matching_profile === "object" ? business.matching_profile : {}) as Record<string, unknown>;

    // businesses.id is the owner's uid in this schema; owner_id is kept in
    // step, so either resolves the account holder's profile - their address
    // and (r58 round 7, J3) the language they chose on the site.
    const ownerId = String(business?.owner_id || businessId);
    const { data: profile } = await admin.from("profiles").select("email, extra").eq("id", ownerId).maybeSingle();
    const ownerExtra = (profile?.extra && typeof profile.extra === "object" ? profile.extra : {}) as Record<string, unknown>;
    const locale = businessEmailLocale({ settingsLocale: settings.locale, ownerLocale: ownerExtra.locale, country: matching.country });

    const preferred = String(extra.businessEmail || "").trim();
    if (preferred.includes("@")) return { email: preferred, locale };
    const accountEmail = String(profile?.email || "").trim();
    return { email: accountEmail.includes("@") ? accountEmail : "", locale };
  } catch {
    return { email: "", locale: DEFAULT_LOCALE };
  }
}

/**
 * Tells the SALON that their diary changed.
 *
 * Every lifecycle email before this one went to the customer only, so an
 * owner's sole notice of a new or cancelled booking was spotting it in the
 * dashboard calendar - which, until the realtime publication was fixed in
 * migration 0015, did not even refresh on its own.
 */
export async function sendBusinessBookingNotification(
  booking: BookingEmailData & { customerPhone?: string; cancellationReason?: string },
  kind: "created" | "cancelled"
): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };
  const notify = await loadBusinessNotifyEmail(booking.businessId);
  if (!notify.email) return { sent: false };

  // This one reads in the SALON's language, not the customer's.
  const locale = notify.locale;
  const t = makeT(emailMessages, locale);
  const businessName = booking.businessName || t("value.yourBusiness");
  const created = kind === "created";
  const customerLabel = booking.customerName || t("value.aCustomer");
  const serviceName = booking.serviceName || t("value.appointment");
  const dateLabel = longDate(locale, booking.dateStr);

  const details = [
    { label: t("detail.service"), value: serviceName },
    { label: t("detail.specialist"), value: booking.staffName || t("value.unassigned") },
    { label: t("detail.date"), value: dateLabel },
    { label: t("detail.time"), value: clockTime(locale, booking.time) },
    { label: t("detail.customer"), value: customerLabel },
    ...(booking.customerEmail ? [{ label: t("detail.email"), value: booking.customerEmail }] : []),
    ...(booking.customerPhone ? [{ label: t("detail.phone"), value: booking.customerPhone }] : []),
  ];

  const sent = await deliver("business booking notification", () => getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [notify.email],
    subject: created
      ? t("subject.businessNewBooking", { service: serviceName, date: dateLabel })
      : t("subject.businessCancelled", { service: serviceName, date: dateLabel }),
    react: React.createElement(LifecycleEmail, {
      locale,
      previewText: created
        ? t("businessBooking.previewCreated", { customer: customerLabel, service: serviceName })
        : t("businessBooking.previewCancelled", { customer: customerLabel, service: serviceName }),
      heroImage: "vogue_business_welcome.jpg",
      heroAlt: created ? t("businessBooking.heroAltCreated") : t("businessBooking.heroAltCancelled"),
      eyebrow: created ? t("businessBooking.eyebrowCreated") : t("businessBooking.eyebrowCancelled"),
      heading: created ? t("businessBooking.headingCreated") : t("businessBooking.headingCancelled"),
      subheading: businessName,
      greetingName: businessName,
      intro: created
        ? t("businessBooking.introCreated", { customer: customerLabel })
        : t("businessBooking.introCancelled", { customer: customerLabel }),
      detailsTitle: created
        ? t("businessBooking.detailsTitleCreated")
        : t("businessBooking.detailsTitleCancelled"),
      details,
      note: !created ? cancellationNote(t, booking.cancellationReason) : undefined,
      ctaLabel: t("businessBooking.cta"),
      ctaUrl: `${APP_URL}/dashboard?tab=calendar`,
      outro: t("businessBooking.outro"),
      businessName,
    }),
  }, created && booking.bookingId ? {idempotencyKey:"business-created-"+booking.bookingId}:undefined));
  return { sent };
}

// Sent to the customer when a booking is cancelled (by either party).
/**
 * Round 6 (H3): money paid online for a cancelled booking. "refunded": the
 * site refunded it; "owed": the site could not (the business's own Stripe
 * keys are gone), so the BUSINESS must refund it - the email must then never
 * say "no further action is needed".
 */
export interface CancellationRefundNote {
  status: "refunded" | "owed";
  amountMinor: number;
  currency: string;
}

/** Sums refund amounts per state; null when nothing was paid back or is owed. */
export function cancellationRefundNote(refunds: {
  issued?: Array<{ amountMinor: number }>;
  manual?: Array<{ amountMinor: number; currency: string }>;
  currency?: string;
}): CancellationRefundNote | null {
  const owed = (refunds.manual ?? []).reduce((sum, item) => sum + Math.max(0, Number(item.amountMinor) || 0), 0);
  if (owed > 0) return { status: "owed", amountMinor: owed, currency: refunds.manual?.[0]?.currency || refunds.currency || "gbp" };
  const refunded = (refunds.issued ?? []).reduce((sum, item) => sum + Math.max(0, Number(item.amountMinor) || 0), 0);
  if (refunded > 0) return { status: "refunded", amountMinor: refunded, currency: refunds.currency || "gbp" };
  return null;
}

export async function sendBookingCancellationEmail(
  booking: BookingEmailData & {
    cancellationReason?: string;
    refund?: CancellationRefundNote | null;
    /**
     * r58 round 7 (J4): the business deleted its account. The button goes to
     * /discover (in the reader's language), not the deleted business page, and
     * nothing tells the customer to contact the business.
     */
    businessClosed?: boolean;
  }
): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (!booking.customerEmail) return { sent: false };
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };

  const locale = await customerLocale(booking);
  const t = makeT(emailMessages, locale);
  const contact = await loadBusinessContact(booking.businessId);
  const businessName = booking.businessName || "Turkan Abla";
  const serviceName = booking.serviceName || t("value.yourAppointment");
  const customerName = booking.customerName || t("shell.defaultName");
  const closed = booking.businessClosed === true;

  const customerEmail = booking.customerEmail;
  const sent = await deliver("booking cancellation", () => getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [customerEmail],
    subject: t("subject.cancellation", { service: serviceName, business: businessName }),
    react: React.createElement(LifecycleEmail, {
      locale,
      previewText: t("cancellation.preview", { service: serviceName, business: businessName }),
      heroImage: "vogue_booking_reminder.jpg",
      heroAlt: t("cancellation.heroAlt"),
      eyebrow: t("cancellation.eyebrow"),
      heading: t("cancellation.heading"),
      subheading: t("cancellation.subheading", { name: customerName }),
      greetingName: customerName,
      intro: cancellationIntro(t, booking.refund, businessName, closed),
      detailsTitle: t("cancellation.detailsTitle"),
      details: appointmentDetails(t, locale, booking, contact),
      note: cancellationNote(t, booking.cancellationReason),
      ctaLabel: t("cancellation.cta"),
      ctaUrl: closed ? `${APP_URL}/discover?lang=${locale}` : `${APP_URL}/business/${booking.businessId}`,
      outro: closed
        ? t(booking.refund?.status === "owed" && booking.refund.amountMinor > 0 ? "cancellation.outroBusinessClosedOwed" : "cancellation.outroBusinessClosed", { business: businessName })
        : t("cancellation.outro", { business: businessName }),
      businessName,
      businessEmail: closed ? undefined : contact.email || undefined,
      businessPhone: closed ? undefined : contact.phone || undefined,
    }),
  }));
  return { sent };
}

// Sent to the customer when a booking is moved to a new date/time.
export async function sendBookingRescheduleEmail(
  booking: BookingEmailData
): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (!booking.customerEmail) return { sent: false };
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };

  const locale = await customerLocale(booking);
  const t = makeT(emailMessages, locale);
  const contact = await loadBusinessContact(booking.businessId);
  const businessName = booking.businessName || "Turkan Abla";
  const customerName = booking.customerName || t("shell.defaultName");

  await getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [booking.customerEmail],
    subject: t("subject.reschedule", { business: businessName }),
    react: React.createElement(LifecycleEmail, {
      locale,
      previewText: t("reschedule.preview", {
        business: businessName,
        date: longDate(locale, booking.dateStr),
      }),
      heroImage: "vogue_booking_confirm.jpg",
      heroAlt: t("reschedule.heroAlt"),
      eyebrow: t("reschedule.eyebrow"),
      heading: t("reschedule.heading"),
      subheading: t("reschedule.subheading", { name: customerName }),
      greetingName: customerName,
      intro: t("reschedule.intro"),
      detailsTitle: t("reschedule.detailsTitle"),
      details: appointmentDetails(t, locale, booking, contact),
      ctaLabel: t("reschedule.cta"),
      ctaUrl: `${APP_URL}/customer/dashboard?tab=bookings`,
      outro: t("reschedule.outro", { business: businessName }),
      businessName,
      businessEmail: contact.email || undefined,
      businessPhone: contact.phone || undefined,
    }),
  });
  return { sent: true };
}

// Sent to the customer after an appointment is marked completed: thank-you +
// review request (Fresha's review-volume engine).
export async function sendReviewRequestEmail(
  booking: BookingEmailData
): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (!booking.customerEmail) return { sent: false };
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };

  const locale = await customerLocale(booking);
  const t = makeT(emailMessages, locale);
  const contact = await loadBusinessContact(booking.businessId);
  const businessName = booking.businessName || "Turkan Abla";
  const customerName = booking.customerName || t("shell.defaultName");

  await getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [booking.customerEmail],
    subject: t("subject.reviewRequest", { business: businessName }),
    react: React.createElement(LifecycleEmail, {
      locale,
      previewText: t("review.preview", {
        service: booking.serviceName || t("value.appointment"),
        business: businessName,
      }),
      heroImage: "vogue_customer_welcome.jpg",
      heroAlt: t("review.heroAlt"),
      eyebrow: t("review.eyebrow"),
      heading: t("review.heading"),
      subheading: t("review.subheading", {
        service: booking.serviceName || t("value.treatment"),
        name: customerName,
      }),
      greetingName: customerName,
      intro: t("review.intro", {
        business: businessName,
        staff: booking.staffName || t("value.yourSpecialistLower"),
      }),
      reviewUrl: `${APP_URL}/business/${booking.businessId}`,
      ctaLabel: t("review.cta"),
      ctaUrl: `${APP_URL}/business/${booking.businessId}`,
      outro: t("review.outro"),
      businessName,
      businessEmail: contact.email || undefined,
      businessPhone: contact.phone || undefined,
    }),
  });
  return { sent: true };
}

// Sent to the earliest-joined waitlist entry when a booking cancellation frees
// up a slot on the day they were waiting for (roadmap Phase 5).
export async function sendWaitlistOpeningEmail(entry: {
  businessId: string;
  customerId?: string;
  customerEmail?: string;
  customerName?: string;
  businessName?: string;
  serviceName?: string;
  dateStr: string;
  locale?: Locale;
}): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (!entry.customerEmail) return { sent: false };
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };

  const locale = await customerLocale({ ...entry, time: "00:00" });
  const t = makeT(emailMessages, locale);
  const contact = await loadBusinessContact(entry.businessId);
  const businessName = entry.businessName || "Turkan Abla";
  const customerName = entry.customerName || t("shell.defaultName");
  const dateLabel = longDate(locale, entry.dateStr);

  await getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [entry.customerEmail],
    subject: t("subject.waitlist", { business: businessName }),
    react: React.createElement(LifecycleEmail, {
      locale,
      previewText: t("waitlist.preview", {
        service: entry.serviceName || t("value.appointment"),
        date: dateLabel,
      }),
      heroImage: "vogue_booking_confirm.jpg",
      heroAlt: t("waitlist.heroAlt"),
      eyebrow: t("waitlist.eyebrow"),
      heading: t("waitlist.heading"),
      subheading: t("waitlist.subheading", { name: customerName }),
      greetingName: customerName,
      intro: t("waitlist.intro", {
        service: entry.serviceName || t("value.anAppointment"),
        business: businessName,
        date: dateLabel,
      }),
      ctaLabel: t("waitlist.cta"),
      ctaUrl: `${APP_URL}/business/${entry.businessId}`,
      outro: t("waitlist.outro"),
      businessName,
      businessEmail: contact.email || undefined,
      businessPhone: contact.phone || undefined,
    }),
  });
  return { sent: true };
}

// Gentle "time for your next appointment?" nudge, sent N weeks after a
// completed visit when the customer has nothing else booked (nurture cron).
export async function sendRebookReminderEmail(
  booking: BookingEmailData
): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (!booking.customerEmail) return { sent: false };
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };

  const locale = await customerLocale(booking);
  const t = makeT(emailMessages, locale);
  const contact = await loadBusinessContact(booking.businessId);
  const businessName = booking.businessName || "Turkan Abla";
  const customerName = booking.customerName || t("shell.defaultName");

  await getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [booking.customerEmail],
    subject: t("subject.rebook", { business: businessName }),
    react: React.createElement(LifecycleEmail, {
      locale,
      previewText: t("rebook.preview", {
        service: booking.serviceName || t("value.treatment"),
        business: businessName,
      }),
      heroImage: "vogue_booking_reminder.jpg",
      heroAlt: t("rebook.heroAlt"),
      eyebrow: t("rebook.eyebrow"),
      heading: t("rebook.heading"),
      subheading: t("rebook.subheading", { name: customerName }),
      greetingName: customerName,
      intro: t("rebook.intro", {
        service: booking.serviceName || t("value.visit"),
        staff: booking.staffName || t("value.yourSpecialistLower"),
        business: businessName,
      }),
      ctaLabel: t("rebook.cta"),
      ctaUrl: `${APP_URL}/business/${booking.businessId}`,
      outro: t("rebook.outro"),
      businessName,
      businessEmail: contact.email || undefined,
      businessPhone: contact.phone || undefined,
      unsubscribeUrl: booking.unsubscribeUrl,
    }),
  });
  return { sent: true };
}

// Win-back for lapsed customers (no visit in ~60+ days, nothing upcoming).
export async function sendWinBackEmail(
  booking: BookingEmailData
): Promise<{ sent: boolean; suppressed?: boolean }> {
  if (!booking.customerEmail) return { sent: false };
  if (isLocalContactVerificationBypassEnabled()) return { sent: false, suppressed: true };

  const locale = await customerLocale(booking);
  const t = makeT(emailMessages, locale);
  const contact = await loadBusinessContact(booking.businessId);
  const businessName = booking.businessName || "Turkan Abla";
  const customerName = booking.customerName || t("shell.defaultName");

  await getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [booking.customerEmail],
    subject: t("subject.winBack", { business: businessName }),
    react: React.createElement(LifecycleEmail, {
      locale,
      previewText: t("winBack.preview", { business: businessName }),
      heroImage: "vogue_customer_welcome.jpg",
      heroAlt: t("winBack.heroAlt"),
      eyebrow: t("winBack.eyebrow"),
      heading: t("winBack.heading"),
      subheading: t("winBack.subheading", { name: customerName }),
      greetingName: customerName,
      intro: t("winBack.intro", { business: businessName }),
      ctaLabel: t("winBack.cta"),
      ctaUrl: `${APP_URL}/business/${booking.businessId}`,
      outro: t("winBack.outro"),
      businessName,
      businessEmail: contact.email || undefined,
      businessPhone: contact.phone || undefined,
      unsubscribeUrl: booking.unsubscribeUrl,
    }),
  });
  return { sent: true };
}

/**
 * Round 5 (G4): tells the BUSINESS that a cancelled booking was paid with its
 * own Stripe keys, which are no longer connected, so the site could not
 * refund it - the owner must refund the customer from the Stripe Dashboard.
 * Plain text, in the salon's language. Best effort (the caller logs).
 */
export async function sendManualRefundNeededEmail(input: {
  businessId: string;
  bookingId: string;
  serviceName: string;
  customerName: string;
  customerEmail?: string | null;
  dateStr: string;
  time: string;
  amountMinor: number;
  currency: string;
  /**
   * Round 6 (H3): true only when the customer really was told the business
   * will refund them (the in-app notice on their own cancel, or the
   * cancellation email with the "will refund" wording).
   */
  customerTold: boolean;
  /**
   * The customer deleted their own account (that cancelled the booking): they
   * cannot be told or contacted through the site any more.
   */
  customerDeletedAccount?: boolean;
}): Promise<{ sent: boolean }> {
  if (isLocalContactVerificationBypassEnabled()) return { sent: false };
  const notify = await loadBusinessNotifyEmail(input.businessId);
  if (!notify.email) return { sent: false };
  const locale = notify.locale;
  const amount = formatMoney(input.amountMinor, input.currency.toUpperCase());
  const when = `${longDate(locale, input.dateStr)} ${clockTime(locale, input.time)}`.trim();
  const customer = [input.customerName, input.customerEmail].filter(Boolean).join(" · ") || "-";
  const tr = locale === "tr";
  const lines = tr
    ? [
        "Merhaba,",
        "",
        `Bir randevu iptal edildi ve müşteriye ${amount} iade edilmesi gerekiyor. Bu ödeme kendi Stripe anahtarlarınızla alınmıştı; anahtarlar artık bağlı olmadığı için iadeyi biz yapamadık.`,
        `Lütfen iadeyi Stripe Panelinizden (Payments) yapın. ${
          input.customerDeletedAccount
            ? "Müşteri Turkan Abla hesabını sildiği için (randevu bu yüzden iptal edildi) bu iadeyi kendisine bildiremedik. İadeyi Stripe Panelinizden yaptığınızda tutar müşterinin kartına geri döner."
            : input.customerTold
              ? "Müşteriye, iadeyi sizin yapacağınız söylendi."
              : "Müşteriye bu iadeyi bildiremedik; lütfen müşteriyle iletişime geçip iadeyi yapacağınızı söyleyin."
        }`,
        "İadeyi yaptıktan sonra Ödemeler sekmesinde \"İade edildi olarak işaretle\" düğmesini kullanın.",
        "",
        `Hizmet: ${input.serviceName || "-"}`,
        `Tarih: ${when || "-"}`,
        `Müşteri: ${customer}`,
        `İade tutarı: ${amount}`,
        `Randevu: ${input.bookingId}`,
        "",
        "Turkan Abla",
      ]
    : [
        "Hello,",
        "",
        `A booking was cancelled and ${amount} must be refunded to the customer. It was paid with your own Stripe keys, which are no longer connected, so we could not refund it for you.`,
        `Please refund it from your Stripe Dashboard (Payments). ${
          input.customerDeletedAccount
            ? "The customer deleted their Turkan Abla account (which cancelled the booking), so we could not tell them about this refund. When you refund it from your Stripe Dashboard, the money goes back to their card."
            : input.customerTold
              ? "The customer has been told you will refund them."
              : "We could not tell the customer about this refund, so please contact them and let them know you will refund them."
        }`,
        "Once you have refunded it, use \"Mark as refunded\" in your Payments tab.",
        "",
        `Service: ${input.serviceName || "-"}`,
        `Date: ${when || "-"}`,
        `Customer: ${customer}`,
        `Refund due: ${amount}`,
        `Booking: ${input.bookingId}`,
        "",
        "Turkan Abla",
      ];
  const sent = await deliver("refund needed", () => getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [notify.email],
    subject: tr ? `İade gerekiyor: ${amount}` : `Refund needed: ${amount}`,
    text: lines.join("\n"),
  }));
  return { sent };
}

/**
 * Round 6 (H2): tells a CUSTOMER that a shop order was cancelled because the
 * business closed its account, and that it was refunded in full. Plain text,
 * in the customer's language; only to the account that placed the order.
 * Best effort (the caller logs).
 */
export async function sendOrderCancelledRefundEmail(input: {
  businessId: string;
  orderId: string;
  customerId: string;
  businessName: string;
  amountMinor: number;
  currency: string;
}): Promise<{ sent: boolean }> {
  if (isLocalContactVerificationBypassEnabled()) return { sent: false };
  if (!input.customerId) return { sent: false };
  const { data: profile } = await getSupabaseAdmin().from("profiles").select("email, extra").eq("id", input.customerId).maybeSingle();
  const email = String(profile?.email || "").trim();
  if (!email.includes("@")) return { sent: false };
  const locale = localeFromBucket(profile?.extra);
  const tr = locale === "tr";
  const business = input.businessName || "Turkan Abla";
  const amount = input.amountMinor > 0 ? formatMoney(input.amountMinor, String(input.currency || "gbp").toUpperCase()) : "";
  const lines = tr
    ? [
        "Merhaba,",
        "",
        `${business} hesabını kapattığı için siparişiniz iptal edildi.`,
        amount ? `Ödediğiniz ${amount} kartınıza iade edildi. İadenin hesabınıza yansıması genellikle 5–10 iş günü sürer.` : "Ödediğiniz tutar kartınıza iade edildi. İadenin hesabınıza yansıması genellikle 5–10 iş günü sürer.",
        "",
        `Sipariş: ${input.orderId}`,
        "",
        "Turkan Abla",
      ]
    : [
        "Hello,",
        "",
        `Your order has been cancelled because ${business} has closed its account.`,
        amount ? `The ${amount} you paid has been refunded to your card. Refunds usually take 5–10 working days to show.` : "What you paid has been refunded to your card. Refunds usually take 5–10 working days to show.",
        "",
        `Order: ${input.orderId}`,
        "",
        "Turkan Abla",
      ];
  const sent = await deliver("order cancelled", () => getResend().emails.send({
    from: `Turkan Abla <${getEmailFrom()}>`,
    to: [email],
    subject: tr ? `Siparişiniz iptal edildi ve iade edildi: ${business}` : `Your order was cancelled and refunded: ${business}`,
    text: lines.join("\n"),
  }));
  return { sent };
}
