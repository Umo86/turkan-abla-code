"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useModalDialog } from "@/hooks/useModalDialog";
import { venueDays } from "@/lib/londonTime";
import { timezoneForCountry } from "@/lib/markets";
import Link from "next/link";
import { Calendar, Clock, MapPin, X, Loader2, CalendarDays } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import {
  ApiError,
  Booking,
  BookingStatus,
  ACTIVE_STATUSES,
  bookingMinor,
  fetchBookingsForCustomer,
  fetchSlotsForBusinessDay,
  getAvailableSlots,
  updateBookingStatus,
  rescheduleBooking,
  DayHours,
} from "@/lib/bookings";
import { useLocale, useT } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { mergeMessages } from "@/lib/i18n/t";
import { intlLocale, type Locale } from "@/lib/i18n/config";
import { formatMoney, formatShortDate, formatTime } from "@/lib/i18n/format";
import { insideNoticePeriod, noticePeriodAmount } from "@/lib/bookingRules";
import { commonMessages } from "@/lib/i18n/messages/common";
import { customerMessages } from "@/lib/i18n/messages/customer";
// The status.* labels are owned by the booking namespace - the booking flow, the
// business diary and this list all show the same five words, so they are defined
// once there rather than copied into every namespace that renders a badge.
import { bookingMessages, type BookingStatusLabelKey } from "@/lib/i18n/messages/booking";

const messages = mergeMessages(mergeMessages(commonMessages, customerMessages), bookingMessages);

const STATUS_BADGES: Record<BookingStatus, string> = {
  booked: "bg-blue-50 text-blue-600 border-blue-100",
  confirmed: "bg-green-50 text-green-600 border-green-100",
  completed: "bg-gray-100 text-gray-500 border-gray-200",
  cancelled: "bg-red-50 text-red-500 border-red-100",
  no_show: "bg-amber-50 text-amber-600 border-amber-100",
};

/**
 * The status VALUE stays English - it is written to and compared in the
 * database. Only this key map decides what the badge reads.
 */
const STATUS_LABEL_KEYS: Record<BookingStatus, BookingStatusLabelKey> = {
  booked: "status.booked",
  confirmed: "status.confirmed",
  completed: "status.completed",
  cancelled: "status.cancelled",
  no_show: "status.no_show",
};

/** Display-only weekday/day/month parts for the date strip. Never a lookup key. */
function datePart(locale: Locale, date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(intlLocale(locale), options).format(date);
}

// Customer "My Bookings" tab: real bookings from the top-level collection,
// with cancel and reschedule (re-runs the availability engine).
export default function MyBookings({ customerId }: { customerId: string }) {
  const { celebrate } = useDelight();
  const { locale } = useLocale();
  const t = useT(messages);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState<Booking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  // The business's notice period for the booking in the cancel dialog, so a
  // late cancel is explained before the customer confirms (r56 R4). null
  // while it loads; 0 when unknown (the server still enforces the rule).
  const [cancelNoticeDays, setCancelNoticeDays] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  // A failed read must not look like "you have no bookings".
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setBookings(await fetchBookingsForCustomer(customerId));
      setLoadFailed(false);
    } catch (err) {
      console.error("Failed to load bookings:", err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    load();
  }, [load]);

  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Soonest first / most recent first (QA L1: 9 Dec was listed above 1 Dec).
  const upcoming = bookings.filter((b) => now !== null && b.start >= now && ACTIVE_STATUSES.includes(b.status)).sort((a, b) => a.start - b.start);
  const past = bookings.filter((b) => now !== null && !(b.start >= now && ACTIVE_STATUSES.includes(b.status))).sort((a, b) => b.start - a.start);

  // Styled in-app confirmation, not window.confirm(): native dialogs clash
  // with the design and are suppressed inside embedded webviews, where the
  // Cancel button would silently do nothing.
  const performCancel = async (booking: Booking) => {
    setBusyId(booking.id);
    setActionError("");
    try {
      const outcome = await updateBookingStatus(booking, "cancelled", "Cancelled by customer");
      setCancelTarget(null);
      // Paid with keys the business has since removed: the business refunds.
      setActionNotice(outcome.refundPending ? outcome.notice : "");
      // A cancellation is confirmed kindly and plainly - never celebrated.
      celebrate("booking_cancelled");
      await load();
    } catch (err: unknown) {
      setCancelTarget(null);
      setActionError(err instanceof ApiError && err.message ? err.message : t("bookings.cancelFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const cancelOpenedFor = useRef<string | null>(null);
  const openCancel = async (booking: Booking) => {
    cancelOpenedFor.current = booking.id;
    setCancelNoticeDays(null);
    setCancelTarget(booking);
    let days = 0;
    try {
      const response = await fetch(`/api/businesses?id=${encodeURIComponent(booking.businessId)}`, { signal: AbortSignal.timeout(8000) });
      const payload = response.ok ? await response.json() : null;
      days = Math.max(0, Number(payload?.business?.noticeDays) || 0);
    } catch {
      days = 0;
    }
    if (cancelOpenedFor.current === booking.id) setCancelNoticeDays(days);
  };

  // An unpaid deposit hold ("pending") is released by the server with no
  // notice period, so it is never "too late" to back out of one.
  const cancelTooLate =
    cancelTarget !== null &&
    cancelTarget.paymentStatus !== "pending" &&
    cancelNoticeDays !== null &&
    insideNoticePeriod(cancelNoticeDays, cancelTarget.start);
  const cancelNotice = noticePeriodAmount(cancelNoticeDays ?? 0);

  const renderCard = (b: Booking, isUpcoming: boolean) => (
    <div key={b.id} className="p-5 border rounded-2xl flex items-center justify-between gap-4 flex-wrap text-left">
      <div>
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <p className="font-bold text-gray-900">{b.serviceName}</p>
          <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded border ${STATUS_BADGES[b.status]}`}>
            {t(STATUS_LABEL_KEYS[b.status])}
          </span>
        </div>
        <p className="text-sm text-gray-500 flex items-center gap-1.5">
          <MapPin size={13} /> {t("bookings.withStaff", { business: b.businessName, staff: b.staffName })}
        </p>
        <p className="text-sm text-gray-700 font-semibold mt-1 flex items-center gap-1.5">
          <Clock size={13} /> {t("bookings.when", { date: formatShortDate(locale, new Date(b.start)), time: formatTime(locale, b.time) })} &middot; {formatMoney(bookingMinor(b), b.currency)}
        </p>
      </div>
      {isUpcoming && (
        <div className="flex items-center gap-2">
          <button
            onClick={() => setRescheduling(b)}
            disabled={busyId === b.id}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-gray-200 text-sm font-bold transition disabled:opacity-50 btn-hover"
          >
            {t("bookings.reschedule")}
          </button>
          <button
            onClick={() => void openCancel(b)}
            disabled={busyId === b.id}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-red-200 text-red-600 text-sm font-bold hover:bg-red-50 transition disabled:opacity-50 flex items-center gap-1.5"
          >
            {busyId === b.id ? <Loader2 size={14} className="animate-spin" /> : null} {t("bookings.cancelBooking")}
          </button>
        </div>
      )}
    </div>
  );

  if (loading) {
    return (
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 min-h-[400px] flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-gray-300" />
      </div>
    );
  }

  return (
    <div className="bg-white p-4 sm:p-8 rounded-3xl shadow-sm border border-gray-100 min-h-[400px]">
      {actionError && (
        <p role="alert" className="mb-6 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          {actionError}
        </p>
      )}
      {actionNotice && (
        <p role="status" className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          {actionNotice}
        </p>
      )}
      {loadFailed && bookings.length === 0 ? (
        <div role="alert" className="flex flex-col items-center justify-center text-center py-16">
          <p className="mb-6 text-gray-600">{t("state.error")}</p>
          <button type="button" onClick={() => { setLoading(true); setLoadFailed(false); void load(); }} className="min-h-[44px] rounded-xl border border-gray-200 px-6 font-bold btn-hover">
            {t("action.retry")}
          </button>
        </div>
      ) : bookings.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center py-16">
          <div className="w-20 h-20 bg-cream text-accent-ink rounded-full flex items-center justify-center mb-6">
            <Calendar size={40} />
          </div>
          {/* This empty state fires when there are NO bookings at all, so the
              heading no longer says "No upcoming appointments" while the body
              says the customer has never booked anything. */}
          <h3 className="text-2xl font-bold font-playfair mb-2">{t("bookings.empty.title")}</h3>
          <p className="text-gray-500 mb-8 max-w-md">{t("bookings.empty.body")}</p>
          <Link href="/discover" className="btn-rose">
            {t("bookings.empty.cta")}
          </Link>
        </div>
      ) : (
        <div className="space-y-8">
          <div>
            <h3 className="font-bold text-lg mb-4">{t("bookings.upcoming")}</h3>
            {upcoming.length === 0 ? (
              <p className="text-sm text-gray-500">{t("bookings.nothingUpcoming")}</p>
            ) : (
              <div className="space-y-4">{upcoming.map((b) => renderCard(b, true))}</div>
            )}
          </div>
          {past.length > 0 && (
            <div>
              <h3 className="font-bold text-lg mb-4">{t("bookings.pastAndCancelled")}</h3>
              <div className="space-y-4">{past.map((b) => renderCard(b, false))}</div>
            </div>
          )}
        </div>
      )}

      {rescheduling && (
        <RescheduleModal
          booking={rescheduling}
          onClose={() => setRescheduling(null)}
          onDone={async () => {
            setRescheduling(null);
            celebrate("booking_rescheduled");
            await load();
          }}
        />
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title={cancelTooLate ? t("bookings.cancelDialog.tooLateTitle") : t("bookings.cancelDialog.title")}
        message={
          !cancelTarget
            ? ""
            : cancelTooLate
              ? t(cancelNotice.unit === "hours" ? "bookings.cancelDialog.tooLateHours" : "bookings.cancelDialog.tooLate", { count: cancelNotice.count, business: cancelTarget.businessName })
              : t("bookings.cancelDialog.message", {
                  service: cancelTarget.serviceName,
                  date: formatShortDate(locale, new Date(cancelTarget.start)),
                  time: formatTime(locale, cancelTarget.time),
                })
        }
        confirmLabel={t("bookings.cancelDialog.confirm")}
        cancelLabel={cancelTooLate ? t("bookings.cancelDialog.close") : t("bookings.cancelDialog.keep")}
        hideConfirm={cancelTooLate}
        // The confirm waits for the notice period, so a late cancel is never
        // sent before the warning can show.
        busy={cancelTarget !== null && (busyId === cancelTarget.id || cancelNoticeDays === null)}
        onConfirm={() => cancelTarget && void performCancel(cancelTarget)}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}

export function RescheduleModal({
  booking,
  onClose,
  onDone,
}: {
  booking: Booking;
  onClose: () => void;
  onDone: (date: string, time: string) => void;
}) {
  const { locale } = useLocale();
  const t = useT(messages);
  // A real dialog (r54 E9): announced, labelled, focus kept inside, Esc closes.
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  useModalDialog(dialogRef, onClose);
  const [timeZone, setTimeZone] = useState("Europe/London");
  const days = useMemo(() => venueDays(timeZone, 14), [timeZone]);
  const [selectedDate, setSelectedDate] = useState(days[0]);
  // Same first-impression rule as BookingModal: never open onto a closed or
  // fully-booked day - step forward to the first day with a free slot until
  // the user picks a date themselves.
  const autoSeek = useRef(true);
  const [slots, setSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [hoursData, setHoursData] = useState<{ business?: DayHours[]; staff?: DayHours[]; timeOff?: Parameters<typeof getAvailableSlots>[0]["timeOff"]; leadTimeHours?: number } | null>(null);
  // Too late to move under the business's notice period: said up front,
  // before any date is picked (QA M4). The server enforces the same rule.
  const [noticeDays, setNoticeDays] = useState(0);
  const [nowMs] = useState(() => Date.now());
  const tooLateToMove = noticeDays > 0 && booking.start - nowMs < noticeDays * 24 * 60 * 60 * 1000;

  const [hoursReloadKey, setHoursReloadKey] = useState(0);

  // Load the filtered public business/staff schedule without exposing user
  // documents. A failure here must surface as an error, never as an empty
  // hoursData - empty hours make every day render as "No free slots", which
  // turns an outage into "fully booked".
  useEffect(() => {
    const loadHours = async () => {
      try {
        const response = await fetch(`/api/businesses?id=${encodeURIComponent(booking.businessId)}`);
        if (!response.ok) throw new Error("Business hours unavailable.");
        const { business } = await response.json();
        setNoticeDays(Math.max(0, Number(business.noticeDays) || 0));
        const staff = business.staff?.find((member: { id: string }) => member.id === booking.staffId);
        // The service's minimum notice also binds a customer's move (the
        // server refuses a slot inside it), so the picker hides those slots.
        const bookedService = (Array.isArray(business.staff) ? business.staff : [])
          .flatMap((member: { services?: { id?: string; leadTimeHours?: number }[] }) => member.services || [])
          .find((service: { id?: string }) => booking.serviceId && String(service.id) === booking.serviceId);
        const zone = timezoneForCountry(business.country);
        setTimeZone(zone);
        if (autoSeek.current) setSelectedDate(venueDays(zone, 1)[0]);
        setHoursData({
          timeOff: staff?.timeOff,
          business: business.hours as DayHours[] | undefined,
          staff: staff?.hours as DayHours[] | undefined,
          leadTimeHours: Number(bookedService?.leadTimeHours) || 0,
        });
      } catch (err) {
        console.error("Failed to load hours:", err);
        setError(t("reschedule.loadFailed"));
        setLoadingSlots(false);
      }
    };
    loadHours();
  }, [booking.businessId, booking.serviceId, booking.staffId, hoursReloadKey, t]);

  useEffect(() => {
    if (!hoursData) return;
    let cancelled = false;
    let advancing = false;
    const loadSlots = async () => {
      setLoadingSlots(true);
      setSelectedTime(null);
      setError("");
      try {
        const dayBookings = await fetchSlotsForBusinessDay(booking.businessId, selectedDate);
        if (cancelled) return;
        const availableSlots = getAvailableSlots({
          timeZone, timeOff: hoursData.timeOff,
          businessHours: hoursData.business,
          staffHours: hoursData.staff,
          dayBookings: dayBookings.filter((b) => b.id !== booking.id),
          staffId: booking.staffId,
          durationMins: booking.durationMins,
          dateStr: selectedDate,
          leadTimeHours: hoursData.leadTimeHours,
        });
        if (availableSlots.length === 0 && autoSeek.current) {
          const nextIndex = days.indexOf(selectedDate) + 1;
          if (nextIndex > 0 && nextIndex < days.length) {
            advancing = true;
            setSelectedDate(days[nextIndex]);
            return;
          }
          autoSeek.current = false;
          if (selectedDate !== days[0]) {
            advancing = true;
            setSelectedDate(days[0]);
            return;
          }
        }
        autoSeek.current = false;
        setSlots(availableSlots);
      } catch (err) {
        console.error("Failed to load availability:", err);
        if (!cancelled) {
          autoSeek.current = false;
          setError(t("reschedule.loadFailed"));
        }
      } finally {
        if (!cancelled && !advancing) setLoadingSlots(false);
      }
    };
    loadSlots();
    return () => {
      cancelled = true;
    };
  }, [days, hoursData, selectedDate, booking, t, timeZone]);

  const handleConfirm = async () => {
    if (!selectedTime) return;
    setSubmitting(true);
    setError("");
    try {
      await rescheduleBooking(booking, selectedDate, selectedTime);
      onDone(selectedDate, selectedTime);
    } catch (err: any) {
      setError(err instanceof ApiError && err.message ? err.message : t("reschedule.failed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        tabIndex={-1}
        data-reschedule-dialog
        className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl max-h-[90vh] flex flex-col outline-none"
      >
        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50">
          <div>
            <h3 id={titleId} className="text-xl font-bold font-playfair">{t("reschedule.title")}</h3>
            <p id={subtitleId} className="text-xs text-gray-500 mt-0.5">
              {t("reschedule.subtitle", {
                service: booking.serviceName,
                staff: booking.staffName,
                business: booking.businessName,
              })}
            </p>
          </div>
          <button onClick={onClose} aria-label={t("action.close")} className="p-3 rounded transition text-gray-500 btn-hover">
            <X size={20} />
          </button>
        </div>

        {tooLateToMove ? (
          <div className="p-6">
            <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">
              {noticePeriodAmount(noticeDays).unit === "hours"
                ? t("reschedule.tooLateHours", { count: noticePeriodAmount(noticeDays).count, business: booking.businessName })
                : t("reschedule.tooLate", { count: noticeDays, business: booking.businessName })}
            </p>
            <button type="button" onClick={onClose} className="mt-4 min-h-11 w-full rounded-xl bg-black px-4 py-3 text-sm font-bold text-white btn-hover">{t("action.close")}</button>
          </div>
        ) : (
        <>
        <div className="p-6 overflow-y-auto flex-1">
          <p className="text-sm font-semibold text-gray-700 mb-3 uppercase tracking-wider flex items-center gap-2">
            <CalendarDays size={16} /> {t("reschedule.pickDate")}
          </p>
          <div className="flex gap-2 overflow-x-auto pb-3 mb-5">
            {days.map((d) => {
              const date = new Date(d + "T12:00:00");
              const active = d === selectedDate;
              return (
                <button
                  key={d}
                  onClick={() => {
                    autoSeek.current = false;
                    setSelectedDate(d);
                  }}
                  className={`flex-shrink-0 w-16 py-2 rounded-xl border text-center transition ${
                    active ? "bg-rose text-white border-accent shadow-sm" : "border-gray-200 hover:border-accent/50"
                  }`}
                >
                  <div className="text-xs font-bold uppercase opacity-80">{datePart(locale, date, { weekday: "short" })}</div>
                  <div className="text-lg font-bold leading-tight">{datePart(locale, date, { day: "numeric" })}</div>
                  <div className="text-xs opacity-80">{datePart(locale, date, { month: "short" })}</div>
                </button>
              );
            })}
          </div>

          {error && (
            <div className="bg-red-50 text-red-600 p-3 rounded-xl text-xs font-semibold mb-4 flex items-center justify-between gap-3">
              <span>{error}</span>
              {!hoursData && (
                <button
                  onClick={() => {
                    setError("");
                    setLoadingSlots(true);
                    setHoursReloadKey((k) => k + 1);
                  }}
                  className="flex-shrink-0 font-bold underline underline-offset-2"
                >
                  {t("action.retry")}
                </button>
              )}
            </div>
          )}

          {loadingSlots ? (
            <div className="flex justify-center py-8 text-gray-500">
              <Loader2 size={24} className="animate-spin" />
            </div>
          ) : error && slots.length === 0 ? null : slots.length === 0 ? (
            <p className="text-sm text-gray-500 py-6 text-center">{t("reschedule.noSlots")}</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {slots.map((time) => (
                <button
                  key={time}
                  onClick={() => setSelectedTime(time)}
                  className={`min-h-[44px] py-2.5 border rounded-xl font-semibold text-sm transition ${
                    selectedTime === time
                      ? "bg-rose text-white border-accent shadow-sm"
                      : "border-gray-200 hover:border-accent hover:bg-rose-dark/5"
                  }`}
                >
                  {formatTime(locale, time)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-6 border-t border-gray-100 bg-gray-50">
          <button
            onClick={handleConfirm}
            disabled={!selectedTime || submitting}
            className="w-full bg-rose text-white py-4 rounded-xl font-bold transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 btn-hover"
          >
            {submitting && <Loader2 size={18} className="animate-spin" />}
            {selectedTime
              ? t("reschedule.moveTo", {
                  date: formatShortDate(locale, new Date(selectedDate + "T12:00:00")),
                  time: formatTime(locale, selectedTime),
                })
              : t("reschedule.selectTime")}
          </button>
        </div>
        </>
        )}
      </div>
    </div>
  );
}
