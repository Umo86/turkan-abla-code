"use client";

import { formatServicePrice } from "@/lib/i18n/format";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmEmailGate } from "@/components/verify/useConfirmEmailGate";
import { format } from "date-fns";
import { venueDays } from "@/lib/londonTime";
import { timezoneForCountry } from "@/lib/markets";
import { X, Clock, CheckCircle2, Loader2, CalendarDays, Zap, MessageCircle } from "lucide-react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import {
  ApiError,
  Booking,
  BookingChannel,
  DayHours,
  TimeOffRange,
  bookingFromRow,
  createBooking,
  getAvailableSlots,
  slotStartMillis,
  updateBookingStatus,
} from "@/lib/bookings";
import DepositPayment, { depositPaymentConfigured } from "@/components/DepositPayment";
import { depositMinorFor, sanitizeDepositConfig } from "@/lib/deposits";
import { noticeLineKey } from "@/lib/bookingRules";
import { finishSetupUrl } from "@/lib/onboarding";
import { bookingPaymentOptions } from "@/lib/paymentMethods";
import { getAppCheckHeader } from "@/lib/appCheck";
import { dayNameFor, isOnTimeOff, resolveWorkingWindow } from "@/lib/availability";
import { applyPercentOff, matchingOffPeakDiscount, type OffPeakDiscountRule } from "@/lib/offPeakDiscounts";
import { whatsappShareUrl } from "@/lib/whatsapp";
import { trackBookingConfirmed, trackSlotSelected } from "@/lib/analytics";
import { useLocale, useT } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { useBookingDelight } from "@/hooks/useBookingDelight";
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { commonMessages } from "@/lib/i18n/messages/common";
import { mergeMessages } from "@/lib/i18n/t";
import { formatDayLabel, formatLongDate, formatMoney, formatTime } from "@/lib/i18n/format";

const messages = mergeMessages(commonMessages, bookingMessages);

/** Prices are held in pounds on this screen; the formatter wants pence. */
/** Major units in, the service's own currency out (£, € or ₺). */
const moneyIn = (currency: unknown) => (amount: number) => formatMoney(Math.round(Number(amount) * 100), currency);

/** Display-only short weekday names, indexed by getDay(). */
const WEEKDAY_KEYS = [
  "weekday.short.sun",
  "weekday.short.mon",
  "weekday.short.tue",
  "weekday.short.wed",
  "weekday.short.thu",
  "weekday.short.fri",
  "weekday.short.sat",
] as const;

const MONTH_KEYS = [
  "month.short.1",
  "month.short.2",
  "month.short.3",
  "month.short.4",
  "month.short.5",
  "month.short.6",
  "month.short.7",
  "month.short.8",
  "month.short.9",
  "month.short.10",
  "month.short.11",
  "month.short.12",
] as const;

type PoolPerson = { id: string | number; name: string; hours?: DayHours[]; timeOff?: TimeOffRange[] };

interface BookingModalProps {
  country?: string;
  businessId: string;
  businessName: string;
  businessHours?: DayHours[];
  /** `pool`: "Any available professional" - the people who can do this
   * service; the dialog books whoever is free at the chosen time (QA H1). */
  staff: { id: string | number; name: string; hours?: DayHours[]; timeOff?: TimeOffRange[]; pool?: PoolPerson[] };
  /** `currency` is the service's own (GBP, EUR or TRY); absent means GBP. */
  service: { id?: string; name: string; price: number; duration: number; currency?: string; deposit?: unknown; leadTimeHours?: number };
  offPeakDiscounts?: OffPeakDiscountRule[];
  /** The business's own cancellation policy, shown where the customer agrees to it (QA M3). */
  cancellationPolicy?: string;
  /**
   * The notice period the server enforces, in days (/api/businesses
   * noticeDays = bookingRules.cancellationNoticeDays), and the set-up preset
   * id. Shown under Confirm in plain words (r54 E6).
   */
  noticeDays?: number;
  cancellationPreset?: string;
  /**
   * How the business's customers can pay right now (public API payload,
   * src/lib/paymentMethods.ts). Absent = pay at the salon only. The server
   * applies the same rule, so this only decides what the screen offers.
   */
  paymentMethods?: { cash: boolean; card: boolean };
  onClose: () => void;
  channel?: BookingChannel;
  initialDate?: string;
  initialTime?: string;
}

/** The notice period in the customer's words (r54 E6; see noticeLineKey). */
function bookingNoticeLine(
  noticeDays: number,
  preset: string,
  t: (key: "profile.cancellationPreset.24h" | "profile.cancellationPreset.48h" | "profile.cancellationPreset.free" | "profile.cancellationNoticeDays", vars?: Record<string, string | number>) => string,
): string {
  const line = noticeLineKey(noticeDays, preset);
  return line ? t(line.key, line.vars) : "";
}

// Customer-facing booking flow (replaces the old hardcoded 10:00/11:30/14:00/15:30
// mock slots): pick a date in the next 2 weeks, pick a genuinely free slot for the
// chosen staff member, confirm. `channel` records where the booking came from
// (Treatwell-style attribution): defaults to "marketplace" for the main profile
// page; the standalone /book and embeddable /embed/book pages pass "direct" /
// "widget" respectively.
export default function BookingModal({
  country,
  businessId,
  businessName,
  businessHours,
  staff,
  service,
  offPeakDiscounts,
  cancellationPolicy,
  noticeDays = 0,
  cancellationPreset = "",
  paymentMethods,
  onClose,
  channel = "marketplace",
  initialDate,
  initialTime,
}: BookingModalProps) {
  const t = useT(messages);
  const { locale } = useLocale();
  const money = moneyIn(service?.currency);
  // yyyy-MM-dd storage keys - never localised.
  const timeZone = timezoneForCountry(country);
  // Pair the salon's calendar day with its local time, including when the
  // customer books from a different time zone. Older bookings may only have a timestamp.
  const bookingDate = (day: string, start: number) =>
    formatLongDate(locale, day ? new Date(day + "T12:00:00") : new Date(start));
  const days = useMemo(
    () => venueDays(timeZone, 14),
    [timeZone]
  );

  // A day with no working window at all: the salon is shut or this person
  // never works that weekday. Pure calendar arithmetic, not local time.
  // The people this booking can go to: one, or the "any available" pool.
  const members = useMemo<PoolPerson[]>(() => (staff.pool && staff.pool.length > 0 ? staff.pool : [staff]), [staff]);
  // Who is free at each listed time (pool: the first free person, in order).
  const slotOwner = useRef<Record<string, PoolPerson>>({});
  const isClosedDay = useCallback(
    (dateStr: string) => {
      const dayName = dayNameFor(dateStr);
      return !dayName || members.every((member) => !resolveWorkingWindow(businessHours, member.hours, dayName));
    },
    [businessHours, members]
  );
  const awayOn = useCallback((dateStr: string) => members.every((member) => isOnTimeOff(dateStr, member.timeOff)), [members]);

  const [selectedDate, setSelectedDate] = useState(initialDate && days.includes(initialDate) ? initialDate : days[0]);
  // Opening on "today" greets users of a closed/full day with "No free slots"
  // as their FIRST impression. Until the user picks a date themselves, keep
  // stepping forward to the first day that actually has a free slot (deep
  // links with an explicit date are left alone).
  const autoSeek = useRef(!initialDate);
  const [slots, setSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // Availability-load failures get their own channel: they must suppress the
  // "No free slots - join the waitlist" empty state (an outage is not a full
  // day), while confirm errors must not blank out an already-loaded grid.
  const [slotsError, setSlotsError] = useState("");
  const [slotsReloadKey, setSlotsReloadKey] = useState(0);
  const [confirmed, setConfirmed] = useState<Booking | null>(null);
  // Card deposit: the booking is held (unpaid) while the customer pays.
  const [depositStep, setDepositStep] = useState<{
    booking: Booking;
    clientSecret: string;
    /** The business's own Stripe account (direct charge), or null. */
    stripeAccount: string | null;
    /** r58: the business's own publishable key (own Stripe keys), or null. */
    publishableKey: string | null;
    /** Paying the whole price now (no deposit, no balance). */
    paidInFull: boolean;
    depositMinor: number;
    balanceDueMinor: number;
    currency: string;
    /** Server-reported: the PaymentIntent lists Klarna (src/lib/klarna.ts). */
    klarnaAvailable: boolean;
  } | null>(null);
  const [depositPaid, setDepositPaid] = useState<{ depositMinor: number; balanceDueMinor: number; currency: string; paidInFull: boolean } | null>(null);
  // "Both": the customer chooses to pay now by card or at the salon.
  const [payChoice, setPayChoice] = useState<"full" | "salon">("salon");
  const [cancellingDeposit, setCancellingDeposit] = useState(false);
  const [waitlistStatus, setWaitlistStatus] = useState<"idle" | "joining" | "joined" | "error">("idle");
  const [promoCode, setPromoCode] = useState("");
  const [showPromo, setShowPromo] = useState(false);
  // "Have a code?": checked before Confirm so the customer sees the new
  // price (r54 E13). Cleared whenever the code, date, time or person changes.
  const [promoPreview, setPromoPreview] = useState<
    | { state: "idle" }
    | { state: "checking" }
    | { state: "ok"; code: string; originalMinor: number; priceMinor: number; currency: string }
    | { state: "error"; message: string }
  >({ state: "idle" });
  // Supabase identity - `auth.currentUser` is always null on this branch, so
  // the modal treated every signed-in customer as logged out.
  const { user: supabaseUser } = useSupabaseUser();
  const isLoggedIn = !!supabaseUser;
  const { celebrate } = useDelight();
  const celebrateBooking = useBookingDelight();
  const bookingReturnHref = useMemo(() => {
    const pathname = channel === "widget" ? `/book/${businessId}` : typeof window !== "undefined" ? window.location.pathname : `/business/${businessId}`;
    const params = new URLSearchParams({
      book: "1",
      staffId: String(staff.id),
      serviceId: service.id || service.name,
      date: selectedDate,
    });
    if (selectedTime) params.set("time", selectedTime);
    return `${pathname}?${params.toString()}`;
  }, [channel, businessId, selectedDate, selectedTime, service.id, service.name, staff.id]);

  useEffect(() => {
    setWaitlistStatus("idle");
  }, [selectedDate]);

  useEffect(() => {
    setPromoPreview({ state: "idle" });
  }, [promoCode, selectedDate, selectedTime]);

  // Verify later: booking, paying a deposit, joining a waitlist and checking
  // a discount code (r56 R3) need a confirmed email - asked for here, then
  // the same action carries on.
  // Confirmed on another device: the account restarts, then comes back to
  // this booking with the chosen date and time (r54 E7).
  const emailGate = useConfirmEmailGate({ wipedReturnTo: bookingReturnHref });

  const applyPromo = async () => {
    const code = promoCode.trim();
    if (!code) return;
    if (!selectedTime || !service.id) {
      setPromoPreview({ state: "error", message: t("modal.promoPickTime") });
      return;
    }
    // An unconfirmed account: the code box opens and the code is sent first,
    // as for booking; then the preview runs (r56 R3).
    if (!(await emailGate.ensureVerified())) return;
    setPromoPreview({ state: "checking" });
    try {
      const token = await getSupabaseAccessToken();
      const bookedWith = slotOwner.current[selectedTime] ?? members[0];
      const response = await fetch("/api/promotions/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await getAppCheckHeader()) },
        body: JSON.stringify({ businessId, serviceId: service.id, staffId: String(bookedWith.id), dateStr: selectedDate, time: selectedTime, code }),
      });
      const result = await response.json().catch(() => ({}));
      if (result && result.ok === true) {
        setPromoPreview({ state: "ok", code: String(result.code || code), originalMinor: Number(result.originalMinor) || 0, priceMinor: Number(result.priceMinor) || 0, currency: String(result.currency || service.currency || "GBP") });
      } else {
        setPromoPreview({ state: "error", message: typeof result?.error === "string" && result.error ? result.error : t("modal.error.bookingFailed") });
      }
    } catch {
      setPromoPreview({ state: "error", message: t("modal.error.bookingFailed") });
    }
  };

  const handleJoinWaitlist = async () => {
    if (!supabaseUser) return;
    if (!(await emailGate.ensureVerified())) return;
    setWaitlistStatus("joining");
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error();
      const { getAppCheckHeader } = await import("@/lib/appCheck");
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
        body: JSON.stringify({
          action: "join",
          businessId,
          businessName,
          staffId: String(members[0].id),
          staffName: members[0].name,
          serviceId: service.id,
          serviceName: service.name,
          dateStr: selectedDate,
          customerName: String(supabaseUser.user_metadata?.displayName || supabaseUser.user_metadata?.display_name || ""),
        }),
      });
      if (!res.ok) {
        const refusal = await res.json().catch(() => ({}));
        if (refusal?.finishSetup === true) {
          window.location.assign(finishSetupUrl(bookingReturnHref));
          return;
        }
        throw new Error();
      }
      setWaitlistStatus("joined");
      celebrate("waitlist_joined");
    } catch {
      setWaitlistStatus("error");
    }
  };

  const discountForTime = (time: string) =>
    matchingOffPeakDiscount(offPeakDiscounts, slotStartMillis(selectedDate, time, timeZone), timeZone);
  const selectedDiscount = selectedTime ? discountForTime(selectedTime) : null;
  const discountedPrice = selectedDiscount
    ? (service.price * (1 - selectedDiscount.discountPercent / 100)).toFixed(2)
    : null;
  // What this customer may do about paying (the server decides the same way).
  const paymentOptions = bookingPaymentOptions({
    methods: paymentMethods ?? { cash: true, card: false },
    deposit: sanitizeDepositConfig(service.deposit),
    priceMinor: Math.round(Number(discountedPrice ?? service.price) * 100),
    currency: String(service.currency || "GBP").toLowerCase(),
    cashBalanceAllowedByPlan: true,
  }).paths;
  const offersChoice = paymentOptions.includes("full") && paymentOptions.includes("salon") && depositPaymentConfigured();
  // The salon's real cut-off, in the words the public page uses (r54 E6).
  const noticeLine = bookingNoticeLine(noticeDays, cancellationPreset, t);
  // The no-show charge is the service's deposit figure (bookingRules
  // noShowSnapshot) on a business that takes cards: only then talk about a
  // saved card. Never for a pay-in-person service with no deposit (r54 E6).
  const depositApplies =
    depositMinorFor(sanitizeDepositConfig(service.deposit), Math.round(Number(service.price) * 100)) > 0 &&
    paymentMethods?.card === true &&
    String(service.currency || "GBP").toUpperCase() !== "TRY";
  const customPolicy = (cancellationPolicy || "").trim();

  const fetchPublicDaySlots = useCallback(async (staffId: string) => {
    if (!service.id) return [];
    const params = new URLSearchParams({
      businessId,
      staffId,
      serviceId: service.id,
      date: selectedDate,
    });
    const response = await fetch(`/api/availability?${params.toString()}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("modal.error.availability"));
    return result.slots as Pick<Booking, "staffId" | "start" | "end" | "status">[];
  }, [businessId, selectedDate, service.id, t]);

  /** Free times for the day across `members`, remembering who is free when. */
  const loadFreeSlots = useCallback(async () => {
    const perMember = await Promise.all(
      members.map(async (member) => {
        const dayBookings = await fetchPublicDaySlots(String(member.id));
        return {
          member,
          times: getAvailableSlots({
              timeZone,
            businessHours,
            staffHours: member.hours,
            timeOff: member.timeOff,
            dayBookings,
            staffId: String(member.id),
            durationMins: service.duration,
            dateStr: selectedDate,
            leadTimeHours: service.leadTimeHours,
          }),
        };
      })
    );
    const owners: Record<string, PoolPerson> = {};
    for (const { member, times } of perMember) for (const time of times) if (!owners[time]) owners[time] = member;
    slotOwner.current = owners;
    return Object.keys(owners).sort();
  }, [timeZone, businessHours, fetchPublicDaySlots, members, selectedDate, service.duration, service.leadTimeHours]);

  useEffect(() => {
    let cancelled = false;
    let advancing = false;
    const load = async () => {
      setLoadingSlots(true);
      setSelectedTime(null);
      setSlotsError("");
      try {
        const availableSlots = await loadFreeSlots();
        if (cancelled) return;
        if (availableSlots.length === 0 && autoSeek.current) {
          const nextIndex = days.indexOf(selectedDate) + 1;
          if (nextIndex > 0 && nextIndex < days.length) {
            // Stay in the loading state - the effect re-runs for the new date.
            advancing = true;
            setSelectedDate(days[nextIndex]);
            return;
          }
          // Nothing free in the whole window: land back on today so the
          // empty state (and its waitlist button) talks about the soonest day.
          autoSeek.current = false;
          if (selectedDate !== days[0]) {
            advancing = true;
            setSelectedDate(days[0]);
            return;
          }
        }
        autoSeek.current = false;
        setSlots(availableSlots);
        if (initialDate === selectedDate && initialTime && availableSlots.includes(initialTime)) setSelectedTime(initialTime);
      } catch (err) {
        console.error("Failed to load availability:", err);
        if (!cancelled) {
          autoSeek.current = false;
          setSlots([]);
          setSlotsError(t("modal.slotsError"));
        }
      } finally {
        if (!cancelled && !advancing) setLoadingSlots(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [days, loadFreeSlots, initialDate, initialTime, selectedDate, slotsReloadKey, t]);

  const handleConfirm = async () => {
    const user = supabaseUser;
    if (!user || !selectedTime) return;
    if (!(await emailGate.ensureVerified())) return;
    // A real person, never the "any" placeholder: whoever is free then.
    const bookedWith = slotOwner.current[selectedTime] ?? members[0];
    setSubmitting(true);
    setError("");
    try {
      // Own profile row - the "profiles self read" RLS policy covers this.
      const { data: profileRow } = await createClient()
        .from("profiles")
        .select("display_name, phone_number")
        .eq("id", user.id)
        .maybeSingle();
      // Card first when the business takes card for this booking: a service
      // deposit, a card-only business, or "pay now" chosen where it offers
      // both. The server decides again (Stripe ready, above the online
      // minimum, not Turkey): when card does not apply after all it says so
      // and we fall through to a normal pay-at-the-salon booking.
      const payPath = paymentOptions.includes("deposit")
        ? "deposit"
        : paymentOptions.includes("full") && (!paymentOptions.includes("salon") || payChoice === "full")
          ? "full"
          : null;
      const mayNeedCard =
        payPath !== null && String(service.currency || "GBP").toUpperCase() !== "TRY" && Boolean(service.id) && depositPaymentConfigured();
      if (mayNeedCard) {
        const token = await getSupabaseAccessToken();
        if (!token) throw new ApiError(t("modal.error.bookingFailed"));
        const response = await fetch("/api/payments/booking-intent", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
          body: JSON.stringify({
            businessId,
            serviceId: service.id,
            staffId: String(bookedWith.id),
            dateStr: selectedDate,
            time: selectedTime,
            channel,
            pay: payPath,
            policyAgreed: true,
            ...(promoCode.trim() ? { promotionCode: promoCode.trim() } : {}),
          }),
        });
        const intent = await response.json().catch(() => ({}));
        if (response.ok && intent.clientSecret && intent.booking) {
          const held = bookingFromRow(intent.booking as Record<string, unknown>);
          setDepositStep({
            booking: held,
            clientSecret: String(intent.clientSecret),
            stripeAccount: typeof intent.stripeAccount === "string" && intent.stripeAccount ? intent.stripeAccount : null,
            publishableKey: typeof intent.publishableKey === "string" && intent.publishableKey ? intent.publishableKey : null,
            paidInFull: intent.paidInFull === true,
            depositMinor: Number(intent.depositMinor || 0),
            balanceDueMinor: Number(intent.balanceDueMinor || 0),
            currency: held.currency || String(service.currency || "GBP"),
            klarnaAvailable: intent.klarnaAvailable === true,
          });
          return;
        }
        if (intent.finishSetup === true) {
          const finishError = new ApiError(typeof intent.error === "string" && intent.error ? intent.error : t("modal.error.bookingFailed"));
          finishError.finishSetup = true;
          throw finishError;
        }
        if (!(intent.depositRequired === false || intent.onlinePaymentsUnavailable === true)) {
          throw new ApiError(typeof intent.error === "string" && intent.error ? intent.error : t("modal.error.bookingFailed"));
        }
        // else: no deposit applies here - carry on with the normal booking below.
      }
      const booking = await createBooking({
        // Validated server-side (scoping, staff exclusions, limits); an invalid
        // code surfaces the server's plain-English reason in the error box.
        ...(promoCode.trim() ? { promotionCode: promoCode.trim() } : {}),
        businessId,
        businessName,
        customerId: user.id,
        customerName:
          String(profileRow?.display_name || user.user_metadata?.displayName || user.user_metadata?.display_name || "") || "Customer",
        customerEmail: user.email || "",
        customerPhone: String(profileRow?.phone_number || user.phone || ""),
        staffId: String(bookedWith.id),
        staffName: bookedWith.name,
        serviceId: service.id,
        serviceName: service.name,
        price: service.price,
        durationMins: service.duration,
        dateStr: selectedDate,
        time: selectedTime,
        status: "booked",
        channel,
        // Click-wrap consent to the salon's cancellation policy - the consent
        // line is rendered directly under the confirm button.
        policyAgreed: true,
      });
      setConfirmed(booking);
      trackBookingConfirmed({ id: booking.id, businessId, serviceName: booking.serviceName, price: booking.price, currency: booking.currency });
      // The server has confirmed it: the first-booking celebration once ever, a small thank-you after that.
      void celebrateBooking(user.id, booking.id);
    } catch (err: any) {
      // No profile yet (email confirmed on another device): finish setting
      // up, then come back to this booking (round-3 T1).
      if (err instanceof ApiError && err.finishSetup) {
        window.location.assign(finishSetupUrl(bookingReturnHref));
        return;
      }
      // A deposit is due but this browser has no payment step (publishable key
      // missing): say online payment is unavailable, not "continue to payment".
      setError(
        err instanceof ApiError && err.depositRequired
          ? t("modal.deposit.unavailable")
          : err instanceof ApiError && err.message
            ? err.message
            : t("modal.error.bookingFailed")
      );
      setSelectedTime(null);
      // Refresh slots so the taken one disappears
      try {
        setSlots(await loadFreeSlots());
      } catch {}
    } finally {
      setSubmitting(false);
    }
  };

  const handleDepositPaid = (paymentStatus?: string) => {
    if (!depositStep) return;
    setDepositPaid({ depositMinor: depositStep.depositMinor, balanceDueMinor: depositStep.balanceDueMinor, currency: depositStep.currency, paidInFull: depositStep.paidInFull });
    setConfirmed(depositStep.booking);
    trackBookingConfirmed({ id: depositStep.booking.id, businessId, serviceName: depositStep.booking.serviceName, price: depositStep.booking.price, currency: depositStep.booking.currency });
    // Only a payment Stripe reports as succeeded is celebrated; "processing"
    // (a delayed method) still shows the confirmation, without the moment.
    if (paymentStatus === "succeeded") void celebrateBooking(supabaseUser?.id, depositStep.booking.id);
    setDepositStep(null);
  };

  // Esc closes the dialog - but not mid-payment, where closing also releases
  // the held slot; that stays a deliberate click on the close button.
  useEffect(() => {
    if (depositStep) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [depositStep, onClose]);

  const handleDepositCancel = async () => {
    if (!depositStep) return;
    setCancellingDeposit(true);
    try {
      await updateBookingStatus(depositStep.booking, "cancelled", "Cancelled by customer");
    } catch {
      // The unpaid hold expires on its own; nothing more the customer can do here.
    } finally {
      setCancellingDeposit(false);
      setDepositStep(null);
      setSlotsReloadKey((k) => k + 1);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t("modal.title")} className="fixed inset-0 bg-black/60 z-[80] flex items-stretch sm:items-center justify-center p-0 sm:p-4 backdrop-blur-sm">
      {emailGate.dialog}
      <div className="bg-white sm:rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 h-[100dvh] sm:h-auto sm:max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 sm:p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50 shrink-0">
          <h3 className="text-xl font-bold font-playfair">
            {confirmed ? t("modal.confirmedTitle") : depositStep ? t(depositStep.paidInFull ? "modal.payFull.title" : "modal.deposit.title") : t("modal.title")}
          </h3>
          <button
            onClick={
              depositStep
                ? () => {
                    // Closing mid-payment releases the unpaid hold now rather than in 30 minutes.
                    void handleDepositCancel();
                    onClose();
                  }
                : onClose
            }
            aria-label={t("modal.done")}
            className="p-3 rounded transition text-gray-500 btn-hover">
            <X size={20} />
          </button>
        </div>

        {confirmed ? (
          <div className="p-8 text-center">
            <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 size={32} />
            </div>
            <h4 className="font-bold text-2xl mb-2">{confirmed.serviceName}</h4>
            <p className="text-gray-600 mb-1">
              {t("modal.confirmedWhen", {
                date: bookingDate(confirmed.dateStr, confirmed.start),
                time: formatTime(locale, confirmed.time),
              })}
            </p>
            <p className="text-gray-500 text-sm mb-6">
              {t("modal.confirmedWho", {
                staff: confirmed.staffName,
                business: businessName,
                price: formatMoney(confirmed.priceMinor ?? Math.round(confirmed.price * 100), confirmed.currency || service.currency),
              })}
            </p>
            {depositPaid && (
              <p className="mb-6 text-sm font-semibold text-green-700">
                {depositPaid.paidInFull
                  ? t("modal.payFull.paidNote", { amount: formatMoney(depositPaid.depositMinor, depositPaid.currency) })
                  : depositPaid.balanceDueMinor > 0
                  ? t("modal.deposit.paidNote", {
                      deposit: formatMoney(depositPaid.depositMinor, depositPaid.currency),
                      balance: formatMoney(depositPaid.balanceDueMinor, depositPaid.currency),
                    })
                  : t("modal.deposit.paidNoteFull", { deposit: formatMoney(depositPaid.depositMinor, depositPaid.currency) })}
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                target={channel === "widget" ? "_top" : undefined} href="/customer/dashboard?tab=bookings"
                className="btn-rose"
              >
                {t("modal.viewMyBookings")}
              </Link>
              <a
                href={whatsappShareUrl(t("modal.shareWhatsappText", {
                  business: businessName,
                  service: confirmed.serviceName,
                  date: bookingDate(confirmed.dateStr, confirmed.start),
                  time: formatTime(locale, confirmed.time),
                }))}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold bg-[#1FAF5A] text-white transition btn-hover"
              >
                <MessageCircle size={18} aria-hidden="true" /> {t("modal.shareWhatsapp")}
              </a>
              <button
                onClick={onClose}
                className="px-6 py-3 rounded-xl font-bold border border-gray-200 transition btn-hover"
              >
                {t("modal.done")}
              </button>
            </div>
          </div>
        ) : depositStep ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mb-5 text-center">
              <h4 className="mb-1 text-xl font-bold">{depositStep.booking.serviceName}</h4>
              <p className="text-sm text-gray-600">
                {bookingDate(depositStep.booking.dateStr, depositStep.booking.start)} &middot; {formatTime(locale, depositStep.booking.time)}
              </p>
            </div>
            <DepositPayment
              clientSecret={depositStep.clientSecret}
              stripeAccount={depositStep.stripeAccount}
              publishableKey={depositStep.publishableKey}
              paidInFull={depositStep.paidInFull}
              currency={depositStep.currency}
              depositMinor={depositStep.depositMinor}
              balanceDueMinor={depositStep.balanceDueMinor}
              klarnaAvailable={depositStep.klarnaAvailable}
              onPaid={handleDepositPaid}
              onCancel={() => void handleDepositCancel()}
              cancelling={cancellingDeposit}
            />
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto">
            <div className="p-4 sm:p-6 text-center border-b border-gray-100">
              <h4 className="font-bold text-2xl mb-1">{service.name}</h4>
              <p className="text-gray-500 text-sm">{/^any available/i.test(staff.name) ? t("modal.withAnyStaff") : t("modal.withStaff", { name: staff.name.split(" ")[0] })}</p>
              <div className="flex justify-center items-center gap-3 mt-3 text-sm font-semibold text-accent-ink bg-accent/5 py-2 px-4 rounded w-fit mx-auto">
                <span className="flex items-center gap-1"><Clock size={16} /> {t("modal.durationMins", { count: service.duration })}</span>
                <span>&bull;</span>
                {promoPreview.state === "ok" ? (
                  <span className="flex items-center gap-1.5" data-promo-price>
                    <span className="line-through text-gray-500 font-normal">{money(service.price)}</span>
                    <span className="text-accent-ink">{formatMoney(promoPreview.priceMinor, promoPreview.currency)}</span>
                  </span>
                ) : discountedPrice ? (
                  <span className="flex items-center gap-1.5">
                    <span className="line-through text-gray-500 font-normal">{money(service.price)}</span>
                    <span className="text-accent-ink">{money(Number(discountedPrice))}</span>
                    <span className="flex items-center gap-0.5 text-xs font-bold uppercase text-accent bg-black px-1.5 py-0.5 rounded"><Zap size={9} /> {t("modal.offPeak")}</span>
                  </span>
                ) : (
                  <span>{formatServicePrice(Math.round(Number(service.price) * 100), service.currency, t("price.free"))}</span>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-6">
              {/* Date picker strip */}
              <p className="text-sm font-semibold text-gray-700 mb-3 uppercase tracking-wider flex items-center gap-2">
                <CalendarDays size={16} /> {t("modal.pickDate")}
              </p>
              <div className="flex gap-2 overflow-x-auto pb-3 mb-5">
                {days.map((d) => {
                  const date = new Date(d + "T12:00:00");
                  const active = d === selectedDate;
                  // Away days are shown but not selectable, so the customer
                  // can see at a glance when this person is back rather than
                  // tapping through days that all say "no free slots".
                  const away = awayOn(d);
                  // Closed days (salon shut, or this person's day off) are
                  // shown greyed out with "Closed", like the owner's calendar.
                  const closed = !away && isClosedDay(d);
                  const unavailable = away || closed;
                  return (
                    <button
                      key={d}
                      type="button"
                      disabled={unavailable}
                      aria-label={closed ? `${formatLongDate(locale, date)} - ${t("modal.closed")}` : undefined}
                      onClick={() => {
                        autoSeek.current = false;
                        setSelectedDate(d);
                      }}
                      title={away ? t("modal.awayTitle", { name: staff.name.split(" ")[0] }) : undefined}
                      className={`flex-shrink-0 w-16 py-2 rounded-xl border text-center transition ${
                        unavailable
                          ? "border-gray-100 bg-gray-50 text-gray-300 cursor-not-allowed"
                          : active
                          ? "bg-accent text-black border-accent shadow-sm"
                          : "border-gray-200 hover:border-accent/50"
                      }`}
                    >
                      <div className="text-xs font-bold uppercase opacity-80">{t(WEEKDAY_KEYS[date.getDay()])}</div>
                      <div className="text-lg font-bold leading-tight">{format(date, "d")}</div>
                      <div className="text-xs opacity-80">{away ? t("modal.away") : closed ? t("modal.closed") : t(MONTH_KEYS[date.getMonth()])}</div>
                    </button>
                  );
                })}
              </div>

              <p className="text-sm font-semibold text-gray-700 mb-3 uppercase tracking-wider">
                {t("modal.availableSlots")}
              </p>

              {error && (
                <div className="bg-red-50 text-red-600 p-3 rounded-xl text-xs font-semibold mb-4">{error}</div>
              )}
              {slotsError && !loadingSlots && (
                <div className="bg-red-50 text-red-600 p-3 rounded-xl text-xs font-semibold mb-4 flex items-center justify-between gap-3">
                  <span>{slotsError}</span>
                  <button
                    onClick={() => setSlotsReloadKey((k) => k + 1)}
                    className="flex-shrink-0 font-bold underline underline-offset-2"
                  >
                    {t("action.retry")}
                  </button>
                </div>
              )}

              {!loadingSlots && !slotsError && slots.some((time) => discountForTime(time)) && (
                <p className="mb-3 flex items-center gap-1.5 rounded-xl bg-accent/10 px-3 py-2 text-xs font-semibold text-accent-ink">
                  <Zap size={12} aria-hidden="true" /> {t("modal.quietTimeHint")}
                </p>
              )}

              {loadingSlots ? (
                <div className="flex justify-center py-8 text-gray-500">
                  <Loader2 size={24} className="animate-spin" />
                </div>
              ) : slotsError ? null : awayOn(selectedDate) ? (
                // Not "fully booked" - nobody is there. Offering a waitlist for
                // a day someone is on holiday would be a promise we can't keep.
                <div className="py-6 text-center">
                  <p className="text-sm font-semibold text-gray-700">
                    {t("modal.awayOnDate", { name: staff.name.split(" ")[0] })}
                  </p>
                  <p className="mt-1 text-sm text-gray-500">{t("modal.awayPickAnother")}</p>
                </div>
              ) : isClosedDay(selectedDate) ? (
                <div className="py-6 text-center">
                  <p className="text-sm font-semibold text-gray-700">{t("modal.closedOnDate")}</p>
                  <p className="mt-1 text-sm text-gray-500">{t("modal.awayPickAnother")}</p>
                </div>
              ) : slots.length === 0 ? (
                <div className="py-6 text-center">
                  <p className="text-sm text-gray-500 mb-3">
                    {t("modal.noSlots")}
                  </p>
                  {isLoggedIn && (
                    waitlistStatus === "joined" ? (
                      <p className="text-sm font-semibold text-green-600">{t("modal.waitlistJoined")}</p>
                    ) : (
                      <button
                        onClick={handleJoinWaitlist}
                        disabled={waitlistStatus === "joining"}
                        className="inline-flex items-center gap-2 text-sm font-semibold text-accent-ink border border-accent/30 bg-accent/5 px-4 py-2 rounded transition disabled:opacity-50 btn-hover"
                      >
                        {waitlistStatus === "joining" && <Loader2 size={14} className="animate-spin" />}
                        {t("modal.joinWaitlist")}
                      </button>
                    )
                  )}
                  {waitlistStatus === "error" && (
                    <p className="text-xs text-red-500 mt-2">{t("modal.waitlistError")}</p>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {slots.map((time) => {
                    const discount = discountForTime(time);
                    return (
                      <button
                        key={time}
                        onClick={() => {
                          setSelectedTime(time);
                          trackSlotSelected({ businessId, serviceId: service.id, date: selectedDate, time });
                        }}
                        className={`relative min-h-[44px] py-2.5 border rounded-xl font-semibold text-sm transition ${
                          selectedTime === time
                            ? "bg-accent text-black border-accent shadow-sm"
                            : "border-gray-200 hover:border-accent hover:bg-accent/5"
                        }`}
                      >
                        {formatTime(locale, time)}
                        {discount && (
                          <span className={`block text-xs font-bold leading-tight ${selectedTime === time ? "text-black" : "text-accent-ink"}`}>
                            {money(Number(applyPercentOff(service.price, discount.discountPercent)))}
                          </span>
                        )}
                        {discount && (
                          <span aria-label={`-${discount.discountPercent}%`} className="absolute -top-2 -right-2 flex items-center gap-0.5 text-xs font-bold uppercase text-accent bg-black px-1.5 py-0.5 rounded shadow-sm">
                            <Zap size={8} /> -{discount.discountPercent}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            </div>

            <div className="px-4 py-3 sm:p-6 border-t border-gray-100 bg-gray-50 shrink-0">
              {isLoggedIn ? (
                <div className="space-y-2">
                  {showPromo || promoCode ? (
                  <div className="space-y-1">
                    <div className="flex gap-2">
                      <input
                        value={promoCode}
                        onChange={(event) => setPromoCode(event.target.value.toUpperCase())}
                        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void applyPromo(); } }}
                        aria-label={t("modal.promoPlaceholder")}
                        aria-describedby="booking-promo-result"
                        placeholder={t("modal.promoPlaceholder")}
                        className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-mono uppercase focus:border-accent focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void applyPromo()}
                        disabled={!promoCode.trim() || promoPreview.state === "checking"}
                        className="btn-outline min-h-[44px] shrink-0 px-4 text-sm disabled:opacity-50"
                      >
                        {promoPreview.state === "checking" ? t("modal.promoChecking") : t("modal.promoApply")}
                      </button>
                    </div>
                    <p id="booking-promo-result" role="status" aria-live="polite" className={`text-xs font-semibold ${promoPreview.state === "error" ? "text-red-700" : "text-green-800"}`}>
                      {promoPreview.state === "ok"
                        ? t("modal.promoApplied", {
                            code: promoPreview.code,
                            price: formatMoney(promoPreview.priceMinor, promoPreview.currency),
                            was: formatMoney(promoPreview.originalMinor, promoPreview.currency),
                          })
                        : promoPreview.state === "error"
                          ? promoPreview.message
                          : ""}
                    </p>
                  </div>
                  ) : (
                    <button type="button" onClick={() => setShowPromo(true)} className="inline-flex min-h-11 items-center text-xs font-semibold text-gray-600 underline underline-offset-4">{t("modal.haveCode")}</button>
                  )}
                  {offersChoice && (
                    <fieldset className="space-y-2">
                      <legend className="mb-1 text-sm font-semibold text-gray-800">{t("modal.payChoice.legend")}</legend>
                      {(["full", "salon"] as const).map((option) => (
                        <label
                          key={option}
                          className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                            payChoice === option ? "border-accent bg-accent/10 text-black" : "border-gray-200 bg-white text-gray-700"
                          }`}
                        >
                          <input
                            type="radio"
                            name="pay-choice"
                            value={option}
                            checked={payChoice === option}
                            onChange={() => setPayChoice(option)}
                            className="h-4 w-4 accent-black"
                          />
                          {t(option === "full" ? "modal.payChoice.card" : "modal.payChoice.salon")}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  <button
                    onClick={handleConfirm}
                    disabled={!selectedTime || submitting}
                    className="btn-rose w-full disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitting && <Loader2 size={18} className="animate-spin" />}
                    {selectedTime
                      ? t("modal.confirmAt", {
                          date: formatDayLabel(locale, new Date(selectedDate + "T12:00:00")),
                          time: formatTime(locale, selectedTime),
                        })
                      : t("modal.selectSlot")}
                  </button>
                  {/* Click-wrap mandate: confirming = accepting the salon's
                      cancellation policy. The server stamps policy_agreed_at
                      from the policyAgreed flag, and no off-session no-show
                      fee is ever charged without it. */}
                  {noticeLine && <p className="text-xs font-semibold leading-tight text-gray-700" data-booking-notice>{noticeLine}</p>}
                  <p className="text-xs leading-tight text-gray-500">
                    {t("modal.policyConsent")}
                    {depositApplies ? ` ${t("modal.policyConsentDeposit")}` : ""}
                  </p>
                  {customPolicy && customPolicy !== noticeLine && (
                    <details className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
                      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-gray-800">{t("modal.readPolicy")}</summary>
                      <p className="mt-1 whitespace-pre-line break-words">{customPolicy}</p>
                    </details>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <Link target={channel === "widget" ? "_top" : undefined} href={`/customer?mode=register&redirect=${encodeURIComponent(bookingReturnHref)}`} className="btn-rose w-full">
                    {t("modal.createAccount")}
                  </Link>
                  <Link target={channel === "widget" ? "_top" : undefined} href={`/customer?redirect=${encodeURIComponent(bookingReturnHref)}`} className="block text-center text-sm font-semibold text-gray-600 underline underline-offset-4">
                    {t("modal.alreadyHaveAccount")}
                  </Link>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
