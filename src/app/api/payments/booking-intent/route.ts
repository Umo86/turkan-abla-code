import { NextResponse } from "next/server";
import { marketOf, stripeCurrency, takesOnlinePayments } from "@/lib/markets";
import { publicErrorMessage } from "@/lib/publicError";
import { randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { matchingOffPeakDiscount, storedOffPeakRules } from "@/lib/offPeakDiscounts";
import { createBookingPaymentIntent } from "@/lib/paymentsServer";
import { sanitizeDepositConfig } from "@/lib/deposits";
import { bookingLimit, canTakeCashBalance, isOverBookingLimit } from "@/lib/plans";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { timezoneForCountry } from "@/lib/markets";
import { venueSlotMillis } from "@/lib/londonTime";
import { isWithinWorkingHours, type DayHours } from "@/lib/availability";
import { fetchStaffHours, fetchStaffTimeOff } from "@/lib/staffScheduleServer";
import type { BookingChannel } from "@/lib/onlineCharge";
import { bookingPaymentOptions, effectivePaymentMethodsForRow, type BookingPaymentPath } from "@/lib/paymentMethods";
import { resolveBookingChannel } from "@/lib/bookingChannel";
import { MAX_FUTURE_BOOKINGS_PER_CUSTOMER, earliestBookableMillis, noShowSnapshotFor } from "@/lib/bookingRules";
import {
  BOOKABLE_BUSINESS_COLUMNS,
  bookingsThisMonth,
  createBookingWithinPlan,
  customerProfileExists,
  expireStalePendingBookings,
  isOverCustomerFutureCap,
  resolveBookableStaff,
} from "@/lib/bookingServer";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { withOwnCardStateFor } from "@/lib/businessStripeKeysServer";
import {
  evaluatePromotionForBooking,
  promotionRefusalKey,
  findPromotionByCode,
  redeemPromotion,
  releasePromotionHold,
  reservePromotionForCustomer,
} from "@/lib/promotionsServer";

/**
 * Creates a booking in `pending` payment state and returns a card
 * PaymentIntent client secret for it - for the service's DEPOSIT, or for the
 * FULL price when the business takes card payments and the service has no
 * deposit (body `pay`: "deposit" | "full"; omitted = whatever applies).
 *
 * Which of those is allowed is decided by bookingPaymentOptions
 * (src/lib/paymentMethods.ts) from the business's chosen payment methods: a
 * cash-only business never reaches a card step. The money goes to the
 * business's own Stripe account in full - no commission.
 *
 * The booking exists before the charge so the slot is held while the customer
 * pays; the webhook then either confirms it (paid) or releases the slot
 * (failed/canceled). The booking is NOT treated as paid until Stripe says so.
 *
 * Every monetary input is read server-side from the services row. The client
 * sends only which service, staff member and time it wants.
 */


export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    // Only customer accounts pay deposits online. A business or staff account
    // booking elsewhere as a client is sent back to the pay-at-salon path
    // (the flag), which /api/bookings allows for them.
    if (user.role !== "customer") {
      return NextResponse.json({ error: t("payment.noOnlinePayments"), onlinePaymentsUnavailable: true }, { status: 403 });
    }
    await enforceDurableRateLimit(`booking-intent:${user.uid}`, 30, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const businessId = String(body.businessId || "");
    const serviceId = String(body.serviceId || "");
    const staffId = String(body.staffId || "");
    const dateStr = String(body.dateStr || "");
    const time = String(body.time || "");

    // Acquisition channel (reporting only), derived server-side: the body's
    // value is honoured only when the request's Referer proves the matching
    // same-origin booking surface (/book -> direct, /embed/book -> widget).
    const channel: BookingChannel = resolveBookingChannel(request, body.channel, { businessCreated: false });

    if (!businessId || !serviceId || !staffId || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(time)) {
      return NextResponse.json({ error: t("bookings.invalidDetails") }, { status: 400 });
    }

    // Same gate as /api/bookings: only a CONFIRMED email address counts
    // (email-only app - phone numbers are never verified).
    if (!user.email_confirmed_at) {
      return NextResponse.json({ error: t("payment.verifyEmail") }, { status: 403 });
    }

    const admin = getSupabaseAdmin();
    // No profile yet: finish setting up first (round-3 T1).
    if (!(await customerProfileExists(admin, user.uid))) {
      return NextResponse.json({ error: t("bookings.finishSetupFirst"), finishSetup: true }, { status: 409 });
    }

    const { data: businessRow } = await admin
      .from("businesses")
      .select(`${BOOKABLE_BUSINESS_COLUMNS}, settings, extra, hours, matching_profile, stripe_connect_charges_enabled, payment_methods`)
      .eq("id", businessId)
      .maybeSingle();
    // Own keys' card state from the USABLE saved keys (G1/G3): a key this
    // server cannot use never offers card, so the customer never gets a 500.
    const business = businessRow ? await withOwnCardStateFor(businessId, businessRow) : null;
    if (!business || !isPublishedBusinessRow(business)) {
      return NextResponse.json({ error: t("bookings.providerUnavailable") }, { status: 400 });
    }
    // Card payments only where the business offers them and its own Stripe
    // account can take them (cash-only businesses never get a card step).
    const methods = effectivePaymentMethodsForRow(business);
    if (!methods.card) {
      return NextResponse.json(
        // The flag lets the booking screen fall back to "pay at the salon".
        { error: t("payment.noOnlinePayments"), onlinePaymentsUnavailable: true },
        { status: 409 }
      );
    }

    const { data: service } = await admin
      .from("services")
      .select("*")
      .eq("id", serviceId)
      .eq("business_id", businessId)
      .maybeSingle();
    if (!service || service.active === false) {
      return NextResponse.json({ error: t("bookings.serviceNotBookable") }, { status: 400 });
    }

    const assignedStaff = Array.isArray(service.staff_ids) ? (service.staff_ids as string[]) : [];
    if (assignedStaff.length > 0 && !assignedStaff.includes(staffId)) {
      return NextResponse.json({ error: t("bookings.staffNotAssigned") }, { status: 400 });
    }

    // The charge is taken in the BUSINESS's market currency - GBP for the UK,
    // EUR for the EU/EEA (src/lib/markets.ts) - and the service must be priced
    // in exactly that currency. Turkey takes no online payments at all. Refuse
    // a mismatch here rather than let Stripe reject it after the booking is
    // written (or, worse, charge a lira price as euros).
    const businessCountry = ((business.matching_profile ?? {}) as Record<string, unknown>).country;
    const market = marketOf(businessCountry);
    const currency = stripeCurrency(market.bookingCurrency);
    if (!takesOnlinePayments(businessCountry) || String(service.currency || "GBP").toLowerCase() !== currency) {
      return NextResponse.json({ error: t("payment.currencyUnsupported"), onlinePaymentsUnavailable: true }, { status: 400 });
    }

    // Same staff rule as /api/bookings: the owner or an active team member,
    // and the name on the booking is the one on file.
    const bookableStaff = await resolveBookableStaff(admin, businessId, staffId, String(business.business_name || ""), { customerBooking: true });
    if (!bookableStaff.ok) {
      return NextResponse.json({ error: t("bookings.staffNotBookable") }, { status: 400 });
    }

    const durationMins = Number(service.duration_minutes);
    const start = venueSlotMillis(dateStr, time, timezoneForCountry(businessCountry));
    const end = start + durationMins * 60_000;
    if (!Number.isFinite(start) || start <= Date.now()) {
      return NextResponse.json({ error: t("bookings.timeInPast") }, { status: 400 });
    }
    if (start < earliestBookableMillis(Date.now(), service.lead_time_hours)) {
      return NextResponse.json(
        { error: t("bookings.tooSoon", { count: Math.round(Number(service.lead_time_hours) || 0) }) },
        { status: 400 }
      );
    }

    await expireStalePendingBookings(admin, { businessId, limit: 20 }).catch((sweepError) =>
      console.error("pending booking sweep failed:", sweepError)
    );
    if (await isOverCustomerFutureCap(admin, businessId, user.uid)) {
      return NextResponse.json({ error: t("bookings.tooManyFutureBookings", { max: MAX_FUTURE_BOOKINGS_PER_CUSTOMER }) }, { status: 409 });
    }

    // Same leave and working-hours rules as the pay-in-salon path in
    // /api/bookings. Without them a hand-crafted POST could book a deposit
    // slot at 03:00 on a closed day, or on a day the stylist is on leave.
    const timeOff = await fetchStaffTimeOff(admin, businessId, staffId, dateStr);
    if (timeOff.length > 0) {
      return NextResponse.json({ error: t("bookings.staffAway") }, { status: 400 });
    }
    const businessHours = Array.isArray(business.hours) ? (business.hours as DayHours[]) : undefined;
    const staffHours = await fetchStaffHours(admin, staffId);
    if (!isWithinWorkingHours({ businessHours, staffHours, timeOff, dateStr, time, durationMins })) {
      return NextResponse.json({ error: t("bookings.outsideHours") }, { status: 400 });
    }

    const offPeak = matchingOffPeakDiscount(storedOffPeakRules(business.settings, business.extra), start, timezoneForCountry(businessCountry));
    const offPeakDiscountPercent = offPeak?.discountPercent ?? 0;
    let priceMinor = Math.round(Number(service.price_minor) * (1 - offPeakDiscountPercent / 100));

    const bookingId = randomUUID();

    // Discount code - same rules and same reserve->create->redeem dance as the
    // pay-in-salon path in /api/bookings.
    let promotionApplied: { promotionId: string; code: string; discountMinor: number } | null = null;
    const promotionCode = typeof body.promotionCode === "string" ? body.promotionCode.trim() : "";
    if (promotionCode) {
      const promotion = await findPromotionByCode(businessId, promotionCode);
      if (!promotion) return NextResponse.json({ error: t("bookings.promotionInvalid") }, { status: 400 });
      const verdict = evaluatePromotionForBooking(promotion, { serviceId: String(service.id), staffId, priceMinor });
      if (!verdict.ok) return NextResponse.json({ error: t(promotionRefusalKey(verdict.code)) }, { status: 400 });
      // Capacity AND this customer's own limit, under the promotion's lock (M1).
      const held = await reservePromotionForCustomer(promotion, user.uid, bookingId);
      if (held === "customer_limit") return NextResponse.json({ error: t("bookings.promotionCustomerLimit") }, { status: 409 });
      if (held !== "ok") return NextResponse.json({ error: t("bookings.promotionUnavailable") }, { status: 409 });
      promotionApplied = { promotionId: promotion.id, code: promotion.code, discountMinor: verdict.discountMinor };
      priceMinor = Math.max(0, priceMinor - verdict.discountMinor);
    }

    // Payment plan, computed from the TRUSTED service config on the final
    // (discounted) price and the business's payment methods: the deposit (the
    // balance is settled at the salon - cash on paid plans, otherwise "on the
    // day"), or the full price.
    const depositConfig = sanitizeDepositConfig((service.extra as Record<string, unknown> | null)?.deposit);
    const plan = await resolveBusinessPlan(businessId);

    // The Bronze plan's monthly allowance applies to card bookings too - this
    // path used to skip it, so a Bronze business could take unlimited bookings
    // as long as each one carried a deposit.
    const monthlyLimit = bookingLimit(plan);
    if (monthlyLimit !== null && isOverBookingLimit(plan, await bookingsThisMonth(admin, businessId))) {
      if (promotionApplied) await releasePromotionHold(promotionApplied.promotionId, bookingId);
      return NextResponse.json(
        { error: t("bookings.planLimitReached", { limit: monthlyLimit }), planLimitReached: true },
        { status: 409 }
      );
    }
    const options = bookingPaymentOptions({
      methods,
      deposit: depositConfig,
      priceMinor,
      currency, // the per-currency online floor
      cashBalanceAllowedByPlan: canTakeCashBalance(plan),
    });
    const requested: BookingPaymentPath | null =
      body.pay === "full" || body.pay === "deposit" ? body.pay : options.paths.includes("deposit") ? "deposit" : options.paths.includes("full") ? "full" : null;
    const payPath = requested && options.paths.includes(requested) ? requested : null;
    // What is charged now, and what is left for the salon.
    const money =
      payPath === "full"
        ? { depositMinor: priceMinor, balanceDueMinor: 0, balanceMethod: "none" as const }
        : { depositMinor: options.deposit.depositMinor, balanceDueMinor: options.deposit.balanceDueMinor, balanceMethod: options.deposit.balanceMethod };
    if (!payPath) {
      // Give the code's capacity back: the client now books pay-at-salon with
      // the same code, and a held-but-unused reservation would refuse it.
      if (promotionApplied) await releasePromotionHold(promotionApplied.promotionId, bookingId);
      return NextResponse.json({ error: t("payment.noDepositRequired"), depositRequired: false }, { status: 409 });
    }

    // The monthly allowance is counted again INSIDE this call (L1), counting
    // fresh unpaid holds too, so parallel deposit bookings cannot all pass.
    const { data: booking, error: bookingError, planLimitReached } = await createBookingWithinPlan(admin, {
        id: bookingId,
        business_id: businessId,
        business_name: String(business.business_name || "").slice(0, 120),
        customer_id: user.uid,
        customer_name: String(user.profile.display_name || "").slice(0, 120),
        customer_email: user.email,
        customer_phone: String(user.phone || user.profile.phone_number || ""),
        staff_id: staffId,
        staff_name: bookableStaff.name,
        service_id: service.id,
        service_name: String(service.name).slice(0, 160),
        price_minor: priceMinor,
        price: Math.round(priceMinor / 100),
        currency,
        duration_mins: durationMins,
        date_str: dateStr,
        time_str: time,
        start_ms: start,
        end_ms: end,
        channel,
        created_by: user.uid,
        // Deposit bookings always record the policy consent the checkout UI
        // collects; the deposit terms shown there are the charge mandate.
        ...(body.policyAgreed === true ? { policy_agreed_at: Date.now() } : {}),
        created_at: Date.now(),
        status: "booked",
        payment_status: "pending",
        extra: {
          ...(offPeakDiscountPercent > 0 ? { offPeakDiscountPercent } : {}),
          ...(promotionApplied ? { promotion: promotionApplied } : {}),
          // What was taken online vs owed at the salon, for the confirmation
          // email, the customer's booking list and the business calendar.
          // A full prepayment is recorded the same way, with nothing left due.
          ...(payPath === "full" ? { paidInFull: true } : {}),
          deposit: {
            depositMinor: money.depositMinor,
            balanceDueMinor: money.balanceDueMinor,
            balanceMethod: money.balanceMethod,
          },
          // Frozen no-show terms (see /api/bookings). The deposit already paid
          // satisfies them, so chargeNoShowFee will not bill this booking again.
          ...(body.policyAgreed === true
            ? { noShowSnapshot: noShowSnapshotFor((service.extra as Record<string, unknown> | null)?.deposit, priceMinor, currency) }
            : {}),
        },
    }, monthlyLimit);
    if (bookingError) {
      if (promotionApplied) await releasePromotionHold(promotionApplied.promotionId, bookingId);
      if (planLimitReached) {
        return NextResponse.json({ error: t("bookings.planLimitReached", { limit: monthlyLimit ?? 0 }), planLimitReached: true }, { status: 409 });
      }
      throw new Error(bookingError.message);
    }
    if (promotionApplied) {
      await redeemPromotion({
        promotionId: promotionApplied.promotionId,
        customerId: user.uid,
        bookingId,
        fromReservation: true,
      }).catch((error) => console.error("booking promotion redemption record failed:", error));
    }

    try {
      const payment = await createBookingPaymentIntent({
        bookingId,
        businessId,
        customerId: user.uid,
        grossMinor: money.depositMinor, // the deposit, or the full price when paying in full
        kind: payPath === "full" ? "full" : "deposit",
        channel,
        customerEmail: user.email,
        description: `${payPath === "full" ? "Payment" : "Deposit"} for ${service.name} at ${business.business_name || "Turkan Abla"}`,
      });

      return NextResponse.json({
        booking,
        clientSecret: payment.clientSecret,
        paymentId: payment.paymentId,
        // The customer is charged the DEPOSIT now; the rest is settled at the
        // salon. Surfaced so the checkout summary can show the split.
        depositMinor: money.depositMinor,
        balanceDueMinor: money.balanceDueMinor,
        balanceMethod: money.balanceMethod,
        priceMinor,
        customerTier: payment.tier,
        paidInFull: payPath === "full",
        // Read back from the intent Stripe created (src/lib/klarna.ts), so the
        // "Klarna available" note only shows when Klarna really is offered.
        klarnaAvailable: payment.klarnaAvailable,
        // The business's own Stripe account (direct charge) or null. The
        // browser must load Stripe.js with it to find this client secret.
        stripeAccount: payment.stripeAccount,
        // r58: the business's own publishable key (own Stripe keys), else null.
        publishableKey: payment.publishableKey,
      });
    } catch (paymentError) {
      // The booking is written but unpayable - release the slot immediately
      // rather than leave a phantom hold on the calendar.
      await admin.from("bookings").update({ status: "cancelled", payment_status: "failed" }).eq("id", bookingId);
      await admin.from("booking_slots").delete().eq("id", bookingId);
      throw paymentError;
    }
  } catch (error: unknown) {
    console.error("booking-intent error:", error);
    const message = publicErrorMessage(error, t("payment.startFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
