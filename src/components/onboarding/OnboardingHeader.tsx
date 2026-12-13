"use client";

import { useEffect, useRef } from "react";
import { LogOut } from "lucide-react";

import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { onboardingFlowMessages } from "@/lib/i18n/messages/onboardingFlow";

const messages = mergeMessages(commonMessages, onboardingFlowMessages);

export const ONBOARDING_STEP_NAME_KEYS = ["flow.step1.name", "flow.step2.name", "flow.step3.name", "flow.step4.name"] as const;

/**
 * The top of the customer onboarding wizard: "Step 2 of 4", the name of the
 * step, and a four-part progress bar.
 *
 * It replaces a large page heading that repeated on every step and pushed the
 * first question below the fold on a phone, and a bar that showed progress
 * without ever saying which step you were on.
 *
 * The bar is an ordered list, so a screen reader hears "list, 4 items" and, on
 * each, whether it is done or the current step (`aria-current="step"`).
 */
export default function OnboardingHeader({ step, total = 4, onSignOut }: { step: number; total?: number; onSignOut: () => void }) {
  const t = useT(messages);
  const names = ONBOARDING_STEP_NAME_KEYS.slice(0, total);
  const current = Math.min(total, Math.max(1, step));

  // A new step starts at its top. Step 2 is a long list on a phone, and without
  // this "Continue" would land her halfway down step 3.
  const previous = useRef(current);
  useEffect(() => {
    if (previous.current === current) return;
    previous.current = current;
    window.scrollTo({ top: 0 });
    // Continue is disabled while saving, which dropped focus to <body>; a
    // keyboard or screen-reader user then started the new step from the top of
    // the page. Put her on the new step's heading instead. r39: the step body
    // now animates in (StepTransition) after the old one has left, so wait
    // for THIS step's heading rather than focusing the departing one.
    let tries = 0;
    let timer = 0;
    const focusHeading = () => {
      const heading = document.querySelector<HTMLElement>(`main section [data-step-transition="${current}"] h2`) ?? (tries >= 12 ? document.querySelector<HTMLElement>("main section h2") : null);
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.classList.add("outline-none");
        heading.focus({ preventScroll: true });
        return;
      }
      tries += 1;
      timer = window.setTimeout(focusHeading, 50);
    };
    focusHeading();
    return () => window.clearTimeout(timer);
  }, [current]);

  return (
    <header className="mb-5 md:mb-8">
      <h1 className="sr-only">{t("flow.pageTitle")}</h1>
      <div className="flex items-center justify-between gap-3">
        {/* Polite live region: a screen reader hears the new step without focus moving. */}
        <p className="min-w-0 text-sm font-semibold text-gray-900" aria-live="polite" data-onboarding-step={current}>
          <span className="whitespace-nowrap uppercase tracking-[0.18em] text-accent-ink">{t("flow.stepOf", { step: current, total })}</span>
          <span className="mx-2 text-gray-300" aria-hidden="true">·</span>
          <span className="whitespace-nowrap font-playfair text-base font-bold">{t(names[current - 1])}</span>
        </p>
        <button
          type="button"
          onClick={onSignOut}
          aria-label={t("nav.signOut")}
          // The site navbar already shows "Sign out" from the lg breakpoint up; below that it is behind the menu.
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded px-2 text-sm font-semibold text-gray-600 transition hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black sm:px-3 lg:hidden"
        >
          {/* The words need the room the step name has on a phone; the icon alone stays, labelled. */}
          <LogOut size={17} aria-hidden="true" /> <span className="hidden sm:inline">{t("nav.signOut")}</span>
        </button>
      </div>

      <ol className="mt-2 grid gap-2" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }} aria-label={t("flow.progressLabel")}>
        {names.map((nameKey, index) => {
          const number = index + 1;
          const done = number < current;
          const active = number === current;
          return (
            <li key={nameKey} aria-current={active ? "step" : undefined}>
              <span className={`block h-1.5 rounded-full transition-colors duration-300 motion-reduce:transition-none ${done ? "bg-black" : active ? "bg-accent" : "bg-black/10"}`} />
              {/* Names under the bar from tablet up; on a phone the line above already names the step. */}
              <span className={`mt-2 hidden text-xs md:block ${active ? "font-bold text-black" : done ? "font-medium text-gray-600" : "text-gray-500"}`}>
                {number}. {t(nameKey)}
              </span>
              <span className="sr-only md:hidden">{number}. {t(nameKey)}</span>
              {(done || active) && <span className="sr-only"> ({t(done ? "flow.stepDone" : "flow.stepCurrent")})</span>}
            </li>
          );
        })}
      </ol>
    </header>
  );
}
