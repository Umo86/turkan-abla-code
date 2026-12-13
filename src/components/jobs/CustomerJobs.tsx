"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Briefcase, CalendarCheck, CheckCircle2, Loader2, Plus, Search } from "lucide-react";
import { jobsOfferedTo } from "@/lib/jobs";
import { createClient } from "@/utils/supabase/client";
import { useLocale } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { errorText, jobsFetch } from "@/lib/jobsClient";
import DepositPayment, { depositPaymentConfigured } from "@/components/DepositPayment";
import { formatShortDate } from "@/lib/i18n/format";
import { BidCard, JobSummary, StatusBadge, categoryLabel, useJobsT, type CustomerBidView, type JobView } from "@/components/jobs/JobPieces";
import { useT } from "@/context/LocaleContext";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { useConfirmEmailGate } from "@/components/verify/useConfirmEmailGate";
import { EMAIL_VERIFIED_EVENT } from "@/lib/verifyLaterClient";
import { useVerifyAttention } from "@/components/verify/useVerifyAttention";

/**
 * Verify later: a job held until her email is confirmed has ONE state and ONE
 * message (r27: it said "Open", "Saved - confirm..." and "Posted - confirm..."
 * at once): the badge (JobStatus below) and this sentence, with "Enter code"
 * beside it where there is room for a button. While "Check your details" is
 * open (email already confirmed) it points there instead.
 */
function HeldNotice({ compact = false, onEnterCode }: { compact?: boolean; onEnterCode?: () => void }) {
  const tv = useT(verifyMessages);
  const attention = useVerifyAttention();
  const keep = attention === "keep";
  return (
    <div data-job-held className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 ${compact ? "mt-2" : "mt-4"}`}>
      <p className="min-w-0 flex-1">{tv(keep ? "jobs.waiting.keepBody" : "jobs.waiting.body")}</p>
      {onEnterCode && !keep && (
        <button type="button" onClick={onEnterCode} className="min-h-[44px] shrink-0 rounded-lg bg-black px-4 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 btn-hover">
          {tv("banner.enterCode")}
        </button>
      )}
    </div>
  );
}

/** The status badge, with the held state as its own status. */
function JobStatus({ job }: { job: JobView }) {
  const t = useJobsT();
  const tv = useT(verifyMessages);
  const attention = useVerifyAttention();
  if (job.held && job.status === "open") {
    return <StatusBadge status="held" label={tv(attention === "keep" ? "jobs.waiting.keepBadge" : "jobs.waiting.badge")} />;
  }
  return <StatusBadge status={job.status} label={t(`jobs.status.${job.status}`)} />;
}

// ---------------------------------------------------------------------------
// My jobs
// ---------------------------------------------------------------------------

/** "Find a salon" - offered instead of "Post a job" where jobs are switched off. */
function BrowseLink({ small = false }: { small?: boolean }) {
  const t = useJobsT();
  return (
    <Link href="/discover" className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-black font-bold text-accent btn-hover ${small ? "px-5 text-sm" : "mt-6 px-6"}`}>
      <Search size={16} aria-hidden="true" /> {t("jobs.cta.browse")}
    </Link>
  );
}

export function JobsListView({ jobs, canPost = true }: { jobs: JobView[]; canPost?: boolean }) {
  const t = useJobsT();
  if (jobs.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-6 text-center md:p-10">
        <Briefcase className="mx-auto mb-3 text-gray-300" size={36} aria-hidden="true" />
        <h2 className="font-playfair text-2xl font-bold">{t("jobs.list.empty.title")}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-gray-600">{t(canPost ? "jobs.list.empty.body" : "jobs.list.empty.bodyUnavailable")}</p>
        {canPost ? (
          <Link href="/customer/jobs/new" className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-accent px-6 font-bold text-black btn-hover-gold">
            <Plus size={16} aria-hidden="true" /> {t("jobs.cta.post")}
          </Link>
        ) : (
          <BrowseLink />
        )}
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {jobs.map((job) => (
        <li key={job.id}>
          <Link
            href={`/customer/jobs/${encodeURIComponent(job.id)}`}
            className="block rounded-2xl border border-gray-100 bg-white p-4 shadow-sm transition hover:border-black sm:p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="min-w-0 truncate font-bold text-gray-900">{categoryLabel(t, job.category)}</h3>
              <JobStatus job={job} />
            </div>
            <div className="mt-2">
              <JobSummary job={{ ...job, description: job.description.length > 140 ? `${job.description.slice(0, 140)}…` : job.description }} showPhotos={false} />
            </div>
            {job.held && job.status === "open" && <HeldNotice compact />}
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-gray-100 pt-3 text-sm">
              <span className="font-semibold text-gray-900">{job.bidCount ? t("jobs.bids.count", { count: job.bidCount }) : t("jobs.bids.none")}</span>
              <span className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-accent-ink">
                {t("jobs.list.view")} <ArrowRight size={15} aria-hidden="true" />
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** "My jobs" with its own data loading - used by /customer/jobs and the dashboard tab. */
export function CustomerJobsList({ showHeader = true, country }: { showHeader?: boolean; country?: string | null }) {
  const t = useJobsT();
  const [jobs, setJobs] = useState<JobView[] | null>(null);
  const [error, setError] = useState("");
  // Her saved country decides whether "Post a job" is offered (jobsOfferedTo,
  // src/lib/jobs.ts - Turkey has no customer jobs for now). The dashboard
  // passes it; on /customer/jobs it is read from her profile.
  const [savedCountry, setSavedCountry] = useState<string | null>(null);
  useEffect(() => {
    if (country !== undefined) return;
    let cancelled = false;
    void (async () => {
      try {
        const supabase = createClient();
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        const { data } = await supabase.from("profiles").select("recommendation_preferences").eq("id", auth.user.id).maybeSingle();
        const preferences = (data?.recommendation_preferences ?? {}) as { country?: unknown; city?: unknown };
        if (!cancelled && typeof preferences.country === "string") setSavedCountry(preferences.country);
      } catch {
        // Unknown country: offered, as before (the form lists only open markets).
      }
    })();
    return () => { cancelled = true; };
  }, [country]);
  const canPost = jobsOfferedTo({ country: country ?? savedCountry });

  const load = useCallback(async () => {
    setError("");
    const result = await jobsFetch("/api/jobs");
    if (!result.ok) {
      setError(errorText(result.data, t("jobs.list.loadFailed")));
      setJobs([]);
      return;
    }
    setJobs((result.data.jobs as JobView[]) ?? []);
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);
  // Confirming her email (or answering "Check your details") releases a held
  // job: show it at once, not after a reload (r27).
  useEffect(() => {
    const onVerified = () => void load();
    window.addEventListener(EMAIL_VERIFIED_EVENT, onVerified);
    return () => window.removeEventListener(EMAIL_VERIFIED_EVENT, onVerified);
  }, [load]);

  return (
    <section className="space-y-4">
      {showHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-playfair text-2xl font-bold">{t("jobs.list.title")}</h2>
          {canPost ? (
            <Link href="/customer/jobs/new" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-accent px-5 text-sm font-bold text-black btn-hover-gold">
              <Plus size={16} aria-hidden="true" /> {t("jobs.cta.post")}
            </Link>
          ) : (
            <BrowseLink small />
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          {error}
          <button type="button" onClick={() => void load()} className="min-h-[44px] underline">{t("jobs.list.retry")}</button>
        </p>
      )}
      {jobs === null ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent-ink" aria-hidden="true" /></div>
      ) : (
        !error && <JobsListView jobs={jobs} canPost={canPost} />
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Job detail
// ---------------------------------------------------------------------------

interface DepositStep {
  clientSecret: string;
  /** The business's own Stripe account (direct charge), or null. */
  stripeAccount: string | null;
  /** r58: the business's own publishable key (own Stripe keys), or null. */
  publishableKey: string | null;
  /** The whole price is paid now (a card-only business), not a deposit. */
  paidInFull: boolean;
  depositMinor: number;
  balanceDueMinor: number;
  currency: string;
  klarnaAvailable: boolean;
}

export interface JobDetailViewProps {
  job: JobView;
  bids: CustomerBidView[];
  busy: { bidId: string; kind: "accept" | "decline" } | null;
  closing: boolean;
  error: string;
  onAccept: (bid: CustomerBidView) => void;
  onDecline: (bid: CustomerBidView) => void;
  onClose: () => void;
  /** Opens the code box (held job: "Enter code" beside the message). */
  onEnterCode?: () => void;
}

export function JobDetailView({ job, bids, busy, closing, error, onAccept, onDecline, onClose, onEnterCode }: JobDetailViewProps) {
  const t = useJobsT();
  const { locale } = useLocale();
  const [confirmClose, setConfirmClose] = useState(false);
  const open = job.status === "open";
  const expiry = job.expiresAt ? new Date(job.expiresAt) : null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 font-playfair text-2xl font-bold sm:text-3xl">{categoryLabel(t, job.category)}</h1>
          <JobStatus job={job} />
        </div>
        <div className="mt-3"><JobSummary job={job} /></div>
        {job.held && open && <HeldNotice onEnterCode={onEnterCode} />}
        {/* A held job is not open to businesses yet: nothing may say "Open until" (r28). */}
        {open && !job.held && expiry && !Number.isNaN(expiry.getTime()) && (
          <p className="mt-3 text-xs text-gray-500">{t("jobs.expiresOn", { date: formatShortDate(locale, expiry) })}</p>
        )}
        {open && (
          <div className="mt-4 border-t border-gray-100 pt-4">
            {confirmClose ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-700">{t("jobs.detail.closeConfirm")}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={onClose} disabled={closing} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-black px-5 text-sm font-bold text-white disabled:opacity-50 btn-hover">
                    {closing && <Loader2 size={15} className="animate-spin" />} {t("jobs.detail.closeYes")}
                  </button>
                  <button type="button" onClick={() => setConfirmClose(false)} className="min-h-[44px] rounded-xl border border-gray-300 px-5 text-sm font-semibold btn-hover">
                    {t("jobs.detail.closeNo")}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmClose(true)} className="min-h-[44px] text-sm font-semibold text-gray-600 underline underline-offset-4 hover:text-black">
                {t("jobs.detail.close")}
              </button>
            )}
          </div>
        )}
        {job.status === "closed" && <p className="mt-4 text-sm text-gray-600">{t("jobs.detail.closedNote")}</p>}
        {job.status === "expired" && <p className="mt-4 text-sm text-gray-600">{t("jobs.detail.expiredNote")}</p>}
      </div>

      {job.status === "booked" && (
        <div className="rounded-2xl bg-black p-5 text-white">
          <p className="flex items-center gap-2 font-playfair text-xl font-bold"><CalendarCheck className="text-accent" size={22} aria-hidden="true" /> {t("jobs.detail.bookedTitle")}</p>
          <p className="mt-1 text-sm text-white/80">{t("jobs.detail.bookedBody")}</p>
          <Link href="/customer/dashboard?tab=bookings" className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-accent px-5 text-sm font-bold text-black btn-hover-gold">
            {t("jobs.detail.seeBookings")}
          </Link>
        </div>
      )}

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}

      <section>
        <h2 className="mb-3 font-playfair text-xl font-bold">
          {t("jobs.detail.bidsTitle")} <span className="text-base font-normal text-gray-500">({bids.length})</span>
        </h2>
        {bids.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-5 text-sm text-gray-600">{job.held ? t("jobs.bids.none") : t(open ? "jobs.detail.noBids" : "jobs.detail.noBidsClosed")}</p>
        ) : (
          <div className="space-y-3">
            {bids.map((bid) => (
              <BidCard
                key={bid.id}
                bid={bid}
                canAct={open && bid.status === "pending"}
                busy={busy?.bidId === bid.id ? busy.kind : null}
                disabled={busy !== null}
                onAccept={() => onAccept(bid)}
                onDecline={() => onDecline(bid)}
              />
            ))}
            {open && bids.some((bid) => bid.status === "pending") && <p className="text-xs text-gray-500">{t("jobs.detail.policy")}</p>}
          </div>
        )}
      </section>
    </div>
  );
}

/** /customer/jobs/[id]: loads the job, runs Accept / Decline / Close and the deposit step. */
export function CustomerJobDetail({ jobId }: { jobId: string }) {
  const t = useJobsT();
  const { celebrate } = useDelight();
  const [data, setData] = useState<{ job: JobView; bids: CustomerBidView[] } | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<{ bidId: string; kind: "accept" | "decline" } | null>(null);
  const [closing, setClosing] = useState(false);
  const [deposit, setDeposit] = useState<DepositStep | null>(null);
  const [cancellingDeposit, setCancellingDeposit] = useState(false);
  // Arrived straight from posting (the job form, or the saved draft posted
  // after sign-in): say so once. The flag is dropped from the address so a
  // reload or a shared link does not repeat it.
  const [justPosted, setJustPosted] = useState(false);
  const [photosToReadd, setPhotosToReadd] = useState(0);
  const tvJob = useT(verifyMessages);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("posted") !== "1") return;
    setJustPosted(true);
    setPhotosToReadd(Math.min(3, Math.max(0, Number(url.searchParams.get("readd")) || 0)));
    url.searchParams.delete("posted");
    url.searchParams.delete("readd");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const load = useCallback(async () => {
    const result = await jobsFetch(`/api/jobs?id=${encodeURIComponent(jobId)}`);
    if (result.status === 404) {
      setNotFound(true);
      return;
    }
    if (!result.ok) {
      setError(errorText(result.data, t("jobs.api.loadFailed")));
      return;
    }
    setData({ job: result.data.job as JobView, bids: (result.data.bids as CustomerBidView[]) ?? [] });
  }, [jobId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // Verify later: accepting a quote needs a confirmed email - asked for here,
  // then the same quote is accepted.
  const emailGate = useConfirmEmailGate();
  // The job is released the moment she confirms: show it.
  useEffect(() => {
    const onVerified = () => void load();
    window.addEventListener(EMAIL_VERIFIED_EVENT, onVerified);
    return () => window.removeEventListener(EMAIL_VERIFIED_EVENT, onVerified);
  }, [load]);

  const act = async (action: "accept" | "decline", bid: CustomerBidView) => {
    if (action === "accept" && !(await emailGate.ensureVerified())) return;
    setBusy({ bidId: bid.id, kind: action });
    setError("");
    const result = await jobsFetch("/api/jobs", {
      method: "PATCH",
      // Accept sends back the terms shown, so an edited quote is never booked unseen.
      body: action === "accept" ? { action, jobId, bidId: bid.id, expected: { priceMinor: bid.priceMinor, date: bid.date, time: bid.time } } : { action, jobId, bidId: bid.id },
    });
    setBusy(null);
    if (!result.ok) {
      setError(errorText(result.data, t("jobs.api.actionFailed")));
      await load();
      return;
    }
    if (action === "accept" && typeof result.data.clientSecret === "string") {
      if (!depositPaymentConfigured()) {
        // No way to pay in this browser: release the hold straight away.
        await jobsFetch("/api/jobs", { method: "PATCH", body: { action: "release", jobId } });
        setError(t("jobs.api.actionFailed"));
        await load();
        return;
      }
      setDeposit({
        clientSecret: result.data.clientSecret,
        stripeAccount: typeof result.data.stripeAccount === "string" && result.data.stripeAccount ? result.data.stripeAccount : null,
        publishableKey: typeof result.data.publishableKey === "string" && result.data.publishableKey ? result.data.publishableKey : null,
        paidInFull: result.data.paidInFull === true,
        depositMinor: Number(result.data.depositMinor) || 0,
        balanceDueMinor: Number(result.data.balanceDueMinor) || 0,
        currency: String(result.data.currency || "gbp"),
        klarnaAvailable: result.data.klarnaAvailable === true,
      });
      return;
    }
    // Accepted with nothing to pay now: the booking exists. A declined quote
    // gets no moment at all.
    if (action === "accept") celebrate("quote_accepted", { once: `quote_accepted:${jobId}` });
    await load();
  };

  const closeJob = async () => {
    setClosing(true);
    const result = await jobsFetch("/api/jobs", { method: "PATCH", body: { action: "close", jobId } });
    setClosing(false);
    if (!result.ok) setError(errorText(result.data, t("jobs.api.actionFailed")));
    await load();
  };

  const cancelDeposit = async () => {
    setCancellingDeposit(true);
    await jobsFetch("/api/jobs", { method: "PATCH", body: { action: "release", jobId } });
    setCancellingDeposit(false);
    setDeposit(null);
    await load();
  };

  return (
    <div className="mx-auto max-w-2xl">
      {emailGate.dialog}
      <Link href="/customer/jobs" className="mb-4 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-gray-600 hover:text-black">
        <ArrowLeft size={16} aria-hidden="true" /> {t("jobs.detail.back")}
      </Link>
      {/* Verify later: a held job is saved, not live - no success moment and
          no second message here; the job card below says it once (r27). */}
      {justPosted && data && !notFound && !data.job.held && (
        <p role="status" className="mb-4 flex items-start gap-2 rounded-2xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-800">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> {photosToReadd > 0 ? tvJob("jobs.photosDropped", { count: photosToReadd }) : t("jobs.draft.posted")}
        </p>
      )}
      {notFound ? (
        <p className="rounded-2xl bg-white p-6 text-center text-gray-700">{t("jobs.detail.notFound")}</p>
      ) : deposit ? (
        <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
          <h1 className="font-playfair text-2xl font-bold">{t(deposit.paidInFull ? "jobs.detail.payFullTitle" : "jobs.detail.payTitle")}</h1>
          <p className="mb-4 mt-1 text-sm text-gray-600">{t("jobs.detail.payNote")}</p>
          <DepositPayment
            clientSecret={deposit.clientSecret}
            stripeAccount={deposit.stripeAccount}
            publishableKey={deposit.publishableKey}
            paidInFull={deposit.paidInFull}
            currency={deposit.currency}
            depositMinor={deposit.depositMinor}
            balanceDueMinor={deposit.balanceDueMinor}
            klarnaAvailable={deposit.klarnaAvailable}
            onPaid={(status) => {
              setDeposit(null);
              // Never on a payment that is still processing.
              if (status === "succeeded") celebrate("quote_accepted", { once: `quote_accepted:${jobId}` });
              void load();
            }}
            onCancel={() => void cancelDeposit()}
            cancelling={cancellingDeposit}
          />
        </div>
      ) : data ? (
        <JobDetailView
          job={data.job}
          bids={data.bids}
          busy={busy}
          closing={closing}
          error={error}
          onAccept={(bid) => void act("accept", bid)}
          onDecline={(bid) => void act("decline", bid)}
          onClose={() => void closeJob()}
          onEnterCode={() => void emailGate.ensureVerified()}
        />
      ) : error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>
      ) : (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-accent-ink" aria-hidden="true" /></div>
      )}
    </div>
  );
}
