"use client";

import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";

/**
 * The one loading screen of the three dashboards (business, customer, staff).
 * A spinner while waiting; once the watchdog gives up (useLoadWatchdog), a
 * short message and "Try again" instead of a spinner that never ends.
 */
export default function DashboardLoading({ label, stalled, onTryAgain }: { label: string; stalled: boolean; onTryAgain: () => void }) {
  const t = useT(commonMessages);
  if (stalled) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-6">
        <div role="alert" className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-sm" data-testid="dashboard-load-stalled">
          <h1 className="font-playfair text-xl font-bold">{t("load.slow.title")}</h1>
          <p className="mt-2 text-sm text-gray-600">{t("load.slow.body")}</p>
          <button
            type="button"
            onClick={onTryAgain}
            className="mt-5 min-h-[48px] w-full rounded-xl bg-accent px-5 font-bold text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black btn-hover-gold"
          >
            {t("action.retry")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div role="status" aria-live="polite" className="flex min-h-screen items-center justify-center bg-gray-50">
      <div className="h-10 w-10 animate-spin rounded-full border-t-2 border-accent" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
