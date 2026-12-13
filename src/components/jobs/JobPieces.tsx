"use client";

import Link from "next/link";
import { CalendarDays, Home, MapPin, Store, Wallet, Star, Check, X, Loader2 } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages, type TFunction } from "@/lib/i18n/t";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { formatMoney, formatShortDate, formatTime } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/config";

export const jobsUiMessages = mergeMessages(jobsMessages, homeMessages);
export type JobsT = TFunction<(typeof jobsUiMessages)["en"]>;

/** The job as the API returns it (no customer fields). */
export interface JobView {
  id: string;
  category: string;
  description: string;
  country: string;
  city: string;
  area: string | null;
  locationType: "salon" | "home";
  wantedDate: string | null;
  timeOfDay: string;
  flexible: boolean;
  currency: string;
  budgetMinMinor: number | null;
  budgetMaxMinor: number | null;
  photos: string[];
  status: "open" | "booked" | "closed" | "expired";
  expiresAt: string;
  createdAt: string;
  bidCount?: number;
  bookingId?: string | null;
  /** Verify later: posted before the customer confirmed her email; not shown to businesses yet. */
  held?: boolean;
  /** Verify later ("show_marked" mode): the small mark businesses see. */
  emailUnconfirmed?: boolean;
}

/** A bid as the CUSTOMER sees it on their own job. */
export interface CustomerBidView {
  id: string;
  businessId: string;
  businessName: string;
  businessSlug: string | null;
  logo: string;
  rating: number | null;
  ratingCount: number;
  serviceName: string;
  durationMins: number;
  priceMinor: number;
  currency: string;
  date: string;
  time: string;
  message: string;
  status: string;
}

export function useJobsT() {
  return useT(jobsUiMessages);
}

export function categoryLabel(t: JobsT, value: string): string {
  const key = categoryLabelKey(value);
  return key ? t(key) : value;
}

/** yyyy-MM-dd as a display date, parsed at noon so no timezone can roll it. */
export function displayDate(locale: Locale, dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const date = new Date(`${dateStr.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? dateStr : formatShortDate(locale, date);
}

export function whenLabel(t: JobsT, locale: Locale, job: Pick<JobView, "flexible" | "wantedDate" | "timeOfDay">): string {
  if (job.flexible || !job.wantedDate) return t("jobs.when.flexible");
  const tod = ["morning", "afternoon", "evening", "any"].includes(job.timeOfDay) ? job.timeOfDay : "any";
  return t("jobs.when.date", { date: displayDate(locale, job.wantedDate), timeOfDay: t(`jobs.tod.${tod as "morning"}`) });
}

export function budgetLabel(t: JobsT, job: Pick<JobView, "budgetMinMinor" | "budgetMaxMinor" | "currency">): string | null {
  const min = job.budgetMinMinor;
  const max = job.budgetMaxMinor;
  if (min === null && max === null) return null;
  if (min !== null && max !== null) return t("jobs.budget.range", { min: formatMoney(min, job.currency), max: formatMoney(max, job.currency) });
  if (min !== null) return t("jobs.budget.from", { min: formatMoney(min, job.currency) });
  return t("jobs.budget.upTo", { max: formatMoney(max as number, job.currency) });
}

const STATUS_STYLES: Record<string, string> = {
  open: "bg-accent/20 text-black border-accent",
  // A job held until her email is confirmed (verify later).
  held: "bg-amber-50 text-amber-900 border-amber-300",
  booked: "bg-black text-accent border-black",
  closed: "bg-gray-100 text-gray-600 border-gray-200",
  expired: "bg-gray-100 text-gray-600 border-gray-200",
  pending: "bg-accent/20 text-black border-accent",
  accepted: "bg-black text-accent border-black",
  declined: "bg-gray-100 text-gray-600 border-gray-200",
  withdrawn: "bg-gray-100 text-gray-600 border-gray-200",
  job_closed: "bg-gray-100 text-gray-600 border-gray-200",
  not_chosen: "bg-gray-100 text-gray-600 border-gray-200",
};

export function StatusBadge({ label, status }: { label: string; status: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded border px-2.5 py-1 text-xs font-bold ${STATUS_STYLES[status] ?? STATUS_STYLES.closed}`}>
      {label}
    </span>
  );
}

/** Service, description, when, where, budget and photos - shared by every job surface. */
export function JobSummary({ job, showPhotos = true, audience = "customer" }: { job: JobView; showPhotos?: boolean; audience?: "customer" | "business" }) {
  const t = useJobsT();
  const { locale } = useLocale();
  const budget = budgetLabel(t, job);
  const place = [job.area, job.city].filter(Boolean).join(", ");
  const locationText =
    job.locationType === "home"
      ? audience === "business" ? t("jobs.biz.atHome") : t("jobs.location.home")
      : audience === "business" ? t("jobs.biz.atSalon") : t("jobs.location.salon");
  return (
    <div className="min-w-0">
      <p className="break-words text-sm leading-relaxed text-gray-700 whitespace-pre-line">{job.description}</p>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm text-gray-700">
        <li className="inline-flex items-center gap-1.5"><CalendarDays size={15} className="shrink-0 text-accent-ink" aria-hidden="true" /> {whenLabel(t, locale, job)}</li>
        <li className="inline-flex min-w-0 items-center gap-1.5"><MapPin size={15} className="shrink-0 text-accent-ink" aria-hidden="true" /> <span className="truncate">{place}</span></li>
        <li className="inline-flex items-center gap-1.5">
          {job.locationType === "home" ? <Home size={15} className="shrink-0 text-accent-ink" aria-hidden="true" /> : <Store size={15} className="shrink-0 text-accent-ink" aria-hidden="true" />}
          {locationText}
        </li>
        {budget && (
          <li className="inline-flex items-center gap-1.5"><Wallet size={15} className="shrink-0 text-accent-ink" aria-hidden="true" /> {t("jobs.budget.label")}: {budget}</li>
        )}
      </ul>
      {showPhotos && job.photos.length > 0 && (
        <div className="mt-3 flex gap-2">
          {job.photos.map((url, index) => (
            <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={t("jobs.photoAlt", { count: index + 1 })} className="h-full w-full object-cover" loading="lazy" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** One bid, as the customer sees it: who, rating, price, when, message, Accept / Decline. */
export function BidCard({
  bid,
  canAct,
  busy,
  disabled = false,
  onAccept,
  onDecline,
}: {
  bid: CustomerBidView;
  canAct: boolean;
  busy: "accept" | "decline" | null;
  disabled?: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const t = useJobsT();
  const { locale } = useLocale();
  const accepted = bid.status === "accepted";
  const declined = bid.status === "declined";
  return (
    <article className={`rounded-2xl border bg-white p-4 shadow-sm sm:p-5 ${accepted ? "border-black ring-2 ring-accent" : "border-gray-100"} ${declined ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-3">
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-gray-200 bg-black">
          {bid.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bid.logo} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center font-playfair text-lg font-bold text-accent">{bid.businessName.slice(0, 1) || "T"}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate font-bold text-gray-900">{bid.businessName}</h3>
              {bid.rating !== null && bid.ratingCount > 0 ? (
                <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-gray-600" aria-label={t("jobs.bid.ratingAria", { rating: bid.rating.toFixed(1), count: bid.ratingCount })}>
                  <Star size={13} className="fill-current text-accent" aria-hidden="true" /> {bid.rating.toFixed(1)} ({bid.ratingCount})
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-gray-500">{t("jobs.bid.newOnSite")}</p>
              )}
            </div>
            <p className="shrink-0 font-playfair text-2xl font-bold text-gray-900">{formatMoney(bid.priceMinor, bid.currency)}</p>
          </div>
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-gray-800">
            <CalendarDays size={15} className="text-accent-ink" aria-hidden="true" />
            {t("jobs.bid.proposed", { date: displayDate(locale, bid.date), time: formatTime(locale, bid.time) })}
          </p>
          {bid.serviceName && <p className="mt-1 text-xs text-gray-500">{bid.serviceName}</p>}
        </div>
      </div>
      {bid.message && <p className="mt-3 break-words rounded-xl bg-gray-50 p-3 text-sm leading-relaxed text-gray-700 whitespace-pre-line">{bid.message}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {canAct && !accepted && !declined && (
          <>
            <button
              type="button"
              onClick={onAccept}
              disabled={busy !== null || disabled}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-5 font-bold text-black transition disabled:opacity-50 sm:flex-none btn-hover-gold"
            >
              {busy === "accept" ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} aria-hidden="true" />}
              {busy === "accept" ? t("jobs.bid.accepting") : t("jobs.bid.accept")}
            </button>
            <button
              type="button"
              onClick={onDecline}
              disabled={busy !== null || disabled}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-gray-300 px-4 text-sm font-semibold text-gray-700 transition disabled:opacity-50 btn-hover"
            >
              {busy === "decline" ? <Loader2 size={16} className="animate-spin" /> : <X size={16} aria-hidden="true" />}
              {t("jobs.bid.decline")}
            </button>
          </>
        )}
        {(accepted || declined) && <StatusBadge status={bid.status} label={t(`jobs.bidStatus.${bid.status as "accepted"}`)} />}
        <Link
          href={`/business/${encodeURIComponent(bid.businessId)}`}
          className="ml-auto inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-gray-700 underline underline-offset-4 hover:text-black"
        >
          {t("jobs.bid.viewProfile")}
        </Link>
      </div>
    </article>
  );
}
