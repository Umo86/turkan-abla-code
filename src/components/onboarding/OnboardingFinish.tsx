"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ClipboardList, MapPin, Search } from "lucide-react";

import { useDelight } from "@/context/DelightContext";
import { useT } from "@/context/LocaleContext";
import { clearOnboardingStepMemory } from "@/hooks/useOnboardingStepHistory";
import { getAppCheckHeader } from "@/lib/appCheck";
import { businessPath } from "@/lib/businessPath";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { onboardingFlowMessages } from "@/lib/i18n/messages/onboardingFlow";
import { jobsOfferedTo } from "@/lib/jobs";
import { JOB_FORM_PATH, JOB_FORM_POST_PATH } from "@/lib/jobDraft";
import { isJobPostPending } from "@/lib/jobDraftClient";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";

/**
 * The screen a customer lands on when onboarding completes.
 *
 * It replaces OnboardingCelebration, which held everyone on a full-screen
 * animation for 4.6 seconds and then dropped them on the dashboard. What was
 * good about that screen is kept: the greeting by first name, the warm tone,
 * a way out that never depends on a timer, `router.replace` so Back does not
 * return to a finished wizard, and a full page load for destinations outside
 * the customer area.
 *
 * What changed:
 *  - The celebration itself is now the shared "onboarding_finished" moment
 *    (src/context/DelightContext.tsx): a brief gold burst that leaves by
 *    itself and respects reduced motion. No more react-confetti here.
 *  - The answers she just gave pay off at once: her first matches, for the
 *    treatments and the city she chose, are on this screen.
 *  - It ends in a clear next action - find an appointment, or post a job and
 *    let salons come to her - instead of a redirect.
 *  - Only a customer who arrived from a half-made booking is still moved on
 *    automatically, because the booking is what she came for.
 */

const BOOKING_RETURN_MS = 5200;

interface Pick {
  id: string;
  slug?: string;
  businessName: string;
  primaryCategory: string;
  city: string;
  area: string;
  matchPercent: number;
}

export default function OnboardingFinish({
  redirectTo,
  displayName,
  userId,
  bookingReturn = false,
  services = [],
  city = "",
  country = "GB",
}: {
  redirectTo: string;
  displayName?: string;
  userId?: string | null;
  /** She signed up in the middle of a booking, which is waiting at `redirectTo`. */
  bookingReturn?: boolean;
  /** The treatment categories she chose (stored English values). */
  services?: string[];
  city?: string;
  country?: string;
}) {
  const router = useRouter();
  const t = useT(onboardingFlowMessages);
  const tCategory = useT(homeMessages);
  const { celebrate } = useDelight();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const [picks, setPicks] = useState<Pick[] | null>(null);

  const firstName = (displayName ?? "").trim().split(/\s+/)[0] ?? "";
  const categoryLabel = (value: string) => {
    const key = categoryLabelKey(value);
    return key ? tCategory(key) : value;
  };

  // A client-side hop to a booking page outside the customer area could leave a
  // blank spinner behind, so those get a full load.
  const go = useCallback(
    () => (redirectTo.startsWith("/customer") ? router.replace(redirectTo) : window.location.replace(redirectTo)),
    [redirectTo, router]
  );

  useEffect(() => {
    celebrate("onboarding_finished");
    clearOnboardingStepMemory(userId);
    // A new screen replaced the wizard: put keyboard and screen-reader users
    // at its heading rather than leaving focus on a button that is gone.
    headingRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [celebrate, userId]);

  useEffect(() => {
    if (!bookingReturn) return;
    const timer = setTimeout(go, BOOKING_RETURN_MS);
    return () => clearTimeout(timer);
  }, [bookingReturn, go]);

  useEffect(() => {
    if (bookingReturn) return;
    let cancelled = false;
    const load = async () => {
      try {
        const token = await getSupabaseAccessToken();
        const response = await fetch("/api/recommendations", {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) } : {},
        });
        const data = response.ok ? await response.json().catch(() => ({})) : {};
        const list = Array.isArray(data.recommendations) ? (data.recommendations as Record<string, unknown>[]) : [];
        if (cancelled) return;
        setPicks(
          list.slice(0, 3).map((item) => ({
            id: String(item.id),
            slug: typeof item.slug === "string" ? item.slug : "",
            businessName: String(item.businessName || ""),
            primaryCategory: String(item.primaryCategory || ""),
            city: String(item.city || ""),
            area: String(item.area || ""),
            matchPercent: Number(item.matchPercent) || 0,
          }))
        );
      } catch {
        // No matches is a normal state here, not an error to show.
        if (!cancelled) setPicks([]);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [bookingReturn]);

  // She started a job request signed out; her draft is waiting on the form.
  // Normally sign-in skips onboarding on that path (the form posts the draft
  // at once), so she is only here when the "post it after sign-in" flag was
  // missing or had expired. If it is still set, `?post=1` has the form post
  // the saved draft once (the flag is cleared when it does); otherwise the
  // form opens with her draft filled in and she posts it herself. Either way
  // there is exactly one post, and nothing here sends her back to onboarding.
  const jobReturn = redirectTo.startsWith(JOB_FORM_PATH);
  const [jobHref, setJobHref] = useState<string>(JOB_FORM_PATH);
  useEffect(() => {
    // Read after mount: localStorage does not exist during prerender.
    if (jobReturn) setJobHref(isJobPostPending() ? JOB_FORM_POST_PATH : JOB_FORM_PATH);
  }, [jobReturn]);
  // Customer jobs are switched off in some markets (Turkey, for now): the
  // single rule in src/lib/jobs.ts decides, for her country AND her city
  // (r28: a Turkish city with no country saved still offered it). Without
  // it, "Find an appointment" is the one action and leads.
  const showPostJob = Boolean(country) && jobsOfferedTo({ country, city }) && !jobReturn;
  const chips = [
    ...services.slice(0, 4).map((service) => ({ label: categoryLabel(service), place: false })),
    ...(city ? [{ label: city, place: true }] : []),
  ];

  return (
    <main className="min-h-screen bg-[#f7f7f7] px-4 py-8 md:py-14" data-onboarding-finish="">
      <div className="mx-auto max-w-3xl">
        <section className="rounded-3xl bg-white p-6 text-center shadow-sm md:p-10">
          <div className="relative mx-auto mb-5 h-24 w-24 overflow-hidden rounded-full ring-2 ring-accent ring-offset-4 ring-offset-white">
            <Image src="/customer_auth_model.jpg" alt="" fill sizes="96px" preload fetchPriority="high" className="object-cover" />
          </div>
          <p className="eyebrow mb-2">{t("finish.eyebrow")}</p>
          <h1 ref={headingRef} tabIndex={-1} className="font-playfair text-3xl font-bold text-black outline-none md:text-5xl">
            {firstName ? t("finish.titleNamed", { name: firstName }) : t("finish.title")}
          </h1>
          <p className="mx-auto mt-3 max-w-md text-gray-600">{bookingReturn ? t("finish.bodyBooking") : t("finish.body")}</p>

          {!bookingReturn && chips.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t("finish.basedOn")}</span>
              {chips.map((chip, index) => (
                <span key={`${chip.label}-${index}`} className="inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-50 px-3 py-1 text-xs font-semibold text-gray-700">
                  {chip.place && <MapPin size={12} aria-hidden="true" />}
                  {chip.label}
                </span>
              ))}
            </div>
          )}

          {bookingReturn ? (
            <div className="mt-8">
              <button
                type="button"
                onClick={go}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-black px-7 font-bold text-white transition sm:w-auto btn-hover"
              >
                {t("finish.cta.booking")} <ArrowRight size={18} aria-hidden="true" />
              </button>
              <p className="mt-3 text-sm text-gray-500" role="status">{t("finish.bookingNote")}</p>
            </div>
          ) : (
            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              {jobReturn && (
                <Link
                  href={jobHref}
                  className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-black px-7 font-bold text-white transition btn-hover"
                >
                  <ClipboardList size={18} aria-hidden="true" /> {t("finish.cta.job")}
                </Link>
              )}
              <Link
                href="/discover"
                className={`inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-7 font-bold transition btn-hover ${jobReturn ? "border border-black text-black" : "bg-black text-white"}`}
              >
                <Search size={18} aria-hidden="true" /> {t("finish.cta.find")}
              </Link>
              {showPostJob && (
                <Link
                  href="/customer/jobs/new"
                  className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-black px-7 font-bold text-black transition btn-hover"
                >
                  <ClipboardList size={18} aria-hidden="true" /> {t("finish.cta.postJob")}
                </Link>
              )}
            </div>
          )}
          {!bookingReturn && showPostJob && <p className="mt-3 text-sm text-gray-500">{t("finish.cta.postJobHint")}</p>}
        </section>

        {!bookingReturn && (
          <section className="mt-6" aria-labelledby="onboarding-picks-title" aria-busy={picks === null}>
            <h2 id="onboarding-picks-title" className="mb-3 px-1 font-playfair text-xl font-bold text-black md:text-2xl">
              {city ? t("finish.picksIn", { city }) : t("finish.picks")}
            </h2>
            {picks === null ? (
              <p className="rounded-2xl bg-white p-6 text-center text-sm text-gray-500 shadow-sm">{t("finish.loading")}</p>
            ) : picks.length === 0 ? (
              <div className="rounded-2xl border border-accent/40 bg-white p-6 text-center shadow-sm">
                <p className="font-bold text-gray-900">{t("finish.empty.title")}</p>
                <p className="mx-auto mt-1 max-w-md text-sm text-gray-600">{t("finish.empty.body")}</p>
              </div>
            ) : (
              <ul className="grid gap-3 md:grid-cols-3">
                {picks.map((pick) => (
                  <li key={pick.id} className="flex flex-col justify-between rounded-2xl bg-white p-5 shadow-sm">
                    <div>
                      <span className="inline-block rounded bg-accent/25 px-2.5 py-1 text-xs font-bold text-accent-ink">
                        {t("finish.match", { percent: pick.matchPercent })}
                      </span>
                      <p className="mt-3 font-playfair text-lg font-bold text-gray-900">{pick.businessName}</p>
                      <p className="mt-0.5 text-sm text-gray-600">
                        {[pick.primaryCategory ? categoryLabel(pick.primaryCategory) : "", pick.area || pick.city].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <Link
                      href={businessPath(pick)}
                      className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 text-sm font-bold text-black transition btn-hover"
                    >
                      {t("finish.view")} <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {!bookingReturn && !jobReturn && (
          <p className="mt-6 text-center">
            <button
              type="button"
              onClick={go}
              className="inline-flex min-h-[44px] items-center gap-2 px-3 text-sm font-semibold text-gray-600 underline decoration-gray-300 underline-offset-4 transition hover:text-black hover:decoration-black"
            >
              {t("finish.cta.account")} <ArrowRight size={15} aria-hidden="true" />
            </button>
          </p>
        )}
      </div>
    </main>
  );
}
