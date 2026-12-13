'use client';
import { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { getSupabaseUser } from '@/lib/supabaseAuth';
import { RescheduleModal } from "@/components/MyBookings";
import { Booking, fetchBookingById } from '@/lib/bookings';
import Link from 'next/link';
import { Calendar, CheckCircle2, AlertCircle } from 'lucide-react';
import { useLocale, useT } from '@/context/LocaleContext';
import { useDelight } from '@/context/DelightContext';
import { bookingMessages } from '@/lib/i18n/messages/booking';
import { commonMessages } from '@/lib/i18n/messages/common';
import { mergeMessages } from '@/lib/i18n/t';
import { formatLongDate, formatTime } from '@/lib/i18n/format';

const messages = mergeMessages(commonMessages, bookingMessages);

function ReschedulePage() {
  const params = useSearchParams();
  const bookingId = params.get('bookingId');
  const t = useT(messages);
  const { locale } = useLocale();
  const { celebrate } = useDelight();

  type PageState = 'loading' | 'form' | 'success' | 'expired' | 'error';
  const [pageState, setPageState] = useState<PageState>('loading');
  const [booking, setBooking] = useState<Booking | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  // The email link opens signed out on a fresh browser: offer the sign-in, not a dead end.
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [selectedDate, setSelectedDate] = useState('');
  const [confirmedTime, setConfirmedTime] = useState('');

  // ---------------------------------------------------------------------------
  // Fetch booking on mount
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!bookingId) {
      setPageState('error');
      setErrorMsg(t('reschedule.error.noId'));
      return;
    }

    let cancelled = false;
    (async () => {
      const user = await getSupabaseUser();
      if (cancelled) return;
      if (!user) {
        setPageState('error');
        setErrorMsg(t('reschedule.error.signIn'));
        setNeedsSignIn(true);
        return;
      }
      try {
        // RLS scopes the read: a booking that isn't yours comes back null.
        const data = await fetchBookingById(bookingId);
        if (cancelled) return;

        if (!data) {
          setPageState('error');
          setErrorMsg(t('reschedule.error.notFound'));
          return;
        }

        setBooking(data);

        if (data.start <= Date.now() || ['completed', 'cancelled', 'no_show'].includes(data.status)) {
          setPageState('expired');
          return;
        }

        setPageState('form');
      } catch (err) {
        console.error(err);
        if (!cancelled) {
          setPageState('error');
          setErrorMsg(t('reschedule.error.loadFailed'));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [bookingId, t]);

  return (
    <main className="min-h-screen bg-gray-50 flex flex-col">
      {/* Dark header */}
      <header className="bg-[#0a0a0a] py-6 px-4 shadow-lg">
        <div className="max-w-xl mx-auto flex items-center gap-3">
          <Calendar size={26} className="text-[#F2BE71]" />
          <div>
            <h1 className="text-white text-xl font-bold tracking-tight">{t('reschedule.title')}</h1>
            <p className="text-gray-500 text-xs mt-0.5">{t('reschedule.brand')}</p>
          </div>
        </div>
      </header>

      <div className="flex-1 flex items-start justify-center px-4 py-12">
        <div className="w-full max-w-xl">

          {/* ---- LOADING ---- */}
          {pageState === 'loading' && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-10 text-center">
              <div className="inline-block w-10 h-10 border-4 border-[#0a0a0a]/30 border-t-[#0a0a0a] rounded-full animate-spin mb-4" />
              <p className="text-gray-500 text-sm">{t('reschedule.loading')}</p>
            </div>
          )}

          {/* ---- FORM ---- */}
          {pageState === 'form' && booking && (
            <RescheduleModal booking={booking}
              onClose={() => window.location.assign("/customer/dashboard?tab=bookings")}
              onDone={(date, time) => {
                setSelectedDate(date);
                setConfirmedTime(time);
                setPageState('success');
                celebrate('booking_rescheduled');
              }} />
          )}
          {pageState === 'success' && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-10 text-center">
              <div className="w-20 h-20 bg-green-50 rounded-full flex items-center justify-center mx-auto mb-6">
                <CheckCircle2 size={40} className="text-green-500" />
              </div>
              <h2 className="text-2xl font-bold text-gray-900 mb-2">{t('reschedule.successTitle')}</h2>
              <p className="text-gray-500 text-sm mb-6">
                {t('reschedule.successBody', {
                  date: formatLongDate(locale, new Date(`${selectedDate}T12:00:00`)),
                  time: formatTime(locale, confirmedTime),
                })}
              </p>
              <div className="inline-flex items-center gap-2 bg-green-50 border border-green-200 text-green-700 text-xs font-semibold px-4 py-2 rounded">
                <CheckCircle2 size={14} />
                {t('reschedule.successBadge')}
              </div>
            </div>
          )}

          {/* ---- EXPIRED / OUTSIDE WINDOW ---- */}
          {pageState === 'expired' && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-10 text-center">
              <div className="w-20 h-20 bg-amber-50 rounded-full flex items-center justify-center mx-auto mb-6">
                <AlertCircle size={40} className="text-amber-500" />
              </div>
              <h2 className="text-2xl font-bold text-gray-900 mb-2">{t('reschedule.expiredTitle')}</h2>
              <p className="text-gray-500 text-sm mb-6">
                {t('reschedule.expiredBody')}
              </p>
              <Link
                href="/"
                className="inline-block bg-accent text-black text-sm font-bold px-6 py-3 rounded-xl transition shadow-lg shadow-accent/20 btn-hover-gold"
              >
                {t('reschedule.returnHome')}
              </Link>
            </div>
          )}

          {/* ---- ERROR ---- */}
          {pageState === 'error' && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-10 text-center">
              <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6">
                <AlertCircle size={40} className="text-red-500" />
              </div>
              <h2 className="text-2xl font-bold text-gray-900 mb-2">{t('reschedule.errorTitle')}</h2>
              <p className="text-gray-500 text-sm mb-6">{errorMsg || t('reschedule.error.unexpected')}</p>
              {needsSignIn && bookingId && (
                <Link
                  href={`/customer?redirect=${encodeURIComponent(`/reschedule?bookingId=${bookingId}`)}`}
                  className="mb-3 inline-block min-h-[44px] bg-accent text-black text-sm font-bold px-6 py-3 rounded-xl transition shadow-lg shadow-accent/20 btn-hover-gold"
                >
                  {t('reviews.gate.signInCta')}
                </Link>
              )}
              <br />
              <Link
                href="/"
                className="inline-block bg-accent text-black text-sm font-bold px-6 py-3 rounded-xl transition shadow-lg shadow-accent/20 btn-hover-gold"
              >
                {t('reschedule.returnHome')}
              </Link>
            </div>
          )}

        </div>
      </div>

      <footer className="py-6 text-center text-xs text-gray-500 border-t border-gray-100">
        {t('footer.rights', { year: new Date().getFullYear() })}
      </footer>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Exported wrapper — required because useSearchParams() needs Suspense
// ---------------------------------------------------------------------------
export default function ReschedulePageWrapper() {
  const t = useT(messages);
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-gray-50 flex items-center justify-center">
          <div className="text-center">
            <div className="inline-block w-10 h-10 border-4 border-[#0a0a0a]/30 border-t-[#0a0a0a] rounded-full animate-spin mb-4" />
            <p className="text-gray-500 text-sm">{t('state.loading')}</p>
          </div>
        </main>
      }
    >
      <ReschedulePage />
    </Suspense>
  );
}
