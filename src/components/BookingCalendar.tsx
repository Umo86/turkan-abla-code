"use client";
import { timezoneForCountry } from "@/lib/markets";

import { useState, useEffect, useMemo } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { outcomeAllowedNow } from "@/lib/bookingRules";
import {
  format, addMonths, subMonths, startOfMonth, endOfMonth, eachDayOfInterval,
  isSameMonth, isSameDay, startOfWeek, endOfWeek, addWeeks, subWeeks, addDays, subDays
} from "date-fns";
import { ChevronLeft, ChevronRight, Clock, Plus, X, Trash2, CheckCircle2, UserX, Ban, Loader2 } from "lucide-react";
import { useEmailVerification } from "@/hooks/useEmailVerification";
import { useBusinessContext } from "@/context/BusinessContext";
import { useLocale, useT } from "@/context/LocaleContext";
import { bookingMessages, type BookingStatusLabelKey } from "@/lib/i18n/messages/booking";
import { commonMessages } from "@/lib/i18n/messages/common";
import { mergeMessages } from "@/lib/i18n/t";
import { formatLongDate, formatMonthYear, formatDayLabel, formatMoney, formatTime } from "@/lib/i18n/format";
import { getSupabaseUser } from "@/lib/supabaseAuth";
import { calendarGridRange, dayNameFor } from "@/lib/availability";
import { startPolling } from "@/lib/polling";
import { manualBookingStaffOptions } from "@/lib/manualBookingStaff";
import {
  Booking,
  BookingStatus,
  ACTIVE_STATUSES,
  createBooking,
  fetchBookingsForStaff,
  subscribeBusinessBookings,
  updateBookingStatus,
  updateBookingDetails,
  deleteBooking,
  slotStartMillis,
} from "@/lib/bookings";

const messages = mergeMessages(commonMessages, bookingMessages);

// UK bank holidays for England and Wales. The date is a yyyy-MM-dd storage key
// matched against format(day, "yyyy-MM-dd"); only the NAME is translated, via
// the holiday.* keys in the booking dictionary.
//
// This list must be extended every year - once the last date here is in the
// past, no holiday badge appears at all. Currently covers 2026 and 2027.
const ukHolidays = [
  // 2026
  { date: "2026-01-01", nameKey: "holiday.newYear" },
  { date: "2026-04-03", nameKey: "holiday.goodFriday" },
  { date: "2026-04-06", nameKey: "holiday.easterMonday" },
  { date: "2026-05-04", nameKey: "holiday.earlyMay" },
  { date: "2026-05-25", nameKey: "holiday.spring" },
  { date: "2026-08-31", nameKey: "holiday.summer" },
  { date: "2026-12-25", nameKey: "holiday.christmas" },
  { date: "2026-12-28", nameKey: "holiday.boxingDaySubstitute" },
  // 2027
  { date: "2027-01-01", nameKey: "holiday.newYear" },
  { date: "2027-03-26", nameKey: "holiday.goodFriday" },
  { date: "2027-03-29", nameKey: "holiday.easterMonday" },
  { date: "2027-05-03", nameKey: "holiday.earlyMay" },
  { date: "2027-05-31", nameKey: "holiday.spring" },
  { date: "2027-08-30", nameKey: "holiday.summer" },
  { date: "2027-12-27", nameKey: "holiday.christmasSubstitute" },
  { date: "2027-12-28", nameKey: "holiday.boxingDaySubstitute" },
] as const;

// Display-only weekday headers, indexed by JS getDay(). The availability
// lookup uses format(day, "EEEE") against the English names stored in
// businessHours - it must never read from here.
const WEEKDAY_KEYS = [
  "weekday.short.sun",
  "weekday.short.mon",
  "weekday.short.tue",
  "weekday.short.wed",
  "weekday.short.thu",
  "weekday.short.fri",
  "weekday.short.sat",
] as const;

const MONTH_HEADER_KEYS = [
  "weekday.short.mon",
  "weekday.short.tue",
  "weekday.short.wed",
  "weekday.short.thu",
  "weekday.short.fri",
  "weekday.short.sat",
  "weekday.short.sun",
] as const;

interface OperatingHour {
  day: string;
  open: string;
  close: string;
  closed: boolean;
}

interface BookingCalendarProps {
  hours?: OperatingHour[];
  /**
   * "business" (default): the owner's calendar - live via realtime, full
   * add/edit/status controls. "staff": a staff member's own appointments -
   * loaded through GET /api/bookings (staff have no RLS read on bookings)
   * and strictly read-only; clicking a booking shows its details.
   */
  mode?: "business" | "staff";
}

const STATUS_STYLES: Record<BookingStatus, string> = {
  booked: "bg-rose text-white hover:bg-rose-dark",
  confirmed: "bg-emerald-700 text-white hover:bg-emerald-800",
  completed: "bg-gray-300 text-gray-700 hover:bg-gray-400",
  cancelled: "bg-red-100 text-red-500 line-through hover:bg-red-200",
  no_show: "bg-amber-200 text-amber-800 hover:bg-amber-300",
};

/** Stored status VALUES stay English; only these label keys are translated. */
const STATUS_LABEL_KEYS: Record<BookingStatus, BookingStatusLabelKey> = {
  booked: "status.booked",
  confirmed: "status.confirmed",
  completed: "status.completed",
  cancelled: "status.cancelled",
  no_show: "status.no_show",
};

export default function BookingCalendar({ hours, mode = "business" }: BookingCalendarProps) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [view, setView] = useState<"day" | "week" | "month">("week");
  // A 7-column week grid is unreadable on a phone: start on the day agenda there.
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) setView("day");
  }, []);
  const { isRestricted } = useEmailVerification();
  const { staff, clients, businessName, currency, country, services: catalogue } = useBusinessContext();
  const t = useT(messages);
  const { locale } = useLocale();
  const readOnly = mode === "staff";

  // Real bookings from the Supabase `bookings` table, live via realtime.
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [businessId, setBusinessId] = useState<string | null>(null);

  // Read-only booking details, shown when a staff member taps an appointment.
  const [viewingBooking, setViewingBooking] = useState<Booking | null>(null);
  // Bumped after every successful add/edit/status change/delete so the diary
  // reloads at once. Without it a new booking only appeared on the next 60s
  // poll, which looks like the save failed.
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    if (mode === "staff") {
      // No RLS read (and so no realtime) on bookings for staff - load through
      // the server and refresh on an interval instead.
      const load = async () => {
        try {
          const rows = await fetchBookingsForStaff();
          if (!cancelled) setBookings(rows);
        } catch (err) {
          console.error("Staff bookings load failed:", err);
        }
      };
      void load();
      // Visible + recently used only, so an idle tab lets the database sleep.
      const stop = startPolling(() => void load(), 60_000);
      return () => {
        cancelled = true;
        stop();
      };
    }

    (async () => {
      const user = await getSupabaseUser();
      const uid = user?.id;
      if (!uid || cancelled) return;
      setBusinessId(uid);
      unsubscribe = subscribeBusinessBookings(uid, setBookings);
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [mode, refreshNonce]);

  // Who the owner can book: themselves first (always - a pending invitee
  // alone used to be the only choice and the server refused it), then team
  // members whose seat is active. Services and prices come from the live
  // catalogue so an edited price shows without a reload. See
  // src/lib/manualBookingStaff.ts for the rules /api/bookings mirrors.
  const staffOptions = useMemo(
    () =>
      manualBookingStaffOptions({
        businessId,
        ownerName: t("calendar.staffMe"),
        team: (staff || []).map((s) => ({ id: String(s.id), name: s.name, status: s.status })),
        catalogue: catalogue || [],
      }),
    [staff, catalogue, businessId, t]
  );
  const serviceOptions = useMemo(() => {
    const names = new Set<string>();
    staffOptions.forEach((s) => s.services.forEach((svc) => names.add(svc.name)));
    return Array.from(names);
  }, [staffOptions]);

  // No saved hours: a neutral week with no made-up closed days (r54 E20 -
  // a hard-coded "Sunday closed, Saturday 10-15" week used to show here).
  const activeHoursConfig = hours || ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({ day, open: "09:00", close: "18:00", closed: false }));

  // Cancelled bookings free their slot and clutter the grid - hide them.
  const visibleBookings = useMemo(
    () => bookings.filter((b) => b.status !== "cancelled"),
    [bookings]
  );

  // The vertical grid covers the opening hours AND every booking in the
  // week on screen, so one outside hours (a late walk-in, or made before the
  // hours changed) can still be opened, moved or marked (r54 E11).
  // Malformed hours must never collapse the grid to nothing.
  const weekStartStr = format(startOfWeek(currentDate, { weekStartsOn: 1 }), "yyyy-MM-dd");
  const weekEndStr = format(endOfWeek(currentDate, { weekStartsOn: 1 }), "yyyy-MM-dd");
  const { minHour, maxHour } = calendarGridRange(
    activeHoursConfig,
    visibleBookings.filter((b) => b.dateStr >= weekStartStr && b.dateStr <= weekEndStr),
  );
  const hoursArray = Array.from({ length: maxHour - minHour }, (_, i) => i + minHour);

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"add" | "edit">("add");
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    client: "",
    phone: "",
    email: "",
    service: "",
    staffId: "",
    date: format(new Date(), 'yyyy-MM-dd'),
    time: "10:00",
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  // Round 5 (G4): a cancellation the owner must refund from Stripe.
  const [refundNotice, setRefundNotice] = useState("");

  // Esc closes whichever booking dialog is open.
  useEffect(() => {
    if (!modalOpen && !viewingBooking) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setModalOpen(false);
      setViewingBooking(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen, viewingBooking]);

  // Navigations
  const next = () => setCurrentDate(view === "month" ? addMonths(currentDate, 1) : view === "day" ? addDays(currentDate, 1) : addWeeks(currentDate, 1));
  const prev = () => setCurrentDate(view === "month" ? subMonths(currentDate, 1) : view === "day" ? subDays(currentDate, 1) : subWeeks(currentDate, 1));
  const today = () => setCurrentDate(new Date());

  // Check if a slot is out of operating hours. The reason comes back as a
  // dictionary key for a sentence-case CLAUSE, so it composes into
  // "Cannot schedule this appointment - the business is closed on this day."
  type SlotStatus =
    | { closed: false; reasonKey?: undefined }
    | { closed: true; reasonKey: "calendar.reason.businessClosed" | "calendar.reason.outsideHours" };

  const checkSlotStatus = (dateStr: string, hourNum: number): SlotStatus => {
    // English weekday names, matching businessHours. new Date("YYYY-MM-DD")
    // parses as UTC midnight and format() then reads it in LOCAL time, so for
    // any browser west of UTC every day was checked against the previous
    // weekday's hours. dayNameFor does pure calendar arithmetic instead.
    const dayOfWeekName = dayNameFor(dateStr);
    const dayConfig = activeHoursConfig.find(h => h.day === dayOfWeekName);

    if (!dayConfig || dayConfig.closed) {
      return { closed: true, reasonKey: "calendar.reason.businessClosed" };
    }

    const openHour = parseInt(dayConfig.open.split(":")[0]);
    const closeHour = parseInt(dayConfig.close.split(":")[0]);

    if (hourNum < openHour || hourNum >= closeHour) {
      return { closed: true, reasonKey: "calendar.reason.outsideHours" };
    }

    return { closed: false };
  };

  const selectedStaff = staffOptions.find((s) => s.id === formData.staffId);
  const selectedServiceDetails = selectedStaff?.services.find((svc) => svc.name === formData.service);

  // Modal actions
  const openAddModal = (dateStr?: string, timeStr?: string) => {
    setModalMode("add");
    setEditingBooking(null);
    setValidationError(null);
    setFormData({
      client: "",
      phone: "",
      email: "",
      service: serviceOptions[0] || "",
      staffId: staffOptions[0]?.id || "",
      date: dateStr || format(new Date(), 'yyyy-MM-dd'),
      time: timeStr || "10:00",
    });
    setModalOpen(true);
  };

  const openEditModal = (booking: Booking, e: React.MouseEvent) => {
    e.stopPropagation(); // Avoid double triggering click handlers on parent cells
    if (readOnly) {
      setViewingBooking(booking);
      return;
    }
    setModalMode("edit");
    setEditingBooking(booking);
    setValidationError(null);
    setFormData({
      client: booking.customerName,
      phone: booking.customerPhone || "",
      email: booking.customerEmail || "",
      service: booking.serviceName,
      staffId: booking.staffId,
      date: booking.dateStr,
      time: booking.time,
    });
    setModalOpen(true);
  };

  const durationForForm = () =>
    selectedServiceDetails?.duration || editingBooking?.durationMins || 60;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.client.trim() || !businessId) return;

    if (isRestricted) {
      setValidationError(t("calendar.error.restricted"));
      return;
    }

    // Validate if the selected time falls within operating hours
    const hourNum = parseInt(formData.time.split(":")[0]);
    const status = checkSlotStatus(formData.date, hourNum);

    if (status.closed) {
      setValidationError(t("calendar.error.cannotSchedule", { reason: t(status.reasonKey) }));
      return;
    }

    // Check staff availability (duration-aware overlap against live bookings)
    const start = slotStartMillis(formData.date, formData.time, timezoneForCountry(country));
    const end = start + durationForForm() * 60 * 1000;
    const staffName = selectedStaff?.name || editingBooking?.staffName || "Staff";
    const isConflict = bookings.some(b =>
      b.id !== editingBooking?.id &&
      b.staffId === formData.staffId &&
      ACTIVE_STATUSES.includes(b.status) &&
      start < b.end && b.start < end
    );

    if (isConflict) {
      setValidationError(t("calendar.error.staffUnavailable", { name: staffName }));
      return;
    }

    setSaving(true);
    try {
      if (modalMode === "add") {
        // Manual booking entered by the business = "direct" channel (walk-in/phone).
        await createBooking({
          businessId,
          businessName,
          customerId: "",
          customerName: formData.client.trim(),
          customerEmail: formData.email.trim(),
          customerPhone: formData.phone.trim(),
          staffId: formData.staffId,
          staffName,
          serviceId: selectedServiceDetails?.id,
          serviceName: formData.service,
          price: selectedServiceDetails?.price || 0,
          durationMins: durationForForm(),
          dateStr: formData.date,
          time: formData.time,
          status: "booked",
          channel: "direct",
        });
      } else if (editingBooking) {
        await updateBookingDetails(editingBooking, {
          customerName: formData.client.trim(),
          customerEmail: formData.email.trim(),
          customerPhone: formData.phone.trim(),
          staffId: formData.staffId,
          staffName,
          serviceId: selectedServiceDetails?.id,
          serviceName: formData.service,
          price: selectedServiceDetails?.price ?? editingBooking.price,
          durationMins: durationForForm(),
          dateStr: formData.date,
          time: formData.time,
          start,
          end,
        });
      }
      setModalOpen(false);
      setRefreshNonce((n) => n + 1);
    } catch (err: any) {
      setValidationError(err.message || t("calendar.error.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  // Completed, No-show and Cancel ask first (QA H3: they acted on one tap).
  const [pendingStatus, setPendingStatus] = useState<BookingStatus | null>(null);
  const askStatusChange = (newStatus: BookingStatus) => {
    if (newStatus === "confirmed") void handleStatusChange(newStatus);
    else setPendingStatus(newStatus);
  };
  // Completed / No-show only from the appointment's start time (same rule as
  // the server, outcomeAllowedNow).
  const outcomeTooEarly = Boolean(editingBooking && !outcomeAllowedNow("completed", editingBooking.start));

  const handleStatusChange = async (newStatus: BookingStatus) => {
    if (!editingBooking || !businessId) return;
    setPendingStatus(null);
    setSaving(true);
    try {
      // Client-record metrics (visits/cancels/no-shows/spend) update
      // server-side inside /api/bookings now - one path for calendar clicks
      // AND customer-side cancellations, idempotent per booking.
      const outcome = await updateBookingStatus(editingBooking, newStatus);
      // Round 5 (G4): the owner must refund this one from Stripe.
      setRefundNotice(outcome.refundPending ? outcome.notice : "");
      setModalOpen(false);
      setRefreshNonce((n) => n + 1);
    } catch (err: any) {
      setValidationError(err.message || t("calendar.error.statusFailed"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingBooking) return;
    setSaving(true);
    try {
      await deleteBooking(editingBooking.id);
      setModalOpen(false);
      setRefreshNonce((n) => n + 1);
    } catch (err: any) {
      setValidationError(err.message || t("calendar.error.deleteFailed"));
    } finally {
      setSaving(false);
    }
  };

  // Render Month View
  const renderMonthCells = () => {
    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart, { weekStartsOn: 1 });
    const endDate = endOfWeek(monthEnd, { weekStartsOn: 1 });

    const days = eachDayOfInterval({ start: startDate, end: endDate });

    return (
      <div className="min-w-[600px] flex flex-col h-full">
        <div className="grid grid-cols-7 gap-px bg-gray-200 rounded-xl overflow-hidden shadow-sm border border-gray-200 flex-1">
          {MONTH_HEADER_KEYS.map(key => (
            <div key={key} className="bg-gray-50 p-2 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">
              {t(key)}
            </div>
          ))}
          {days.map(day => {
            const dateStr = format(day, 'yyyy-MM-dd');
            const holiday = ukHolidays.find(h => h.date === dateStr);
            const holidayName = holiday ? t(holiday.nameKey) : "";
            const dayBookings = visibleBookings.filter(b => b.dateStr === dateStr);

            const dayOfWeekName = format(day, 'EEEE');
            const dayConfig = activeHoursConfig.find(h => h.day === dayOfWeekName);
            const isClosed = dayConfig ? dayConfig.closed : false;

            return (
              <div
                key={day.toString()}
                onClick={() => !readOnly && !isClosed && openAddModal(dateStr)}
                className={`min-h-[90px] p-2 transition cursor-pointer select-none
                  ${!isSameMonth(day, monthStart) ? 'opacity-40 bg-gray-50' : 'bg-white'}
                  ${isClosed ? 'bg-gray-50/70 cursor-not-allowed' : 'hover:bg-gray-50'}
                  ${isSameDay(day, new Date()) ? 'ring-2 ring-inset ring-accent bg-accent/5 z-10 relative' : ''}
                `}
              >
                <div className="flex justify-between items-start">
                  <span className={`text-sm font-medium ${isSameDay(day, new Date()) ? 'bg-rose text-white w-6 h-6 flex items-center justify-center rounded-full' : 'text-gray-700'}`}>
                    {format(day, 'd')}
                  </span>
                  {holiday ? (
                    <span className="text-xs font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded max-w-[50px] truncate" title={holidayName}>
                      {holidayName}
                    </span>
                  ) : isClosed ? (
                    <span className="text-xs font-semibold text-red-500 px-1 py-0.5 bg-red-50 rounded">
                      {t("calendar.closed")}
                    </span>
                  ) : null}
                </div>

                <div className="mt-2 space-y-1">
                  {dayBookings.slice(0, 3).map(b => (
                    <div
                      key={b.id}
                      onClick={(e) => openEditModal(b, e)}
                      className={`text-xs p-1 rounded truncate transition font-medium ${STATUS_STYLES[b.status]}`}
                    >
                      {formatTime(locale, b.time)} - {b.customerName}
                    </div>
                  ))}
                  {dayBookings.length > 3 && (
                    <div className="text-xs text-gray-500 font-medium pl-1">
                      {t("calendar.moreBookings", { count: dayBookings.length - 3 })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Render Day (agenda) View - the phone layout: a week strip to jump between
  // days, then that day's appointments as stacked cards.
  const renderDayAgenda = () => {
    const weekDays = eachDayOfInterval({
      start: startOfWeek(currentDate, { weekStartsOn: 1 }),
      end: endOfWeek(currentDate, { weekStartsOn: 1 }),
    });
    const dateStr = format(currentDate, 'yyyy-MM-dd');
    const dayBookings = visibleBookings
      .filter(b => b.dateStr === dateStr)
      .sort((a, b) => a.time.localeCompare(b.time));
    const holiday = ukHolidays.find(h => h.date === dateStr);
    const dayConfig = activeHoursConfig.find(h => h.day === format(currentDate, 'EEEE'));
    const isClosed = dayConfig ? dayConfig.closed : false;

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-7 gap-1">
          {weekDays.map(day => {
            const selected = isSameDay(day, currentDate);
            const count = visibleBookings.filter(b => b.dateStr === format(day, 'yyyy-MM-dd')).length;
            return (
              <button
                key={day.toString()}
                type="button"
                onClick={() => setCurrentDate(day)}
                aria-pressed={selected}
                className={`flex min-h-[56px] flex-col items-center justify-center rounded-xl border text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose ${
                  selected ? 'border-rose bg-rose text-white' : 'border-gray-200 bg-white text-gray-700'
                }`}
              >
                <span className="text-xs font-semibold uppercase">{t(WEEKDAY_KEYS[day.getDay()])}</span>
                <span className="text-base font-bold leading-tight">{format(day, 'd')}</span>
                <span className={`mt-0.5 h-1.5 w-1.5 rounded-full ${count > 0 ? (selected ? 'bg-white' : 'bg-rose') : 'bg-transparent'}`} />
              </button>
            );
          })}
        </div>

        <div className="card-soft p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h3 className="font-playfair text-lg font-bold text-gray-900">{formatLongDate(locale, currentDate)}</h3>
            {holiday && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-700">{t(holiday.nameKey)}</span>}
            {isClosed && <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-bold text-red-700">{t("calendar.closed")}</span>}
          </div>
          {dayBookings.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-gray-500">{t("calendar.agendaEmpty")}</p>
              {!readOnly && !isClosed && (
                <button type="button" onClick={() => openAddModal(dateStr)} className="btn-rose mt-4">
                  <Plus size={16} /> {t("calendar.agendaAdd")}
                </button>
              )}
            </div>
          ) : (
            <ul className="space-y-2">
              {dayBookings.map(b => (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={(e) => openEditModal(b, e)}
                    className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl p-3 text-left transition ${STATUS_STYLES[b.status]}`}
                  >
                    <span className="w-16 shrink-0 text-sm font-bold">{formatTime(locale, b.time)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{b.customerName}</span>
                      <span className="block truncate text-xs opacity-90">{b.serviceName}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  };

  // Render Week View
  const renderWeekCells = () => {
    const startDate = startOfWeek(currentDate, { weekStartsOn: 1 });
    const endDate = endOfWeek(currentDate, { weekStartsOn: 1 });
    const days = eachDayOfInterval({ start: startDate, end: endDate });

    return (
      <div className="min-w-[800px] bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex flex-col h-full">
        {/* Week Header */}
        <div className="grid grid-cols-8 border-b border-gray-200 bg-gray-50 sticky top-0 z-20">
          <div className="p-4 border-r border-gray-200 flex items-center justify-center text-gray-500">
            <Clock size={16} />
          </div>
          {days.map(day => {
            const dateStr = format(day, 'yyyy-MM-dd');
            const holiday = ukHolidays.find(h => h.date === dateStr);
            const holidayName = holiday ? t(holiday.nameKey) : "";
            const dayOfWeekName = format(day, 'EEEE');
            const dayConfig = activeHoursConfig.find(h => h.day === dayOfWeekName);
            const isClosed = dayConfig ? dayConfig.closed : false;

            return (
              <div key={day.toString()} className={`p-3 text-center border-r border-gray-200 last:border-r-0 relative
                ${isClosed ? 'bg-red-50/20' : isSameDay(day, new Date()) ? 'bg-accent/10' : ''}
              `}>
                <div className="text-xs font-medium text-gray-500 uppercase">{t(WEEKDAY_KEYS[day.getDay()])}</div>
                <div className={`text-lg font-medium mt-1 ${isSameDay(day, new Date()) ? 'text-accent-ink font-bold' : ''}`}>
                  {format(day, 'd')}
                </div>
                <div className="flex gap-1 justify-center mt-1">
                  {holiday && (
                    <span className="text-xs font-bold bg-amber-100 text-amber-700 px-1 rounded truncate max-w-full block mx-auto mt-1" title={holidayName}>
                      {holidayName}
                    </span>
                  )}
                  {isClosed && (
                    <span className="text-xs font-bold bg-red-100 text-red-700 px-1 rounded">
                      {t("calendar.closed")}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Time Grid */}
        <div className="flex-1 overflow-y-auto">
          {hoursArray.map(hour => {
            const timeStr = `${hour.toString().padStart(2, '0')}:00`;
            return (
              <div key={hour} className="grid grid-cols-8 border-b border-gray-100 last:border-0 min-h-[65px]">
                <div className="p-2 border-r border-gray-100 text-xs text-gray-500 text-center flex items-start justify-center font-medium">
                  {formatTime(locale, timeStr)}
                </div>
                {days.map(day => {
                  const dateStr = format(day, 'yyyy-MM-dd');
                  const slotStatus = checkSlotStatus(dateStr, hour);
                  const isSlotDisabled = slotStatus.closed;

                  const slotBookings = visibleBookings.filter(b => b.dateStr === dateStr && parseInt(b.time.split(":")[0]) === hour);

                  return (
                    <div
                      key={`${day.toString()}-${hour}`}
                      onClick={() => !readOnly && !isSlotDisabled && openAddModal(dateStr, timeStr)}
                      className={`border-r border-gray-100 last:border-0 p-1 relative transition min-h-[65px]
                        ${isSlotDisabled
                          ? 'bg-gray-100/50 cursor-not-allowed pattern-diagonal-stripes'
                          : isSameDay(day, new Date())
                            ? 'bg-accent/5 hover:bg-accent/10 cursor-pointer'
                            : 'hover:bg-gray-50 cursor-pointer'
                        }`}
                    >
                      {isSlotDisabled && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-20">
                          <span className="text-xs font-bold tracking-wider uppercase text-gray-500">
                            {slotStatus.reasonKey === "calendar.reason.businessClosed"
                              ? t("calendar.closed")
                              : t("calendar.offHours")}
                          </span>
                        </div>
                      )}

                      {slotBookings.map(b => (
                        <div
                          key={b.id}
                          onClick={(e) => openEditModal(b, e)}
                          className={`absolute inset-x-1 top-1 text-xs p-1.5 rounded shadow-sm z-10 overflow-hidden transition ${STATUS_STYLES[b.status]}`}
                        >
                          {/* Wraps with a gap, so a narrow block reads
                              "01:00 Cut and blow dry", not "01:00Cut" (r56 R9). */}
                          <div className="font-bold flex flex-wrap justify-between gap-x-2">
                            <span className="shrink-0">{formatTime(locale, b.time)}</span>{" "}
                            <span className="min-w-0 opacity-80 font-normal">{b.serviceName}</span>
                          </div>
                          <div className="truncate font-semibold mt-0.5">{b.customerName}</div>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full space-y-4">
      {refundNotice && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
          <p>{refundNotice}</p>
          <button type="button" onClick={() => setRefundNotice("")} className="min-h-[44px] shrink-0 rounded-xl border border-amber-300 px-3 text-xs font-bold">
            {t("calendar.closeDialog")}
          </button>
        </div>
      )}
      {/* Calendar Header Controls */}
      <header className="flex flex-wrap justify-between items-center bg-white p-4 rounded-2xl shadow-sm border border-gray-100 gap-4">
        <div className="flex items-center gap-4">
          <h2 className="text-xl font-bold font-playfair capitalize text-gray-800">
            {formatMonthYear(locale, currentDate)}
          </h2>
          {view === 'week' && (
            <span className="text-sm text-gray-500 font-medium hidden sm:inline">
              {t("calendar.weekOf", {
                date: formatDayLabel(locale, startOfWeek(currentDate, { weekStartsOn: 1 })),
              })}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 ml-auto">
          {/* Add Appointment Button (owners only - staff view is read-only) */}
          {!readOnly && (
            <button
              onClick={() => {
                // The day being looked at, not always today (QA L9); in week
                // and month view that is the selected date the view is on.
                const viewed = format(currentDate, "yyyy-MM-dd");
                const todayStr = format(new Date(), "yyyy-MM-dd");
                openAddModal(viewed < todayStr ? todayStr : viewed);
                if (isRestricted) {
                  setValidationError(t("calendar.error.restricted"));
                }
              }}
              className="btn-rose !rounded-xl !px-4 !py-2 text-sm font-bold disabled:opacity-50"
            >
              <Plus size={16} /> {t("calendar.addBooking")}
            </button>
          )}

          <div className="flex bg-gray-100 p-1 rounded-lg">
            <button
              onClick={() => setView("day")}
              className={`min-h-[44px] px-3 md:px-4 py-1.5 rounded-md text-sm font-medium transition ${view === 'day' ? 'bg-white text-black shadow-sm' : 'text-gray-500 hover:text-black'}`}
            >
              {t("calendar.day")}
            </button>
            <button
              onClick={() => setView("week")}
              className={`min-h-[44px] px-3 md:px-4 py-1.5 rounded-md text-sm font-medium transition ${view === 'week' ? 'bg-white text-black shadow-sm' : 'text-gray-500 hover:text-black'}`}
            >
              {t("calendar.week")}
            </button>
            <button
              onClick={() => setView("month")}
              className={`min-h-[44px] px-3 md:px-4 py-1.5 rounded-md text-sm font-medium transition ${view === 'month' ? 'bg-white text-black shadow-sm' : 'text-gray-500 hover:text-black'}`}
            >
              {t("calendar.month")}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={prev} aria-label={t(view === "month" ? "calendar.prevMonth" : view === "day" ? "calendar.prevDay" : "calendar.prevWeek")} className="flex min-h-[44px] min-w-[44px] items-center justify-center border border-gray-200 rounded-lg transition bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose btn-hover">
              <ChevronLeft size={18} />
            </button>
            <button onClick={today} className="min-h-[44px] px-4 py-2 border border-gray-200 rounded-lg text-sm font-medium transition bg-white btn-hover">
              {t("calendar.today")}
            </button>
            <button type="button" onClick={next} aria-label={t(view === "month" ? "calendar.nextMonth" : view === "day" ? "calendar.nextDay" : "calendar.nextWeek")} className="flex min-h-[44px] min-w-[44px] items-center justify-center border border-gray-200 rounded-lg transition bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose btn-hover">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Calendar View Container with horizontal scroll wrapper for smaller widths */}
      <div className="flex-1 overflow-x-auto w-full pb-4">
        {view === "day" ? renderDayAgenda() : view === "month" ? renderMonthCells() : renderWeekCells()}
      </div>

      {/* Read-only booking details (staff mode) */}
      {viewingBooking && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setViewingBooking(null)}>
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl animate-in zoom-in-95 duration-150" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <div>
                <h3 className="text-xl font-bold font-playfair">{t("calendar.appointment")}</h3>
                <div className="flex items-center gap-2 mt-1">
                  <span className={`text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded ${STATUS_STYLES[viewingBooking.status]}`}>
                    {t(STATUS_LABEL_KEYS[viewingBooking.status])}
                  </span>
                  <span className="text-xs text-gray-500 uppercase tracking-wider font-semibold">
                    {t("calendar.via", { channel: viewingBooking.channel })}
                  </span>
                </div>
              </div>
              <button onClick={() => setViewingBooking(null)} className="p-1 rounded text-gray-500 transition btn-hover">
                <X size={20} />
              </button>
            </div>
            <dl className="space-y-3 text-sm">
              {[
                [t("calendar.client"), viewingBooking.customerName],
                [t("calendar.service"), viewingBooking.serviceName],
                [t("calendar.date"), formatLongDate(locale, new Date(`${viewingBooking.dateStr}T12:00:00`))],
                [t("calendar.time"), formatTime(locale, viewingBooking.time)],
                [t("calendar.duration"), t("calendar.durationMins", { count: viewingBooking.durationMins })],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{label}</dt>
                  <dd className="font-semibold text-gray-800 text-right">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-gray-500 mt-5">
              {t("calendar.staffReadOnly")}
            </p>
          </div>
        </div>
      )}

      {/* Dynamic Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl animate-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="text-xl font-bold font-playfair">
                  {modalMode === "add" ? t("calendar.createTitle") : t("calendar.editTitle")}
                </h3>
                {modalMode === "edit" && editingBooking && (
                  <div className="flex items-center gap-2 mt-1">
                    <span className={`text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded ${STATUS_STYLES[editingBooking.status]}`}>
                      {t(STATUS_LABEL_KEYS[editingBooking.status])}
                    </span>
                    <span className="text-xs text-gray-500 uppercase tracking-wider font-semibold">
                      {t("calendar.via", { channel: editingBooking.channel })}
                    </span>
                  </div>
                )}
              </div>
              <button type="button" onClick={() => setModalOpen(false)} aria-label={t("calendar.closeDialog")} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-gray-500 transition btn-hover">
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              {validationError && (
                <div className="bg-red-50 text-red-600 p-3 rounded-xl text-xs font-semibold">
                  {validationError}
                </div>
              )}

              {staffOptions.length === 0 && (
                <div className="bg-amber-50 text-amber-700 p-3 rounded-xl text-xs font-semibold">
                  {t("calendar.needStaff")}
                </div>
              )}

              <div>
                <label htmlFor="cal-client" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("calendar.clientName")}</label>
                <input
                  id="cal-client"
                  type="text"
                  required
                  list="cal-client-list"
                  autoComplete="off"
                  placeholder={t("calendar.clientNamePlaceholder")}
                  value={formData.client}
                  onChange={e => {
                    const typedName = e.target.value;
                    setValidationError(null);
                    const match = (clients || []).find(c => c.name?.toLowerCase() === typedName.toLowerCase());
                    setFormData({
                      ...formData,
                      client: typedName,
                      phone: match && !formData.phone ? (match.phone || "") : formData.phone,
                      email: match && !formData.email ? (match.email || "") : formData.email
                    });
                  }}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                />
                {/* Existing clients autocomplete as you type; picking one fills
                    the phone and email from the client record. */}
                <datalist id="cal-client-list">
                  {(clients || []).filter((c) => c.name).slice(0, 200).map((c) => (
                    <option key={String(c.id)} value={c.name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cal-phone" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("calendar.phone")} <span className="lowercase font-normal text-gray-500">{t("calendar.optional")}</span></label>
                  <input
                    id="cal-phone"
                    type="tel"
                    placeholder={t(country === "TR" ? "calendar.phonePlaceholderTr" : "calendar.phonePlaceholder")}
                    value={formData.phone}
                    onChange={e => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="cal-email" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("calendar.email")} <span className="lowercase font-normal text-gray-500">{t("calendar.optional")}</span></label>
                  <input
                    id="cal-email"
                    type="email"
                    placeholder={t("calendar.emailPlaceholder")}
                    value={formData.email}
                    onChange={e => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cal-staff" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("calendar.staffMember")}</label>
                  <select
                    id="cal-staff"
                    value={formData.staffId}
                    onChange={e => {
                      const nextStaff = staffOptions.find((s) => s.id === e.target.value);
                      const keepService = nextStaff?.services.some((svc) => svc.name === formData.service);
                      setValidationError(null);
                      setFormData({
                        ...formData,
                        staffId: e.target.value,
                        service: keepService ? formData.service : nextStaff?.services[0]?.name || "",
                      });
                    }}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm bg-white"
                  >
                    {staffOptions.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cal-service" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("calendar.serviceType")}</label>
                  <select
                    id="cal-service"
                    value={formData.service}
                    onChange={e => setFormData({ ...formData, service: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm bg-white"
                  >
                    {(selectedStaff && selectedStaff.services.length > 0
                      ? selectedStaff.services.map((svc) => svc.name)
                      : serviceOptions
                    ).map((s: string) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  {selectedServiceDetails && (
                    <p className="text-xs text-gray-500 mt-1">
                      {t("calendar.servicePriceLine", {
                        duration: selectedServiceDetails.duration,
                        price: formatMoney(Math.round(Number(selectedServiceDetails.price) * 100), currency),
                      })}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cal-date" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("calendar.date")}</label>
                  <input
                    id="cal-date"
                    type="date"
                    required
                    value={formData.date}
                    onChange={e => {
                      setValidationError(null);
                      setFormData({ ...formData, date: e.target.value });
                    }}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="cal-time" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("calendar.startTime")}</label>
                  <input
                    id="cal-time"
                    type="time"
                    required
                    value={formData.time}
                    onChange={e => {
                      setValidationError(null);
                      setFormData({ ...formData, time: e.target.value });
                    }}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
              </div>

              {/* Lifecycle status controls (edit mode only) */}
              {modalMode === "edit" && editingBooking && ACTIVE_STATUSES.includes(editingBooking.status) && (
                <div className="pt-2">
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">{t("calendar.updateStatus")}</label>
                  <div className="grid grid-cols-2 gap-2">
                    {editingBooking.status === "booked" && (
                      <button type="button" disabled={saving} onClick={() => handleStatusChange("confirmed")}
                        className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-emerald-200 text-emerald-700 text-xs font-bold transition disabled:opacity-50 btn-hover">
                        <CheckCircle2 size={14} /> {t("calendar.markConfirmed")}
                      </button>
                    )}
                    <button type="button" disabled={saving || outcomeTooEarly} onClick={() => askStatusChange("completed")}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-xs font-bold transition disabled:opacity-50 btn-hover">
                      <CheckCircle2 size={14} /> {t("calendar.markCompleted")}
                    </button>
                    <button type="button" disabled={saving || outcomeTooEarly} onClick={() => askStatusChange("no_show")}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-amber-200 text-amber-700 text-xs font-bold transition disabled:opacity-50 btn-hover">
                      <UserX size={14} /> {t("calendar.markNoShow")}
                    </button>
                    <button type="button" disabled={saving} onClick={() => askStatusChange("cancelled")}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-red-200 text-red-600 text-xs font-bold hover:bg-red-50 transition disabled:opacity-50">
                      <Ban size={14} /> {t("calendar.markCancelled")}
                    </button>
                  </div>
                  {outcomeTooEarly && <p className="mt-2 text-xs text-gray-500">{t("calendar.outcomeFromStart")}</p>}
                </div>
              )}

              <div className="flex items-center gap-3 pt-6">
                {modalMode === "edit" && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={saving}
                    className="p-3 border border-red-200 text-red-600 rounded-xl hover:bg-red-50 hover:border-red-300 transition flex items-center justify-center gap-2 text-sm font-bold disabled:opacity-50"
                    title={t("calendar.deleteBooking")}
                  >
                    <Trash2 size={18} />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || staffOptions.length === 0}
                  className="flex-1 bg-rose text-white py-3 rounded-xl font-bold transition text-sm shadow-sm disabled:opacity-50 flex items-center justify-center gap-2 btn-hover"
                >
                  {saving && <Loader2 size={16} className="animate-spin" />}
                  {modalMode === "add" ? t("calendar.createAppointment") : t("calendar.saveChanges")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingStatus !== null && Boolean(editingBooking)}
        title={pendingStatus === "completed" ? t("calendar.confirmCompleted.title") : pendingStatus === "no_show" ? t("calendar.confirmNoShow.title") : t("calendar.confirmCancel.title")}
        message={
          editingBooking
            ? t(pendingStatus === "completed" ? "calendar.confirmCompleted.body" : pendingStatus === "no_show" ? "calendar.confirmNoShow.body" : "calendar.confirmCancel.body", {
                name: editingBooking.customerName || "",
                service: editingBooking.serviceName || "",
              })
            : ""
        }
        confirmLabel={pendingStatus === "completed" ? t("calendar.markCompleted") : pendingStatus === "no_show" ? t("calendar.markNoShow") : t("calendar.confirmCancel.yes")}
        busy={saving}
        onConfirm={() => { if (pendingStatus) void handleStatusChange(pendingStatus); }}
        onCancel={() => setPendingStatus(null)}
      />
    </div>
  );
}
