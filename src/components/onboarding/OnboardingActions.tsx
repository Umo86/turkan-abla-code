"use client";

import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";

import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { customerMessages } from "@/lib/i18n/messages/customer";
import { onboardingFlowMessages } from "@/lib/i18n/messages/onboardingFlow";

const messages = mergeMessages(mergeMessages(commonMessages, customerMessages), onboardingFlowMessages);

/**
 * Back / Skip / Continue for the customer onboarding wizard.
 *
 *  - Every button is at least 48px tall.
 *  - "Skip" appears on every optional step (all but the first), so
 *    nothing optional can hold a new customer up.
 *  - On a phone the bar sticks to the bottom of the screen: step 2 is a long
 *    list of treatments and the way forward should not be a scroll away.
 *  - While the cookie banner is floating at the bottom (it publishes
 *    --cookie-banner-space), the bar sits just above it rather than under it.
 *  - The primary button is last in the DOM and on the right, where the thumb
 *    is; Back is first.
 */
export default function OnboardingActions({
  step,
  total = 4,
  saving,
  canSkip,
  onBack,
  onSkip,
  onContinue,
  onQuickFinish,
  onFinishBookingFirst,
}: {
  step: number;
  total?: number;
  saving: boolean;
  canSkip: boolean;
  onBack: () => void;
  onSkip: () => void;
  onContinue: () => void;
  /** Present only when the customer arrived from a half-made booking. */
  onQuickFinish?: () => void;
  onFinishBookingFirst?: () => void;
}) {
  const t = useT(messages);
  const last = step >= total;

  return (
    <div data-onboarding-actions="" className="sticky bottom-[var(--cookie-banner-space,0px)] z-10 -mx-6 -mb-6 mt-8 rounded-b-[2rem] border-t border-gray-100 bg-white/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur md:static md:mx-0 md:mb-0 md:rounded-none md:bg-transparent md:px-0 md:pb-0 md:pt-6 md:backdrop-blur-none">
      {(onFinishBookingFirst || onQuickFinish) && !last && (
        <button
          type="button"
          onClick={onFinishBookingFirst ?? onQuickFinish}
          disabled={saving}
          className="mb-3 min-h-[48px] w-full rounded-xl border border-black px-4 text-sm font-bold text-black transition disabled:opacity-50 md:mb-4 md:w-auto btn-hover"
        >
          {onFinishBookingFirst ? t("onboarding.finishBookingFirst") : t("flow.quickFinish")}
        </button>
      )}
      <div className="flex items-center gap-1 sm:gap-3">
        {/* No Back on the first step: there is nowhere to go back to. */}
        {step > 1 && (
          <button
            type="button"
            onClick={onBack}
            disabled={saving}
            data-onboarding-back=""
            className="flex min-h-[48px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 text-sm font-semibold text-gray-700 transition hover:text-black disabled:opacity-50 sm:px-4 sm:text-base"
          >
            <ChevronLeft size={18} aria-hidden="true" /> {t("action.back")}
          </button>
        )}
        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-1 sm:gap-3">
          {canSkip && (
            <button
              type="button"
              onClick={onSkip}
              disabled={saving}
              data-onboarding-skip=""
              className="min-h-[48px] min-w-[48px] shrink-0 whitespace-nowrap rounded-xl px-3 text-sm font-semibold text-gray-700 underline decoration-gray-300 underline-offset-4 transition hover:text-black hover:decoration-black disabled:opacity-50 sm:px-4 sm:text-base"
            >
              {t("flow.skip")}
            </button>
          )}
          <button
            type="button"
            onClick={onContinue}
            disabled={saving}
            data-onboarding-continue=""
            className="flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-black px-4 text-sm font-bold text-white transition disabled:opacity-50 sm:flex-none sm:px-7 sm:text-base btn-hover"
          >
            {saving ? t("action.saving") : last ? t("onboarding.finish") : step === 1 ? t("flow.more") : t("action.continue")}
            {last ? <Sparkles size={18} aria-hidden="true" className="hidden min-[400px]:block" /> : <ChevronRight size={18} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <p className="mt-3 hidden text-xs text-gray-500 md:block">{t("flow.savedNote")}</p>
    </div>
  );
}
