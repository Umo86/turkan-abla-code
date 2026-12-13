"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Briefcase, Loader2, Lock, Sparkles, Send } from "lucide-react";
import { useLocale } from "@/context/LocaleContext";
import { errorText, jobsFetch } from "@/lib/jobsClient";
import { formatDayLabel, formatMoney, formatTime } from "@/lib/i18n/format";
import { useBusinessContext } from "@/context/BusinessContext";
import { venueDays } from "@/lib/londonTime";
import { currencySymbol, timezoneForCountry } from "@/lib/markets";
import { BID_MESSAGE_MAX, JOB_MAX_DAYS_AHEAD, addDays, type BidDisplayStatus, type FeedDateFilter } from "@/lib/jobs";
import { JobSummary, StatusBadge, categoryLabel, displayDate, useJobsT, type JobView } from "@/components/jobs/JobPieces";
import { useT } from "@/context/LocaleContext";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import ConfirmDialog from "@/components/ConfirmDialog";

export interface OwnBid {
  id: string;
  jobId: string;
  serviceId: string | null;
  priceMinor: number;
  currency: string;
  date: string;
  time: string;
  message: string;
  status: BidDisplayStatus;
  bookingId: string | null;
  createdAt: string;
}

export interface FeedJob extends JobView {
  bidCount: number;
  myBid: OwnBid | null;
}

export interface FeedService {
  id: string;
  name: string;
  category: string;
  priceMinor: number;
}

export interface Allowance {
  limit: number | null;
  used: number;
  remaining: number | null;
}

// ---------------------------------------------------------------------------
// Locked card: Free (and anyone else without access) - no job data at all
// ---------------------------------------------------------------------------

export function LockedJobsCard({ smallLimit }: { smallLimit: number }) {
  const t = useJobsT();
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-accent bg-black p-5 text-white shadow-sm sm:p-8">
      <span className="inline-flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-black">
        <Sparkles size={13} aria-hidden="true" /> {t("jobs.biz.upgrade.badge")}
      </span>
      <h2 className="mt-3 flex items-start gap-2 font-playfair text-xl font-bold sm:text-2xl">
        <Lock size={20} className="mt-1 shrink-0 text-accent" aria-hidden="true" /> {t("jobs.biz.upgrade.title")}
      </h2>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/80">{t("jobs.biz.upgrade.body", { small: smallLimit })}</p>
      <Link href="/pricing" className="mt-5 inline-flex min-h-[44px] items-center rounded-xl bg-accent px-6 font-bold text-black btn-hover-gold">
        {t("jobs.biz.upgrade.cta")}
      </Link>
    </div>
  );
}

export function AllowancePill({ allowance }: { allowance: Allowance }) {
  const t = useJobsT();
  const text =
    allowance.limit === null
      ? t("jobs.biz.unlimited")
      : t("jobs.biz.remaining", { count: allowance.remaining ?? 0, limit: allowance.limit });
  return (
    <span className={`inline-flex items-center rounded px-3 py-1.5 text-xs font-bold ${allowance.remaining === 0 ? "bg-red-50 text-red-700" : "bg-accent/25 text-black"}`}>
      {text}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Bid form
// ---------------------------------------------------------------------------

export interface BidFormValues {
  serviceId: string;
  price: string;
  date: string;
  time: string;
  message: string;
}

export function initialBidValues(job: FeedJob, services: FeedService[]): BidFormValues {
  const own = job.myBid && job.myBid.status === "pending" ? job.myBid : null;
  const matching = services.filter((service) => service.category === job.category);
  const service = matching.find((s) => s.id === own?.serviceId) ?? matching[0];
  return {
    serviceId: service?.id ?? "",
    price: own ? (own.priceMinor / 100).toString() : service ? (service.priceMinor / 100).toString() : "",
    date: own?.date ?? job.wantedDate ?? "",
    time: own?.time ?? (job.timeOfDay === "afternoon" ? "14:00" : job.timeOfDay === "evening" ? "18:00" : "10:00"),
    message: own?.message ?? "",
  };
}

const inputClass =
  "mt-1 block min-h-[44px] w-full rounded-xl border border-gray-300 bg-white px-3 text-base text-gray-900 focus:border-black focus:outline-none focus:ring-2 focus:ring-accent";

export function BidFormView({
  job,
  services,
  currency,
  values,
  onChange,
  onSubmit,
  onCancel,
  sending,
  error,
}: {
  job: FeedJob;
  services: FeedService[];
  currency: string;
  values: BidFormValues;
  onChange: (values: BidFormValues) => void;
  onSubmit: () => void;
  onCancel: () => void;
  sending: boolean;
  error: string;
}) {
  const t = useJobsT();
  const { country } = useBusinessContext();
  const today = venueDays(timezoneForCountry(country), 1)[0];
  const matching = services.filter((service) => service.category === job.category);
  const editing = Boolean(job.myBid && job.myBid.status === "pending");
  const set = <K extends keyof BidFormValues>(key: K, value: BidFormValues[K]) => onChange({ ...values, [key]: value });
  return (
    <form
      className="mt-4 space-y-3 rounded-2xl border border-accent bg-cream p-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      noValidate
    >
      <h4 className="font-bold text-gray-900">{t("jobs.biz.form.title")}</h4>
      {matching.length > 1 && (
        <div>
          <label htmlFor={`bid-service-${job.id}`} className="block text-xs font-semibold text-gray-700">{t("jobs.biz.form.service")}</label>
          <select id={`bid-service-${job.id}`} value={values.serviceId} onChange={(e) => set("serviceId", e.target.value)} className={inputClass}>
            {matching.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
          </select>
        </div>
      )}
      {matching.length === 1 && <p className="text-xs text-gray-600">{t("jobs.biz.form.service")}: <span className="font-semibold text-gray-900">{matching[0].name}</span></p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="min-w-0">
          <label htmlFor={`bid-price-${job.id}`} className="block text-xs font-semibold text-gray-700">{t("jobs.biz.form.price")}</label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 mt-0.5 -translate-y-1/2 text-gray-500">{currencySymbol(currency)}</span>
            <input id={`bid-price-${job.id}`} inputMode="decimal" required value={values.price} onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, "").slice(0, 9))} className={`${inputClass} pl-8`} />
          </div>
        </div>
        <div className="min-w-0">
          <label htmlFor={`bid-date-${job.id}`} className="block text-xs font-semibold text-gray-700">{t("jobs.biz.form.date")}</label>
          <input id={`bid-date-${job.id}`} type="date" required min={today} max={addDays(today, JOB_MAX_DAYS_AHEAD)} value={values.date} onChange={(e) => set("date", e.target.value)} className={inputClass} />
        </div>
        <div className="min-w-0">
          <label htmlFor={`bid-time-${job.id}`} className="block text-xs font-semibold text-gray-700">{t("jobs.biz.form.time")}</label>
          <input id={`bid-time-${job.id}`} type="time" required step={900} value={values.time} onChange={(e) => set("time", e.target.value)} className={inputClass} />
        </div>
      </div>
      <div>
        <label htmlFor={`bid-message-${job.id}`} className="block text-xs font-semibold text-gray-700">{t("jobs.biz.form.message")}</label>
        <textarea
          id={`bid-message-${job.id}`}
          rows={3}
          maxLength={BID_MESSAGE_MAX}
          value={values.message}
          onChange={(e) => set("message", e.target.value)}
          placeholder={t("jobs.biz.form.messagePlaceholder")}
          className={`${inputClass} py-2.5`}
        />
        <p className="mt-1 text-right text-xs text-gray-500">{t("jobs.form.charsLeft", { count: BID_MESSAGE_MAX - values.message.length })}</p>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={sending} className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-black px-5 font-bold text-accent disabled:opacity-50 sm:flex-none btn-hover">
          {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} aria-hidden="true" />}
          {sending ? t("jobs.biz.form.sending") : editing ? t("jobs.biz.form.save") : t("jobs.biz.form.submit")}
        </button>
        <button type="button" onClick={onCancel} className="min-h-[44px] rounded-xl border border-gray-300 bg-white px-5 text-sm font-semibold btn-hover">
          {t("jobs.biz.form.cancel")}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------------

export function FeedJobCard({
  job,
  canBid,
  formOpen,
  onOpenForm,
  onWithdraw,
  withdrawing,
  children,
}: {
  job: FeedJob;
  canBid: boolean;
  formOpen: boolean;
  onOpenForm: () => void;
  onWithdraw: () => void;
  withdrawing: boolean;
  children?: React.ReactNode;
}) {
  const t = useJobsT();
  const tVerify = useT(verifyMessages);
  const { locale } = useLocale();
  const posted = job.createdAt ? new Date(job.createdAt) : null;
  const mine = job.myBid;
  const pending = mine?.status === "pending";
  const locked = mine && !pending && mine.status !== "withdrawn";
  return (
    <article className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-bold text-gray-900">{categoryLabel(t, job.category)}</h3>
          {posted && !Number.isNaN(posted.getTime()) && <p className="text-xs text-gray-500">{t("jobs.biz.posted", { date: formatDayLabel(locale, posted) })}</p>}
          {job.emailUnconfirmed && <p data-email-unconfirmed className="mt-1 inline-block rounded bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">{tVerify("jobs.marked.badge")}</p>}
        </div>
        <span className="shrink-0 rounded bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700">
          {job.bidCount > 0 ? t("jobs.biz.bidsSoFar", { count: job.bidCount }) : t("jobs.bids.none")}
        </span>
      </div>
      <div className="mt-3"><JobSummary job={job} audience="business" /></div>
      {mine && mine.status !== "withdrawn" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 p-3 text-sm">
          <span className="font-semibold text-gray-900">
            {t("jobs.biz.yourBid", { price: formatMoney(mine.priceMinor, mine.currency), date: displayDate(locale, mine.date), time: formatTime(locale, mine.time) })}
          </span>
          <StatusBadge status={mine.status} label={t(`jobs.bidStatus.${mine.status}`)} />
        </div>
      )}
      {!formOpen && !locked && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenForm}
            disabled={!canBid && !pending}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-5 font-bold text-black transition disabled:opacity-50 sm:flex-none btn-hover-gold"
          >
            <Send size={16} aria-hidden="true" /> {pending ? t("jobs.biz.editBid") : t("jobs.biz.sendBid")}
          </button>
          {pending && (
            <button type="button" onClick={onWithdraw} disabled={withdrawing} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gray-300 px-4 text-sm font-semibold text-gray-700 disabled:opacity-50 btn-hover">
              {withdrawing && <Loader2 size={15} className="animate-spin" />} {t("jobs.biz.withdraw")}
            </button>
          )}
        </div>
      )}
      {children}
    </article>
  );
}

export function FeedFilters({
  categories,
  service,
  date,
  onChange,
}: {
  categories: string[];
  service: string;
  date: FeedDateFilter;
  onChange: (next: { service: string; date: FeedDateFilter }) => void;
}) {
  const t = useJobsT();
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="min-w-0">
        <label htmlFor="jobs-filter-service" className="block text-xs font-semibold text-gray-700">{t("jobs.biz.filter.service")}</label>
        <select id="jobs-filter-service" value={service} onChange={(e) => onChange({ service: e.target.value, date })} className={inputClass}>
          <option value="">{t("jobs.biz.filter.allServices")}</option>
          {categories.map((category) => <option key={category} value={category}>{categoryLabel(t, category)}</option>)}
        </select>
      </div>
      <div className="min-w-0">
        <label htmlFor="jobs-filter-date" className="block text-xs font-semibold text-gray-700">{t("jobs.biz.filter.date")}</label>
        <select id="jobs-filter-date" value={date} onChange={(e) => onChange({ service, date: e.target.value as FeedDateFilter })} className={inputClass}>
          <option value="any">{t("jobs.biz.filter.any")}</option>
          <option value="week">{t("jobs.biz.filter.week")}</option>
          <option value="flexible">{t("jobs.biz.filter.flexible")}</option>
        </select>
      </div>
    </div>
  );
}

export interface MyBidRow extends OwnBid {
  job: JobView;
}

export function MyBidsView({ bids, onOpenCalendar }: { bids: MyBidRow[]; onOpenCalendar?: () => void }) {
  const t = useJobsT();
  const { locale } = useLocale();
  if (bids.length === 0) {
    return <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-5 text-sm text-gray-600">{t("jobs.biz.mine.empty")}</p>;
  }
  return (
    <ul className="space-y-3">
      {bids.map((bid) => (
        <li key={bid.id} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="truncate font-bold text-gray-900">{categoryLabel(t, bid.job.category)}</h3>
              <p className="text-xs text-gray-500">{[bid.job.area, bid.job.city].filter(Boolean).join(", ")}</p>
            </div>
            <StatusBadge status={bid.status} label={t(`jobs.bidStatus.${bid.status}`)} />
          </div>
          <p className="mt-2 text-sm font-semibold text-gray-900">
            {t("jobs.biz.yourBid", { price: formatMoney(bid.priceMinor, bid.currency), date: displayDate(locale, bid.date), time: formatTime(locale, bid.time) })}
          </p>
          {bid.status === "accepted" && bid.bookingId && onOpenCalendar && (
            <button type="button" onClick={onOpenCalendar} className="mt-2 inline-flex min-h-[44px] items-center rounded-xl bg-black px-4 text-sm font-bold text-accent btn-hover">
              {t("jobs.biz.mine.viewBooking")}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// The tab
// ---------------------------------------------------------------------------

interface FeedState {
  access: "open" | "locked";
  /** The business's registered country, sent with a locked feed. */
  country?: string;
  smallLimit?: number;
  published?: boolean;
  hasCity?: boolean;
  categories?: string[];
  services?: FeedService[];
  currency?: string;
  allowance?: Allowance;
  jobs?: FeedJob[];
}

function toMinorUnits(value: string): number {
  const trimmed = value.trim();
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(trimmed)) return Number.NaN;
  return Math.round(Number(trimmed) * 100);
}

export default function BusinessJobsTab({ onOpenCalendar }: { onOpenCalendar?: () => void }) {
  const t = useJobsT();
  const [view, setView] = useState<"feed" | "mine">("feed");
  const [filters, setFilters] = useState<{ service: string; date: FeedDateFilter }>({ service: "", date: "any" });
  const [feed, setFeed] = useState<FeedState | null>(null);
  const [myBids, setMyBids] = useState<MyBidRow[] | null>(null);
  const [error, setError] = useState("");
  const [openForm, setOpenForm] = useState<string | null>(null);
  const [values, setValues] = useState<BidFormValues | null>(null);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  // The quote waiting for "Withdraw your quote?" (r28: the in-app
  // ConfirmDialog, as on the bookings screen, not window.confirm).
  const [confirmWithdraw, setConfirmWithdraw] = useState<FeedJob | null>(null);

  const loadFeed = useCallback(async () => {
    const params = new URLSearchParams();
    if (filters.service) params.set("service", filters.service);
    if (filters.date !== "any") params.set("date", filters.date);
    const result = await jobsFetch(`/api/jobs/feed${params.size ? `?${params}` : ""}`);
    if (!result.ok) {
      setError(errorText(result.data, t("jobs.biz.loadFailed")));
      return;
    }
    setError("");
    setFeed(result.data as unknown as FeedState);
  }, [filters, t]);

  const loadMine = useCallback(async () => {
    const result = await jobsFetch("/api/jobs/bids");
    if (!result.ok) {
      setError(errorText(result.data, t("jobs.biz.loadFailed")));
      return;
    }
    setMyBids((result.data.bids as MyBidRow[]) ?? []);
  }, [t]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  useEffect(() => {
    if (view === "mine" && feed?.access === "open") void loadMine();
  }, [view, feed?.access, loadMine]);

  if (!feed) {
    return error ? (
      <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>
    ) : (
      <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent-ink" aria-hidden="true" /></div>
    );
  }
  if (feed.access !== "open") {
    // The same plans in every country, so the upgrade card is always right.
    return <LockedJobsCard smallLimit={feed.smallLimit ?? 10} />;
  }

  const allowance = feed.allowance ?? { limit: null, used: 0, remaining: null };
  const canBid = feed.published === true && (allowance.remaining === null || allowance.remaining > 0);

  const submitBid = async (job: FeedJob) => {
    if (!values) return;
    const priceMinor = toMinorUnits(values.price);
    if (!Number.isFinite(priceMinor) || priceMinor < 1) {
      setFormError(t("jobs.api.invalid.price"));
      return;
    }
    setSending(true);
    setFormError("");
    const result = await jobsFetch("/api/jobs/bids", {
      method: "POST",
      body: { jobId: job.id, serviceId: values.serviceId, priceMinor, date: values.date, time: values.time, message: values.message },
    });
    setSending(false);
    if (!result.ok) {
      setFormError(errorText(result.data, t("jobs.api.bidFailed")));
      return;
    }
    setNotice(result.data.created ? t("jobs.biz.form.sent") : t("jobs.biz.form.saved"));
    setOpenForm(null);
    setValues(null);
    await loadFeed();
  };

  const withdraw = async (job: FeedJob) => {
    if (!job.myBid) return;
    setWithdrawing(job.id);
    const result = await jobsFetch("/api/jobs/bids", { method: "PATCH", body: { action: "withdraw", bidId: job.myBid.id } });
    setWithdrawing(null);
    setConfirmWithdraw(null);
    if (!result.ok) setError(errorText(result.data, t("jobs.api.actionFailed")));
    await loadFeed();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-2xl text-sm text-gray-700">{t("jobs.biz.intro")}</p>
        <div className="shrink-0"><AllowancePill allowance={allowance} /></div>
      </div>
      {allowance.limit !== null && <p className="-mt-3 text-xs text-gray-500">{t("jobs.biz.countNote")}</p>}

      <div role="tablist" className="grid grid-cols-2 gap-2 sm:inline-grid sm:w-auto">
        {(["feed", "mine"] as const).map((id) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={view === id}
            onClick={() => setView(id)}
            className={`min-h-[44px] rounded-xl px-5 text-sm font-semibold ${view === id ? "bg-black text-accent" : "border border-gray-300 bg-white text-gray-800"}`}
          >
            {t(id === "feed" ? "jobs.biz.tab.feed" : "jobs.biz.tab.mine")}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-accent/20 p-3 text-sm font-semibold text-black">{notice}</p>}

      {view === "mine" ? (
        myBids === null ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent-ink" aria-hidden="true" /></div> : <MyBidsView bids={myBids} onOpenCalendar={onOpenCalendar} />
      ) : (
        <>
          {feed.published === false && <p className="rounded-xl bg-gray-100 p-3 text-sm text-gray-700">{t("jobs.biz.notPublished")}</p>}
          {allowance.remaining === 0 && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{t("jobs.biz.noBidsLeft")}</p>}
          <FeedFilters categories={feed.categories ?? []} service={filters.service} date={filters.date} onChange={setFilters} />
          {feed.hasCity === false ? (
            <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-5 text-sm text-gray-600">{t("jobs.biz.noCity")}</p>
          ) : (feed.jobs ?? []).length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-6 text-center">
              <Briefcase className="mx-auto mb-3 text-gray-300" size={32} aria-hidden="true" />
              <p className="text-sm text-gray-600">{t("jobs.biz.empty")}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {(feed.jobs ?? []).map((job) => (
                <FeedJobCard
                  key={job.id}
                  job={job}
                  canBid={canBid}
                  formOpen={openForm === job.id}
                  withdrawing={withdrawing === job.id}
                  onWithdraw={() => { if (job.myBid) setConfirmWithdraw(job); }}
                  onOpenForm={() => {
                    setNotice("");
                    setFormError("");
                    setOpenForm(job.id);
                    setValues(initialBidValues(job, feed.services ?? []));
                  }}
                >
                  {openForm === job.id && values && (
                    <BidFormView
                      job={job}
                      services={feed.services ?? []}
                      currency={feed.currency ?? job.currency}
                      values={values}
                      onChange={setValues}
                      onSubmit={() => void submitBid(job)}
                      onCancel={() => {
                        setOpenForm(null);
                        setValues(null);
                      }}
                      sending={sending}
                      error={formError}
                    />
                  )}
                </FeedJobCard>
              ))}
            </div>
          )}
        </>
      )}
      <ConfirmDialog
        open={confirmWithdraw !== null}
        title={t("jobs.biz.withdraw")}
        message={t("jobs.biz.withdrawConfirm")}
        busy={withdrawing !== null}
        onConfirm={() => {
          if (confirmWithdraw) void withdraw(confirmWithdraw);
        }}
        onCancel={() => setConfirmWithdraw(null)}
      />
    </div>
  );
}
