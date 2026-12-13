"use client";

import { useEffect, useRef, useState } from "react";
import { UserCheck } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { answerKeptDetails } from "@/lib/verifyLaterClient";

/**
 * "Check your details" (was "Is this you?") - shown once the email is confirmed in the browser that
 * started the account. That browser may be a shared computer, so nothing the
 * earlier person added is used until she answers: held jobs stay held,
 * marketing consent is not synced and no welcome email goes.
 *
 *   Yes, these are mine -> jobs released, consent synced (server: confirm_keep)
 *   No, start fresh  -> the same guarded wipe as another device (start_fresh)
 *
 * One small card, 390px-friendly, focus moves to its heading when it appears.
 */
export default function KeepDetailsConfirm({
  firstName,
  jobCategory,
  onDone,
}: {
  firstName: string;
  jobCategory: string;
  onDone: (result: { outcome: "kept" | "wiped" | "refused"; releasedJobs: number }) => void;
}) {
  const t = useT(verifyMessages);
  const tHome = useT(homeMessages);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const categoryKey = jobCategory ? categoryLabelKey(jobCategory) : null;
  const parts = [
    firstName ? t("keep.firstName", { name: firstName }) : "",
    jobCategory ? t("keep.job", { category: categoryKey ? tHome(categoryKey) : jobCategory }) : "",
  ].filter(Boolean);
  const details = parts.length > 0 ? parts.join(", ") : t("keep.profile");

  const answer = async (keep: boolean) => {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await answerKeptDetails(keep);
    setBusy(false);
    if (!result.ok) {
      setError(t("keep.failed"));
      return;
    }
    onDone({ outcome: result.outcome, releasedJobs: result.releasedJobs });
  };

  return (
    <section
      aria-labelledby="keep-details-title"
      data-keep-confirm
      className="rounded-xl border border-gray-200 bg-white px-4 py-4 text-gray-900 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <UserCheck className="mt-1 h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 id="keep-details-title" ref={headingRef} tabIndex={-1} className="text-base font-bold outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2">
            {t("keep.title")}
          </h2>
          <p className="mt-1 text-sm">{t("keep.body", { details })}</p>
          {/* One short line on why we ask, for everyone (r27: without it the
              question read as an accusation to an honest new customer). */}
          <p className="mt-1 text-xs text-gray-600">{t("keep.note")}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => void answer(true)}
          disabled={busy}
          aria-busy={busy || undefined}
          className="min-h-[44px] flex-1 rounded-lg bg-black px-4 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 disabled:opacity-60 btn-hover"
        >
          {busy ? t("keep.working") : t("keep.yes")}
        </button>
        <button
          type="button"
          onClick={() => void answer(false)}
          disabled={busy}
          className="min-h-[44px] flex-1 rounded-lg border border-gray-300 px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 disabled:opacity-60 btn-hover"
        >
          {t("keep.no")}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </section>
  );
}
