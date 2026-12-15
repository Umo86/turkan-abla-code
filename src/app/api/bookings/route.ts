import { NextResponse } from "next/server";
import { isLateCancellation } from "@/lib/customerCard";
import { marketOf, stripeCurrency } from "@/lib/markets";
import { sanitizeDepositConfig } from "@/lib/deposits";
import { bookingPaymentOptions, effectivePaymentMethodsForRow } from "@/lib/paymentMethods";
import { publicErrorMessage } from "@/lib/publicError";
import { randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { matchingOffPeakDiscount, storedOffPeakRules } from "@/lib/offPeakDiscounts";
import { chargeNoShowFee, refundCancelledBookingPayments } from "@/lib/paymentsServer";
import {
  evaluatePromotionForBooking,
  promotionRefusalKey,
  findPromotionByCode,
  redeemPromotion,
  releasePromotionHold,
  reservePromotionForCustomer,
} from "@/lib/promotionsServer";
import { recordClientOutcomeServer, syncClientContactFromBooking } from "@/lib/clientsServer";
import { canonicalPhone } from "@/lib/accountIdentity";

/** A business-typed contact number in canonical E.164, or as typed if it cannot be read. */
function contactPhone(raw: unknown, country: unknown): string {
  const typed = String(raw ?? "").trim().slice(0, 24);
  return canonicalPhone(typed, typeof country === "string" && country ? country : "GB") || typed;
}

import { resolveBookingChannel } from "@/lib/bookingChannel";
import { timezoneForCountry } from "@/lib/markets";
import { venueSlotMillis } from "@/lib/londonTime";
import { isWithinWorkingHours, type DayHours } from "@/lib/availability";
import { fetchStaffHours, fetchStaffTimeOff } from "@/lib/staffScheduleServer";
import { bookingLimit, canTakeCashBalance, isOverBookingLimit } from "@/lib/plans";
import { awardReferralBonusOnCompletion } from "@/lib/referralBonus";
import { MAX_FUTURE_BOOKINGS_PER_CUSTOMER, earliestBookableMillis, isCustomerCreated, noShowSnapshotFor, resolveBookingActor, staffMayTakeService, outcomeAllowedNow, cancellationNoticeDays, noticePeriodAmount } from "@/lib/bookingRules";
import {
  BOOKABLE_BUSINESS_COLUMNS,
  bookingsThisMonth,
  createBookingWithinPlan,
  customerProfileExists,
  expireStalePendingBookings,
  isOverCustomerFutureCap,
  mayMessageBookingContact,
  notifyNewBooking,
  notifyWaitlistOfOpening,
  resolveBookableStaff,
} from "@/lib/bookingServer";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { businessCountry } from "@/lib/entitlements";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { withOwnCardStateFor } from "@/lib/businessStripeKeysServer";
import {
  sendBookingConfirmationEmail,
  sendBookingRescheduleEmail,
  sendBookingCancellationEmail,
  sendBusinessBookingNotification,
  sendReviewRequestEmail,
  sendManualRefundNeededEmail,
  cancellationRefundNote,
  type CancellationRefundNote,
} from "@/lib/bookingEmails";

// Booking engine, on Supabase.
//
// Slot-conflict re-checks happen inside public.create_booking /
// public.reschedule_booking (see 0004_booking_functions.sql): supabase-js has no
// client transactions, so the check and the write must be one database call or
// two customers can take the same slot concurrently.

const BOOKING_STATUSES = ["booked", "confirmed", "completed", "cancelled", "no_show"] as const;

// Security S3: a reschedule/edit racing a cancellation used to bring the
// cancelled (and refunded) booking back. reschedule_booking (migration 0067)
// now moves only a booking that is still booked/confirmed and raises
// 'booking_changed' otherwise; the routes also re-check the status they read
// right before the move (the awaited checks in between are the wide window).
// Either way the caller gets a 409 with bookings.changed.
const LIVE_BOOKING_STATUSES = ["booked", "confirmed"];

function isBookingChangedError(error: { message?: string } | null | undefined): boolean {
  return /booking_changed/.test(String(error?.message || ""));
}

async function bookingStatusStillIs(
  admin: ReturnType<typeof getSupabaseAdmin>,
  bookingId: string,
  status: string
): Promise<boolean> {
  const { data, error } = await admin.from("bookings").select("status").eq("id", bookingId).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data) && String(data?.status) === status && LIVE_BOOKING_STATUSES.includes(status);
}



/**
 * How the business's own booking policy answers "may this still be changed?".
 * `rescheduleDaysAllowed` (0 = no limit), or the set-up preset, has been collected in the profile
 * editor since launch but was never read by any server path, so a customer
 * could reschedule or cancel with sixty seconds' notice regardless of what
 * the salon had published.
 */
function policyCutoffMillis(businessExtra: Record<string, unknown> | null | undefined): number {
  // N1: the set-up checklist's preset counts too (cancellationNoticeDays).
  return cancellationNoticeDays(businessExtra) * 24 * 60 * 60 * 1000;
}

/** Every field the lifecycle emails need, read off a bookings row. */
function emailPayload(booking: Record<string, unknown>) {
  return {
    businessId: String(booking.business_id || ""),
    bookingId: String(booking.id || ""),
    // Lets the email composer resolve the CUSTOMER's stored language rather
    // than borrowing the language of whoever made the request.
    customerId: String(booking.customer_id || ""),
    customerEmail: String(booking.customer_email || ""),
    customerName: String(booking.customer_name || ""),
    customerPhone: String(booking.customer_phone || ""),
    businessName: String(booking.business_name || ""),
    serviceName: String(booking.service_name || ""),
    staffName: String(booking.staff_name || ""),
    dateStr: String(booking.date_str || ""),
    time: String(booking.time_str || ""),
  };
}

/**
 * Calendar reads for signed-in professionals. Business owners can read their
 * own rows client-side under RLS, but staff have no direct read policy on
 * bookings - their dashboard loads through this service-role path instead,
 * scoped to staff_id = caller uid (business callers get business_id = uid).
 */
export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["staff", "business"]);
    await enforceDurableRateLimit(`bookings-read:${user.uid}`, 240, 60 * 60 * 1000);
    // Staff see only their own bookings AT THE BUSINESS THEY STILL BELONG TO:
    // a removed staff member keeps their login but loses the old diary.
    let query = getSupabaseAdmin().from("bookings").select("*");
    if (user.role === "staff") {
      const staffBusinessId = String(user.profile.businessId || "");
      if (!staffBusinessId) return NextResponse.json({ bookings: [] });
      query = query.eq("staff_id", user.uid).eq("business_id", staffBusinessId);
    } else {
      query = query.eq("business_id", user.uid);
    }
    const { data, error } = await query.order("start_ms", { ascending: true }).limit(1000);
    if (error) throw new Error(error.message);
    return NextResponse.json({ bookings: data ?? [] });
  } catch (error: unknown) {
    console.error("Bookings read error:", error);
    const message = publicErrorMessage(error, t("bookings.loadFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    await enforceDurableRateLimit(`bookings:${user.uid}`, 120, 60 * 60 * 1000);
    const body = (await request.json()) as Record<string, unknown>;
    const action = body.action;
    const admin = getSupabaseAdmin();

    if (action === "create") {
      const data = body.booking as Record<string, unknown> | undefined;
      if (!data) return NextResponse.json({ error: t("bookings.missing") }, { status: 400 });
      const businessId = String(data.businessId || "");
      const requestedCustomerId = String(data.customerId || "");
      const staffId = String(data.staffId || "");
      const dateStr = String(data.dateStr || "");
      const time = String(data.time || "");
      if (!businessId || !staffId || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(time)) {
        return NextResponse.json({ error: t("bookings.invalidDetails") }, { status: 400 });
      }
      // Admin diary entries are walk-ins. Never attach the admin's own profile or contact details.
      const adminEntry = body.adminEntry === true;
      if (adminEntry) {
        const { requireAdmin } = await import("@/lib/adminApi");
        await requireAdmin(request);
        if (requestedCustomerId || typeof data.customerName !== "string" || !data.customerName.trim() ||
            !data.serviceId || data.promotionCode || data.customerEmail || data.customerPhone) {
          return NextResponse.json({error:t("bookings.invalidDetails")}, {status:400});
        }
      }
      const ownerPath = adminEntry || (user.role === "business" && businessId === user.uid && requestedCustomerId !== user.uid);
      if (!ownerPath && requestedCustomerId !== user.uid) {
        return NextResponse.json({ error: t("bookings.cannotCreate") }, { status: 403 });
      }
      // A business (or its staff) booking ITSELF as a customer at its own
      // business (L3): that would earn loyalty and referral points, unlock
      // a review and count as a visit for nothing. Its own diary entries go
      // through the owner path above.
      if (requestedCustomerId === user.uid && (businessId === user.uid || (user.role === "staff" && String(user.profile.businessId || "") === businessId))) {
        return NextResponse.json({ error: t("bookings.ownBusiness") }, { status: 403 });
      }
      // No profile yet (email confirmed on another device, set-up not
      // finished): ask them to finish setting up instead of failing (T1).
      if (!ownerPath && !(await customerProfileExists(admin, user.uid))) {
        return NextResponse.json({ error: t("bookings.finishSetupFirst"), finishSetup: true }, { status: 409 });
      }

      // Dashboard bookings may only ATTACH a registered customer account when
      // that customer has previously booked this business THEMSELVES. Without
      // this gate a business could invent a booking against any account id,
      // mark it a no-show and bill the victim's saved card (or farm loyalty
      // points / unlock reviews from sock-puppet "completed" visits). A
      // customer the business types in by hand is stored as a name/email
      // snapshot with no account attached.
      const businessCreated = ownerPath;
      let attachedCustomerId: string | null = businessCreated ? null : user.uid;
      if (businessCreated && requestedCustomerId) {
        const { data: priorSelfBooking } = await admin
          .from("bookings")
          .select("id")
          .eq("business_id", businessId)
          .eq("customer_id", requestedCustomerId)
          .eq("created_by", requestedCustomerId)
          .limit(1);
        attachedCustomerId = priorSelfBooking && priorSelfBooking.length > 0 ? requestedCustomerId : null;
      }

      let offPeakDiscountPercent = 0;
      // Kept in scope for the working-hours check further down (it needs the
      // service duration, which is only known after the services lookup).
      let businessHours: DayHours[] | undefined;
      // How this business's customers can pay, read once for the gate below.
      let paymentMethods = effectivePaymentMethodsForRow(null);
      let businessMatchingProfile: Record<string, unknown> = {};
      if (requestedCustomerId === user.uid) {
        // A confirmed email address is required before a customer's first
        // booking. Email-only app: phone numbers are stored as contact info but
        // never verified (no SMS is ever sent), so only
        // auth.users.email_confirmed_at gates here.
        if (!user.email_confirmed_at && !isLocalContactVerificationBypassEnabled()) {
          return NextResponse.json({ error: t("bookings.verifyEmail") }, { status: 403 });
        }
        const { data: businessRow } = await admin
          .from("businesses")
          .select(`${BOOKABLE_BUSINESS_COLUMNS}, settings, extra, hours, matching_profile, stripe_connect_charges_enabled, payment_methods`)
          .eq("id", businessId)
          .maybeSingle();
        // Own keys' card state from the USABLE saved keys (G1/G3).
        const business = businessRow ? await withOwnCardStateFor(businessId, businessRow) : null;
        paymentMethods = effectivePaymentMethodsForRow(business);
        businessMatchingProfile = ((business?.matching_profile ?? {}) as Record<string, unknown>);
        // Same test the public listing uses: published AND not rejected or
        // suspended by trust review - a suspended salon keeps its
        // listing_status but must not take new bookings.
        if (!business || !isPublishedBusinessRow(business)) {
          return NextResponse.json({ error: t("bookings.providerUnavailable") }, { status: 400 });
        }
        businessHours = Array.isArray(business.hours) ? (business.hours as DayHours[]) : undefined;
        if (String(data.customerEmail || "").toLowerCase() !== user.email.toLowerCase()) {
          return NextResponse.json({ error: t("bookings.contactMismatch") }, { status: 403 });
        }
        // Where the profile editor writes them (extra), then the legacy copy.
        const zone = timezoneForCountry(businessMatchingProfile.country);
        const rule = matchingOffPeakDiscount(storedOffPeakRules(business.settings, business.extra), venueSlotMillis(dateStr, time, zone), zone);
        if (rule) offPeakDiscountPercent = rule.discountPercent;
      }

      // Price, duration and staff assignment always come from the trusted
      // services row, never from the request body.
      const serviceId = String(data.serviceId || "");
      const serviceName = String(data.serviceName || "").trim();
      let service: Record<string, unknown> | null = null;
      if (serviceId) {
        const { data: byId } = await admin.from("services").select("*").eq("id", serviceId).eq("business_id", businessId).maybeSingle();
        service = byId ?? null;
      }
      if (!service && serviceName) {
        const { data: byName } = await admin.from("services").select("*").eq("business_id", businessId).eq("name", serviceName).limit(2);
        if (byName && byName.length === 1) service = byName[0];
      }
      if (!service) return NextResponse.json({ error: t("bookings.chooseValidService") }, { status: 400 });
      if (service.active === false) return NextResponse.json({ error: t("bookings.serviceNotBookable") }, { status: 400 });

      if (!staffMayTakeService({ staffId, businessId, assignedStaff: service.staff_ids, dashboardBooking: businessCreated })) {
        return NextResponse.json({ error: t("bookings.staffNotAssigned") }, { status: 400 });
      }
      // The staff id is client input: it must be the owner or an active team
      // member of THIS business. Otherwise a booking could be pinned to any
      // account id, which then gains staff rights over it.
      const { data: businessForStaff } = await admin.from("businesses").select("business_name, matching_profile").eq("id", businessId).maybeSingle();
      const bookableStaff = await resolveBookableStaff(admin, businessId, staffId, String(businessForStaff?.business_name || ""), { customerBooking: !businessCreated });
      if (!bookableStaff.ok) {
        // Usually a team member who has not accepted their invitation yet:
        // say so, rather than the misleading "not assigned to this service".
        return NextResponse.json({ error: t("bookings.staffNotBookable") }, { status: 400 });
      }

      const durationMins = Number(service.duration_minutes);
      if (!businessForStaff) throw new Error("Missing venue");
      const start = venueSlotMillis(dateStr, time, timezoneForCountry((businessForStaff.matching_profile as Record<string, unknown> | null)?.country));
      const end = start + durationMins * 60_000;
      if (!Number.isFinite(start) || start <= Date.now()) {
        return NextResponse.json({ error: t("bookings.timeInPast") }, { status: 400 });
      }
      // Minimum notice binds CUSTOMERS only; the owner may squeeze in a walk-in.
      if (!businessCreated && start < earliestBookableMillis(Date.now(), service.lead_time_hours)) {
        return NextResponse.json(
          { error: t("bookings.tooSoon", { count: Math.round(Number(service.lead_time_hours) || 0) }) },
          { status: 400 }
        );
      }

      // Free any abandoned deposit holds at this business first, so a stale
      // unpaid booking neither blocks the slot nor eats the allowance.
      await expireStalePendingBookings(admin, { businessId, limit: 20 }).catch((sweepError) =>
        console.error("pending booking sweep failed:", sweepError)
      );

      // One customer cannot hoard a business's diary: a cap on live future
      // bookings per customer per business (owner bookings are not capped).
      if (!businessCreated && (await isOverCustomerFutureCap(admin, businessId, user.uid))) {
        return NextResponse.json({ error: t("bookings.tooManyFutureBookings", { max: MAX_FUTURE_BOOKINGS_PER_CUSTOMER }) }, { status: 409 });
      }

      // Monthly booking allowance. Only the Free plan has one, so a paid
      // business never pays for this query. Checked before anything is
      // written, and the message names the number so the salon knows exactly
      // where they stand rather than just being refused.
      //
      // The same plans, and so the same allowance, in every country.
      const plan = await resolveBusinessPlan(businessId);
      const limit = bookingLimit(plan);
      if (limit !== null) {
        const used = await bookingsThisMonth(admin, businessId);
        if (isOverBookingLimit(plan, used)) {
          return NextResponse.json(
            {
              error: t("bookings.planLimitReached", { limit }),
              planLimitReached: true,
            },
            { status: 409 }
          );
        }
      }

      // Annual leave blocks EVERYONE, including the business owner booking
      // from their own dashboard. Working hours are a pattern an owner may
      // reasonably override to squeeze someone in; being away on holiday is a
      // fact about the world, and a booking made over it cannot be honoured.
      const timeOff = await fetchStaffTimeOff(admin, businessId, staffId, dateStr);
      if (timeOff.length > 0) {
        return NextResponse.json(
          { error: t("bookings.staffAway") },
          { status: 400 }
        );
      }

      // Working-hours check. Until now the only server-side rules were "in the
      // future" and "no slot conflict", so a hand-crafted POST could book
      // 03:00 on a day the salon is shut - the opening hours existed purely as
      // browser-side slot maths. Enforced for CUSTOMER bookings only: the
      // owner and their staff are deliberately allowed to squeeze someone in
      // outside normal hours from the dashboard.
      if (requestedCustomerId === user.uid) {
        const staffHours = await fetchStaffHours(admin, staffId);
        if (!isWithinWorkingHours({ businessHours, staffHours, timeOff, dateStr, time, durationMins })) {
          return NextResponse.json(
            { error: t("bookings.outsideHours") },
            { status: 400 }
          );
        }
      }

      const customerId = !adminEntry && user.role === "customer" ? user.uid : attachedCustomerId;
      let priceMinor = Math.round(Number(service.price_minor) * (1 - offPeakDiscountPercent / 100));
      const bookingId = randomUUID();

      // Discount code (customer bookings only). Validated server-side against
      // public.promotions with the 0012 scoping: eligible services, and the
      // staff exclude-list. Applied AFTER off-peak. Capacity is held with
      // reserve_promotion BEFORE the booking is created (so a raced-out code
      // 409s instead of overselling) and converted into a recorded redemption
      // right after - the redemption row's booking_id FK needs the booking row
      // to exist first.
      let promotionApplied: { promotionId: string; code: string; discountMinor: number } | null = null;
      const promotionCode = typeof data.promotionCode === "string" ? data.promotionCode.trim() : "";
      if (promotionCode && requestedCustomerId === user.uid) {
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

      // "Pay at the salon" is only allowed when the business offers it for
      // this service (bookingPaymentOptions, src/lib/paymentMethods.ts): a
      // service with a card deposit, or a card-only business, must go through
      // /api/payments/booking-intent - the booking screen does that; a direct
      // call here is refused. A cash-only business (or one whose Stripe is not
      // ready yet) always falls through to pay-at-salon.
      // Customer accounts only: the payment step (/api/payments/booking-intent)
      // is customer-only, so a business or staff account booking elsewhere as
      // a client keeps the pay-at-salon path rather than being refused outright.
      if (requestedCustomerId === user.uid && user.role === "customer") {
        const bookingMarket = marketOf(businessMatchingProfile.country);
        const bookingCurrency = stripeCurrency(bookingMarket.bookingCurrency);
        if (paymentMethods.card && String(service.currency || "GBP").toLowerCase() === bookingCurrency) {
          const options = bookingPaymentOptions({
            methods: paymentMethods,
            deposit: sanitizeDepositConfig((service.extra as Record<string, unknown> | null)?.deposit),
            priceMinor,
            currency: bookingCurrency,
            cashBalanceAllowedByPlan: canTakeCashBalance(plan),
          });
          if (!options.paths.includes("salon")) {
            if (promotionApplied) await releasePromotionHold(promotionApplied.promotionId, bookingId);
            const depositDue = options.paths.includes("deposit");
            return NextResponse.json(
              { error: t(depositDue ? "payment.depositRequired" : "payment.cardRequired"), depositRequired: depositDue, cardRequired: !depositDue },
              { status: 409 }
            );
          }
        }
      }

      const row = {
        id: bookingId,
        business_id: businessId,
        // Display names come from the database, never the request body: they
        // are printed into emails and texts sent from our domain.
        business_name: String(businessForStaff?.business_name || "").slice(0, 120),
        customer_id: customerId,
        customer_name: String(data.customerName || user.profile.display_name || "").slice(0, 120),
        customer_email: !adminEntry && user.role === "customer" ? user.email : String(data.customerEmail || "").slice(0, 160),
        // A typed-in number is stored in the same canonical form as sign-up
        // (QA M1), read in the business's own country; unparseable stays as typed.
        customer_phone: !adminEntry && user.role === "customer"
          ? String(user.phone || user.profile.phone_number || "")
          : contactPhone(data.customerPhone, (businessForStaff?.matching_profile as Record<string, unknown> | null)?.country),
        staff_id: staffId,
        staff_name: bookableStaff.name,
        service_id: service.id,
        service_name: String(service.name).slice(0, 160),
        price_minor: priceMinor,
        // Legacy INTEGER column of whole units, kept for old readers. Every
        // figure is computed from price_minor (src/lib/money.ts, QA C4).
        price: Math.round(priceMinor / 100),
        currency: String(service.currency || "GBP").toLowerCase(),
        duration_mins: durationMins,
        date_str: dateStr,
        time_str: time,
        start_ms: start,
        end_ms: end,
        // Channel is derived server-side (reporting only - no commission on any
        // channel); the body's value is only honoured when the Referer proves
        // the matching surface.
        channel: resolveBookingChannel(request, data.channel, { businessCreated }),
        created_by: user.uid,
        // Explicit cancellation/no-show policy consent from the booking form.
        // Off-session no-show fees are only ever charged when this is set.
        ...(data.policyAgreed === true && !businessCreated ? { policy_agreed_at: Date.now() } : {}),
        created_at: Date.now(),
        status: "booked",
        payment_status: "not_required",
        extra: {
          ...(offPeakDiscountPercent > 0 ? { offPeakDiscountPercent } : {}),
          ...(promotionApplied ? { promotion: promotionApplied } : {}),
          // The no-show terms the customer is agreeing to, frozen now: the fee
          // is charged from this snapshot only, so a later deposit or price
          // change on the service can never raise it.
          ...(data.policyAgreed === true && !businessCreated
            ? {
                noShowSnapshot: noShowSnapshotFor(
                  (service.extra as Record<string, unknown> | null)?.deposit,
                  priceMinor,
                  String(service.currency || "GBP")
                ),
              }
            : {}),
        },
      };

      // Conflict check + booking + slot mirror, atomically.
      // The monthly allowance is counted again INSIDE this call (L1).
      const { data: created, error: createError, planLimitReached } = await createBookingWithinPlan(admin, row, limit);
      if (createError) {
        // Give the capacity hold back - the booking never happened.
        if (promotionApplied) await releasePromotionHold(promotionApplied.promotionId, bookingId);
        if (planLimitReached) {
          return NextResponse.json({ error: t("bookings.planLimitReached", { limit: limit ?? 0 }), planLimitReached: true }, { status: 409 });
        }
        // Losing a race for a slot is a CONFLICT, not a server fault. It was
        // surfacing as a 500: the message reached the customer correctly, but
        // callers could not tell "someone beat you to it" from "we broke", and
        // every ordinary race showed up as an error-rate spike.
        if (/just been taken/i.test(createError.message)) {
          return NextResponse.json({ error: createError.message }, { status: 409 });
        }
        throw new Error(createError.message);
      }
      if (promotionApplied) {
        await redeemPromotion({
          promotionId: promotionApplied.promotionId,
          customerId: user.uid,
          bookingId,
          fromReservation: true,
        }).catch((error) => console.error("booking promotion redemption record failed:", error));
      }

      // CRM record, confirmation email + SMS and the salon's notification.
      // Shared with accepted job bids (src/app/api/jobs/route.ts), so both
      // paths gate and meter the confirmation text identically.
      if (adminEntry) {
        const { writeAdminAudit } = await import("@/lib/adminApi");
        await writeAdminAudit({adminUid:user.uid,adminEmail:user.email,action:"bookings.create",
          targetPath:"bookings/"+bookingId,diff:{businessId,staffId,serviceId,dateStr,time}});
      }
      await notifyNewBooking(admin, created as Record<string, unknown>);

      return NextResponse.json({ booking: created });
    }

    if (action === "reschedule") {
      const bookingId = String(body.bookingId || "");
      const dateStr = String(body.dateStr || "");
      const time = String(body.time || "");
      if (!bookingId || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(time)) {
        return NextResponse.json({ error: t("bookings.invalidReschedule") }, { status: 400 });
      }

      const { data: booking } = await admin.from("bookings").select("*").eq("id", bookingId).maybeSingle();
      if (!booking) return NextResponse.json({ error: t("bookings.notFound") }, { status: 404 });
      const actor = resolveBookingActor(
        { uid: user.uid, role: user.role, businessId: user.profile.businessId },
        booking
      );
      if (!actor) {
        return NextResponse.json({ error: t("bookings.notAuthorisedReschedule") }, { status: 403 });
      }

      // Only a live booking can move. reschedule_booking re-inserts the slot,
      // so without this a cancelled booking - including a deposit booking whose
      // payment FAILED (booking-intent cancels it and frees the slot) - came
      // back to life as an active booking with nothing paid.
      if (!["booked", "confirmed"].includes(String(booking.status)) || ["pending", "failed"].includes(String(booking.payment_status))) {
        // Cancelled meanwhile: said plainly, not "not valid" (r56 R7).
        const message = String(booking.status) === "cancelled" ? t("bookings.cancelledNoMove") : t("bookings.invalidReschedule");
        return NextResponse.json({ error: message }, { status: 400 });
      }

      const { data: moveVenue } = await admin.from("businesses").select("matching_profile, extra, hours").eq("id", booking.business_id).maybeSingle();
      if (!moveVenue) throw new Error("Missing venue");
      const start = venueSlotMillis(dateStr, time, timezoneForCountry((moveVenue.matching_profile as Record<string, unknown> | null)?.country));
      const end = start + Number(booking.duration_mins) * 60_000;
      if (!Number.isFinite(start) || start <= Date.now()) {
        return NextResponse.json({ error: t("bookings.timeInPast") }, { status: 400 });
      }

      // Leave blocks the move for everyone, same reasoning as on create.
      const rescheduleTimeOff = await fetchStaffTimeOff(admin, String(booking.business_id || ""), String(booking.staff_id || ""), dateStr);
      if (rescheduleTimeOff.length > 0) {
        return NextResponse.json(
          { error: t("bookings.staffAway") },
          { status: 400 }
        );
      }

      // The customer must respect the salon's published notice period and its
      // working hours; the business and its staff may move their own diary
      // freely (they are the ones absorbing the consequence).
      if (actor === "customer") {
        const business = moveVenue;
        const cutoff = policyCutoffMillis(business?.extra as Record<string, unknown> | null);
        if (cutoff > 0 && Number(booking.start_ms) - Date.now() < cutoff) {
          // Same unit as the policy line: "24 hours", not "1 day" (r56 R4).
          const notice = noticePeriodAmount(Math.round(cutoff / (24 * 60 * 60 * 1000)));
          return NextResponse.json(
            { error: notice.unit === "hours" ? t("bookings.noticeRescheduleHours", { count: notice.count }) : t("bookings.noticeReschedule", { count: notice.count }) },
            { status: 400 }
          );
        }
        // Minimum notice binds the NEW slot too, or a customer could book far
        // out and then move into the next half hour.
        if (booking.service_id) {
          const { data: bookedService } = await admin
            .from("services")
            .select("lead_time_hours")
            .eq("id", booking.service_id)
            .eq("business_id", booking.business_id)
            .maybeSingle();
          if (bookedService && start < earliestBookableMillis(Date.now(), bookedService.lead_time_hours)) {
            return NextResponse.json(
              { error: t("bookings.tooSoon", { count: Math.round(Number(bookedService.lead_time_hours) || 0) }) },
              { status: 400 }
            );
          }
        }
        const businessHours = Array.isArray(business?.hours) ? (business.hours as DayHours[]) : undefined;
        const staffHours = await fetchStaffHours(admin, String(booking.staff_id || ""));
        if (!isWithinWorkingHours({ businessHours, staffHours, dateStr, time, durationMins: Number(booking.duration_mins) })) {
          return NextResponse.json(
            { error: t("bookings.outsideHours") },
            { status: 400 }
          );
        }
      }

      // S3: still the status read above? (A cancel may have landed meanwhile.)
      if (!(await bookingStatusStillIs(admin, bookingId, String(booking.status)))) {
        return NextResponse.json({ error: t("bookings.changed"), code: "booking_changed" }, { status: 409 });
      }
      const { data: updated, error: rescheduleError } = await admin.rpc("reschedule_booking", {
        p_booking_id: bookingId,
        p_staff: booking.staff_id,
        p_date: dateStr,
        p_start: start,
        p_end: end,
        // Keep the booking's own status: hard-coding "booked" silently
        // downgraded a confirmed booking every time it was moved.
        p_status: String(booking.status),
      });
      if (isBookingChangedError(rescheduleError)) {
        return NextResponse.json({ error: t("bookings.changed"), code: "booking_changed" }, { status: 409 });
      }
      if (rescheduleError) throw new Error(rescheduleError.message);

      // reschedule_booking owns the slot move (date_str/start_ms/end_ms) but not
      // the display fields, so the human-readable time must be kept in step here
      // or every rescheduled booking shows its OLD clock time on the new date.
      // The business-side "update" action below does the same in its detail write.
      // The reminder claims are cleared too: they were stamped for the OLD time,
      // and the cron only picks up rows where they are null, so a moved booking
      // otherwise never got a reminder for its new date.
      // A move made by the business is stamped: a customer moved at short
      // notice cannot then be billed a no-show fee for the new time.
      const movedExtra =
        actor === "customer"
          ? {}
          : { extra: { ...((updated?.extra ?? booking.extra ?? {}) as Record<string, unknown>), businessMovedAt: Date.now() } };
      const { error: timeError } = await admin
        .from("bookings")
        .update({ time_str: time, reminder_sent_at: null, sms_reminder_sent_at: null, ...movedExtra })
        .eq("id", bookingId);
      if (timeError) throw new Error(timeError.message);

      try {
        if (updated && (await mayMessageBookingContact(admin, booking))) {
          await sendBookingRescheduleEmail(emailPayload({ ...updated, time_str: time }));
        }
      } catch (mailError) {
        console.error("Reschedule email failed:", mailError);
      }
      return NextResponse.json({ success: true });
    }

    if (action === "status") {
      const bookingId = String(body.bookingId || "");
      const status = String(body.status || "");
      if (!bookingId || !BOOKING_STATUSES.includes(status as (typeof BOOKING_STATUSES)[number])) {
        return NextResponse.json({ error: t("bookings.invalidStatus") }, { status: 400 });
      }

      const { data: booking } = await admin.from("bookings").select("*").eq("id", bookingId).maybeSingle();
      const actor = booking
        ? resolveBookingActor({ uid: user.uid, role: user.role, businessId: user.profile.businessId }, booking)
        : null;
      if (!booking || !actor) {
        return NextResponse.json({ error: t("bookings.notFound") }, { status: 404 });
      }
      const byCustomer = actor === "customer";
      if (byCustomer && status !== "cancelled") {
        return NextResponse.json({ error: t("bookings.customerCancelOnly") }, { status: 403 });
      }

      // Status changes that make no sense in the real world are refused:
      // - a no-op re-send (it re-fired emails and, for completed, loyalty points)
      // - anything out of "cancelled": the slot has been released, so reviving
      //   it here would skip the conflict check that create/reschedule run
      // - a customer cancelling a booking that already happened or ended, which
      //   sent a cancellation email and a waitlist alert for a past date
      const currentStatus = String(booking.status);
      const customerCancellingDeadBooking =
        byCustomer &&
        (!["booked", "confirmed"].includes(currentStatus) || Number(booking.start_ms) <= Date.now());
      if (currentStatus === status || currentStatus === "cancelled" || customerCancellingDeadBooking) {
        // A cancelled booking gets a plain reason (r56 R7).
        const message =
          currentStatus !== "cancelled"
            ? t("bookings.invalidStatus")
            : status === "cancelled"
              ? t("bookings.alreadyCancelled")
              : status === "confirmed"
                ? t("bookings.cancelledNoConfirm")
                : t("bookings.cancelledNoChange");
        return NextResponse.json({ error: message }, { status: 400 });
      }

      // A no-show can only be recorded once the appointment time has actually
      // passed. Marking a future booking no_show made the forged-booking card
      // charge instant; now the attacker's window never opens, and honest
      // misclicks on upcoming bookings are refused too.
      // Completed follows the same rule (QA H3): a future appointment cannot
      // be completed, so loyalty points and the review unlock only ever
      // follow one that has started. See outcomeAllowedNow.
      if (!outcomeAllowedNow(status, booking.start_ms)) {
        return NextResponse.json({ error: t("bookings.outcomeTooEarly"), code: "outcome_too_early" }, { status: 400 });
      }

      // A customer backing out of the deposit payment step: the booking is an
      // unpaid hold, never confirmed to anyone, so it is released quietly (no
      // notice period, no cancellation emails, no CRM cancel) with its
      // PaymentIntent cancelled - exactly what the 30-minute expiry would do.
      if (byCustomer && status === "cancelled" && String(booking.payment_status) === "pending") {
        const released = await expireStalePendingBookings(admin, { bookingId, limit: 1 });
        if (released.expired > 0) return NextResponse.json({ success: true });
        return NextResponse.json({ error: t("payment.holdInProgress") }, { status: 409 });
      }

      // Honour the salon's published notice period. The business itself can
      // always cancel (illness, closures) - this only binds the customer, and
      // only for a booking that has not already started.
      if (byCustomer && status === "cancelled" && Number(booking.start_ms) > Date.now()) {
        const { data: business } = await admin
          .from("businesses")
          .select("extra")
          .eq("id", booking.business_id)
          .maybeSingle();
        const cutoff = policyCutoffMillis(business?.extra as Record<string, unknown> | null);
        if (cutoff > 0 && Number(booking.start_ms) - Date.now() < cutoff) {
          // Same unit as the policy line: "24 hours", not "1 day" (r56 R4).
          const notice = noticePeriodAmount(Math.round(cutoff / (24 * 60 * 60 * 1000)));
          return NextResponse.json(
            { error: notice.unit === "hours" ? t("bookings.noticeCancelHours", { count: notice.count }) : t("bookings.noticeCancel", { count: notice.count }) },
            { status: 400 }
          );
        }
      }

      const cancellationReason = status === "cancelled" ? String(body.cancellationReason || "").slice(0, 500) : "";

      // r39: who cancelled, when, and whether it was a LATE cancellation by
      // the customer (under 24 h before the start). The salon card counts
      // these (src/lib/customerCard.ts); a business cancelling never counts
      // against the customer. Stamped from now on - older rows carry none.
      const cancelledAt = Date.now();
      const cancelStamp =
        status === "cancelled"
          ? {
              extra: {
                ...((booking.extra && typeof booking.extra === "object" ? booking.extra : {}) as Record<string, unknown>),
                cancelledBy: byCustomer ? "customer" : "business",
                cancelledAt,
                lateCancel: isLateCancellation({ cancelledBy: byCustomer ? "customer" : "business", startMs: Number(booking.start_ms), cancelledAtMs: cancelledAt }),
              },
            }
          : {};
      // S3 (sibling path): compare-and-set on the status read above. Without
      // it a business "confirm" (or complete) racing a customer's cancel
      // overwrote the cancellation after its refund, reviving the booking and
      // re-taking its slot. Zero rows = the booking changed meanwhile.
      const { data: statusRows, error: statusError } = await admin
        .from("bookings")
        .update({ status, ...(status === "cancelled" ? { cancellation_reason: cancellationReason } : {}), ...cancelStamp })
        .eq("id", bookingId)
        .eq("status", currentStatus)
        .select("id");
      if (statusError) throw new Error(statusError.message);
      if (!Array.isArray(statusRows) || statusRows.length === 0) {
        return NextResponse.json({ error: t("bookings.changed"), code: "booking_changed" }, { status: 409 });
      }

      const { error: slotError } = await admin.rpc("set_booking_slot_status", { p_booking_id: bookingId, p_status: status });
      if (slotError) throw new Error(slotError.message);

      // CRM counters (visits, spend, cancels, no-shows) now update HERE for
      // every path - previously only the owner's calendar clicks counted, so
      // customer-side cancellations never reached the client record. The
      // per-booking ledger in clients.data.crmOutcomes keeps this idempotent.
      if (status === "completed" || status === "cancelled" || status === "no_show") {
        try {
          await recordClientOutcomeServer(admin, booking as Record<string, unknown>, status);
        } catch (crmError) {
          console.error("Client outcome record failed:", crmError);
        }
      }

      // Money paid online for a cancelled booking goes back per the policy:
      // in full when the business cancels, in full when the customer cancels
      // within the notice period (a late customer cancel was refused above
      // unless no cutoff is set). Best-effort - logged, never blocks the cancel.
      // Round 5 (G4): a payment taken with the business's own Stripe keys that
      // are now removed or replaced cannot be refunded by the site. The
      // cancellation stands; the amount is recorded for the owner's Payments
      // tab, the owner is emailed the details, and the answer says the
      // business will refund - never a silent "success".
      let refundsOwedByBusiness: Array<{ amountMinor: number; currency: string }> = [];
      // Round 6 (H3): what the customer's cancellation email says about the money.
      let refundNote: CancellationRefundNote | null = null;
      if (status === "cancelled" && ["paid", "partially_refunded"].includes(String(booking.payment_status))) {
        try {
          const { data: policyBusiness } = await admin.from("businesses").select("extra").eq("id", booking.business_id).maybeSingle();
          const refunds = await refundCancelledBookingPayments({
            bookingId,
            cancelledBy: byCustomer ? "customer" : "business",
            startMs: Number(booking.start_ms),
            policyCutoffMs: policyCutoffMillis(policyBusiness?.extra as Record<string, unknown> | null),
          });
          refundsOwedByBusiness = refunds.manual;
          refundNote = cancellationRefundNote({ ...refunds, currency: String(booking.currency || "gbp") });
        } catch (refundError) {
          console.error("Cancellation refund failed:", refundError);
        }
      }

      // No-show fee against the customer's saved card, if the business has a
      // deposit policy and a card is on file. Best-effort: a declined fee must
      // never stop the vendor recording the no-show.
      if (status === "no_show") {
        try {
          await chargeNoShowFee(bookingId);
        } catch (feeError) {
          console.error("No-show fee failed:", feeError);
        }
      }

      // Lifecycle emails, best-effort (never break the status change). Every
      // customer-visible change notifies the email on the booking: confirmed
      // re-sends the confirmation, cancelled explains why, completed asks for
      // a review.
      const mayMessageCustomer = await mayMessageBookingContact(admin, booking);
      let customerToldOfRefund = false;
      try {
        if (!mayMessageCustomer) {
          // dashboard booking for an unpublished business, or over the daily cap
        } else if (status === "cancelled") {
          const sent = await sendBookingCancellationEmail({ ...emailPayload(booking), cancellationReason, refund: refundNote });
          customerToldOfRefund = sent.sent === true && refundNote?.status === "owed";
        } else if (status === "completed") {
          await sendReviewRequestEmail(emailPayload(booking));
        } else if (status === "confirmed") {
          await sendBookingConfirmationEmail(emailPayload(booking));
        }
      } catch (mailError) {
        console.error("Booking status email failed:", mailError);
      }
      // Round 6 (H3): the owner hears what the customer was really told - a
      // customer who cancelled in the app saw the "the business will refund
      // you" notice; otherwise only the email above tells them.
      for (const owed of refundsOwedByBusiness) {
        try {
          await sendManualRefundNeededEmail({ ...emailPayload(booking), amountMinor: owed.amountMinor, currency: owed.currency, customerTold: byCustomer || customerToldOfRefund });
        } catch (mailError) {
          console.error("Manual refund email failed:", mailError instanceof Error ? mailError.name : mailError);
        }
      }
      // Only a CUSTOMER-initiated cancellation is news to the salon - when the
      // business cancels from its own dashboard it already knows.
      if (status === "cancelled" && byCustomer) {
        try {
          await sendBusinessBookingNotification({ ...emailPayload(booking), cancellationReason }, "cancelled");
        } catch (mailError) {
          console.error("Business cancellation notification failed:", mailError);
        }
      }

      // Completed bookings earn loyalty points at the same rate as commerce
      // orders (1 point per £1) - previously only product purchases earned them,
      // leaving service bookings out entirely.
      if (status === "completed" && booking.customer_id) {
        try {
          const pointsEarned = Math.floor(Number(booking.price_minor || 0) / 100);
          // Claim the award on the booking row first, so marking the same
          // booking completed again (e.g. completed -> no_show -> completed)
          // cannot pay the points twice. Only the update that flips the stamp
          // from null gets a row back.
          let claimed = false;
          if (pointsEarned > 0) {
            // Fresh read of extra just before the write, so the stamp does not
            // overwrite anything written to it earlier in this request.
            const { data: current } = await admin.from("bookings").select("extra").eq("id", bookingId).maybeSingle();
            const currentExtra = ((current?.extra as Record<string, unknown> | null) || {});
            const { data: claim, error: claimError } = await admin
              .from("bookings")
              .update({ extra: { ...currentExtra, loyaltyAwardedAt: Date.now() } })
              .eq("id", bookingId)
              .is("extra->loyaltyAwardedAt", null)
              .select("id");
            if (claimError) throw new Error(claimError.message);
            claimed = Array.isArray(claim) && claim.length > 0;
            if (claimed) {
              const { error } = await admin.rpc("award_loyalty_points", {
                p_business: booking.business_id,
                p_customer: booking.customer_id,
                p_points: pointsEarned,
                p_currency: String(booking.currency || "gbp").toUpperCase(),
              });
              if (error) {
                // Release the claim so a later completion can still pay the
                // points, rather than losing them for good.
                await admin.from("bookings").update({ extra: currentExtra }).eq("id", bookingId);
                throw new Error(error.message);
              }
            }
          }
        } catch (loyaltyError) {
          console.error("Loyalty point award failed:", loyaltyError);
        }

        // One-time referral bonus: award both sides on the referred customer's
        // first-ever completed booking. Checked here rather than at signup since
        // a referral should only pay out once the referred customer actually
        // becomes active, not merely registers.
        try {
          // Claimed atomically before paying (S5); exactly one of several
          // simultaneous completions pays (r56 R8). See lib/referralBonus.
          await awardReferralBonusOnCompletion(admin, booking);
        } catch (referralError) {
          console.error("Referral bonus award failed:", referralError);
        }
      }

      // A cancellation frees up a slot - notify the earliest-joined waitlist
      // entry for the same business and date (notifyWaitlistOfOpening).
      if (status === "cancelled") {
        try {
          await notifyWaitlistOfOpening(admin, booking as Record<string, unknown>);
        } catch (waitlistError) {
          console.error("Waitlist notification failed:", waitlistError);
        }
      }
      if (refundsOwedByBusiness.length > 0) {
        return NextResponse.json({
          success: true,
          refundPending: true,
          notice: byCustomer ? t("bookings.cancelledRefundByBusiness") : t("bookings.cancelledRefundYours"),
        });
      }
      return NextResponse.json({ success: true });
    }

    if (action === "update") {
      const bookingId = String(body.bookingId || "");
      const fields = (body.fields || {}) as Record<string, unknown>;

      const { data: booking } = await admin.from("bookings").select("*").eq("id", bookingId).maybeSingle();
      const actor = booking
        ? resolveBookingActor({ uid: user.uid, role: user.role, businessId: user.profile.businessId }, booking)
        : null;
      if (!booking || (actor !== "owner" && actor !== "staff")) {
        return NextResponse.json({ error: t("bookings.notFound") }, { status: 404 });
      }

      // Only an upcoming booking can be edited (QA H3): every edit needs a
      // future start time, so editing a completed or no-show booking could
      // only move it into the future with its outcome (loyalty points, review
      // unlock) still attached. A cancelled booking has released its slot.
      if (!["booked", "confirmed"].includes(String(booking.status))) {
        const message = String(booking.status) === "cancelled" ? t("bookings.cancelledNoChange") : t("bookings.invalidReschedule");
        return NextResponse.json({ error: message }, { status: 400 });
      }

      const staffId = String(fields.staffId || booking.staff_id);
      // A reassignment must land on the owner or an active team member of the
      // booking's business, and the name shown is the one on file.
      const { data: businessForStaff } = await admin.from("businesses").select("business_name, matching_profile").eq("id", booking.business_id).maybeSingle();
      // Only a CHANGE of staff is validated: a booking whose assignee has since
      // left the business must stay editable (move, contact details) without
      // being forced onto someone else.
      const staffUnchanged = staffId === String(booking.staff_id || "");
      const bookableStaff = staffUnchanged
        ? ({ ok: true, name: String(booking.staff_name || "").slice(0, 120) } as const)
        : await resolveBookableStaff(admin, String(booking.business_id), staffId, String(businessForStaff?.business_name || ""));
      if (!bookableStaff.ok) {
        return NextResponse.json({ error: t("bookings.staffNotBookable") }, { status: 400 });
      }
      const dateStr = String(fields.dateStr || booking.date_str);
      const time = String(fields.time || booking.time_str);
      const serviceId = String(fields.serviceId || booking.service_id || "");

      let service: Record<string, unknown> | null = null;
      if (serviceId) {
        const { data: byId } = await admin.from("services").select("*").eq("id", serviceId).eq("business_id", booking.business_id).maybeSingle();
        service = byId ?? null;
      }
      if (!service && fields.serviceName) {
        const { data: byName } = await admin.from("services").select("*").eq("business_id", booking.business_id).eq("name", String(fields.serviceName)).limit(1);
        service = byName?.[0] ?? null;
      }
      if (!service || service.active === false) {
        return NextResponse.json({ error: t("bookings.chooseActiveService") }, { status: 400 });
      }
      // A booking the customer made is a price they agreed to: the business
      // may move it or reassign it, but not swap the service or reprice it
      // (which would also change the no-show fee and the deposit maths).
      const customerMade = isCustomerCreated(booking);
      if (customerMade && String(service.id) !== String(booking.service_id || "")) {
        return NextResponse.json({ error: t("bookings.serviceLocked") }, { status: 400 });
      }
      // The owner override is the OWNER's alone: a staff member editing their
      // own booking still respects the service's assignment.
      if (!staffMayTakeService({ staffId, businessId: String(booking.business_id || ""), assignedStaff: service.staff_ids, dashboardBooking: actor === "owner" })) {
        return NextResponse.json({ error: t("bookings.staffNotAssignedShort") }, { status: 400 });
      }

      const durationForSlot = customerMade ? Number(booking.duration_mins) : Number(service.duration_minutes);
      if (!businessForStaff) throw new Error("Missing venue");
      const start = venueSlotMillis(dateStr, time, timezoneForCountry((businessForStaff.matching_profile as Record<string, unknown> | null)?.country));
      const end = start + durationForSlot * 60_000;
      if (!Number.isFinite(start) || start <= Date.now()) {
        return NextResponse.json({ error: t("bookings.timeInPast") }, { status: 400 });
      }
      const slotMoved =
        dateStr !== String(booking.date_str) || time !== String(booking.time_str) || staffId !== String(booking.staff_id || "");

      if (slotMoved && (await fetchStaffTimeOff(admin, String(booking.business_id), staffId, dateStr)).length) {
        return NextResponse.json({ error: t("bookings.staffAway") }, { status: 409 });
      }

      // Slot move first: reschedule_booking holds the day lock and re-checks the
      // overlap, so if the slot is gone nothing else has been written yet.
      // S3: a customer cancel may have landed during the checks above.
      if (!(await bookingStatusStillIs(admin, bookingId, String(booking.status)))) {
        return NextResponse.json({ error: t("bookings.changed"), code: "booking_changed" }, { status: 409 });
      }
      const { error: moveError } = await admin.rpc("reschedule_booking", {
        p_booking_id: bookingId,
        p_staff: staffId,
        p_date: dateStr,
        p_start: start,
        p_end: end,
        p_status: booking.status,
      });
      if (isBookingChangedError(moveError)) {
        return NextResponse.json({ error: t("bookings.changed"), code: "booking_changed" }, { status: 409 });
      }
      if (moveError) throw new Error(moveError.message);

      const { error: detailError } = await admin
        .from("bookings")
        .update({
          // A customer-made booking's contact is the customer's own account
          // data; the business may not redirect its emails/texts elsewhere.
          ...(customerMade
            ? {}
            : {
                customer_name: String(fields.customerName || booking.customer_name || "").slice(0, 120),
                customer_email: String(fields.customerEmail ?? booking.customer_email ?? "").slice(0, 160),
                customer_phone: fields.customerPhone === "" ? "" : fields.customerPhone ? contactPhone(fields.customerPhone, await businessCountry(String(booking.business_id))) : String(booking.customer_phone || "").slice(0, 24),
              }),
          staff_name: bookableStaff.name,
          // Customer-made bookings keep the service, price and duration they
          // were booked at; only dashboard bookings follow the catalogue.
          ...(customerMade
            ? {}
            : {
                service_id: service.id,
                service_name: String(service.name),
                price_minor: Number(service.price_minor),
                price: Math.round(Number(service.price_minor) / 100),
                currency: String(service.currency || "GBP").toLowerCase(),
                duration_mins: Number(service.duration_minutes),
              }),
          time_str: time,
          ...(slotMoved ? { extra: { ...((booking.extra ?? {}) as Record<string, unknown>), businessMovedAt: Date.now() } } : {}),
        })
        .eq("id", bookingId);
      if (detailError) throw new Error(detailError.message);

      // The owner renamed the customer (or changed their number) on a booking
      // they typed in: the CRM record follows (QA M11). Best-effort.
      if (!customerMade) {
        await syncClientContactFromBooking(admin, booking as Record<string, unknown>, {
          customer_name: String(fields.customerName || booking.customer_name || "").slice(0, 120),
          customer_phone: fields.customerPhone ? contactPhone(fields.customerPhone, await businessCountry(String(booking.business_id))) : String(booking.customer_phone || ""),
        }).catch((crmError) => console.error("Client contact sync failed:", crmError));
      }

      // If the appointment itself moved (not just contact details), tell the
      // customer at the email on file. Best-effort, same as every other
      // lifecycle email.
      const moved =
        dateStr !== String(booking.date_str) ||
        time !== String(booking.time_str) ||
        staffId !== String(booking.staff_id || "") ||
        String(service.id) !== String(booking.service_id || "");
      if (moved && (await mayMessageBookingContact(admin, booking))) {
        try {
          await sendBookingRescheduleEmail({
            ...emailPayload(booking),
            customerEmail: customerMade ? String(booking.customer_email || "") : String(fields.customerEmail ?? booking.customer_email ?? ""),
            customerName: customerMade ? String(booking.customer_name || "") : String(fields.customerName || booking.customer_name || ""),
            staffName: bookableStaff.name,
            serviceName: String(service.name),
            dateStr,
            time,
          });
        } catch (mailError) {
          console.error("Booking update email failed:", mailError);
        }
      }

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: t("bookings.unknownAction") }, { status: 400 });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("bookings.requestFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
