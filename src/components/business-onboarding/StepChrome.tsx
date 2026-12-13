"use client";

import { forwardRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * "Step 2 of 6 · Your business" with a segmented bar: done steps black, the
 * current one gold, the rest grey - the same bar as the customer onboarding. The heading takes
 * focus on every step change (so a screen reader announces the new step and
 * keyboard users start at the top), and the bar is a real progressbar.
 */
export const StepHeader = forwardRef<HTMLHeadingElement, { label: string; title: string; index: number; total: number; progressLabel: string; intro?: string }>(
  function StepHeader({ label, title, index, total, progressLabel, intro }, ref) {
    return (
      <div className="mb-6">
        <p className="text-sm font-semibold text-gray-600">{label}</p>
        <div role="progressbar" aria-label={progressLabel} aria-valuemin={1} aria-valuemax={total} aria-valuenow={index} aria-valuetext={label} className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
          {Array.from({ length: total }, (_, position) => (
            <span key={position} className={`h-1 transition-colors duration-300 motion-reduce:transition-none ${position < index - 1 ? "bg-black" : position === index - 1 ? "bg-accent" : "bg-black/10"}`} />
          ))}
        </div>
        <h1 ref={ref} tabIndex={-1} className="mt-5 font-playfair text-[2rem] leading-tight outline-none focus:outline-none focus-visible:outline-none">{title}</h1>
        {intro && <p className="mt-2 text-base text-gray-600">{intro}</p>}
      </div>
    );
  },
);

/** Back (left), Continue (right) and, where allowed, "Skip for now". */
export function StepActions({
  backLabel,
  continueLabel,
  skipLabel,
  onBack,
  onSkip,
  busy,
  busyLabel,
}: {
  backLabel?: string;
  continueLabel: string;
  skipLabel?: string;
  onBack?: () => void;
  onSkip?: () => void;
  busy: boolean;
  busyLabel: string;
}) {
  return (
    <div className="mt-8 border-t border-gray-200 pt-6">
      <div className="flex items-center justify-between gap-3">
        {onBack && backLabel ? (
          <button type="button" onClick={onBack} disabled={busy} className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-4 font-semibold text-gray-800 disabled:opacity-50 btn-hover">
            <ChevronLeft size={18} aria-hidden="true" /> {backLabel}
          </button>
        ) : <span />}
        <button type="submit" disabled={busy} className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-black px-5 font-bold text-white disabled:opacity-60 sm:flex-none sm:px-8 btn-hover">
          {busy ? busyLabel : continueLabel} {!busy && <ChevronRight size={18} aria-hidden="true" />}
        </button>
      </div>
      {onSkip && skipLabel && (
        <div className="mt-3 text-center">
          <button type="button" onClick={onSkip} disabled={busy} className="inline-flex min-h-[44px] items-center px-3 text-sm font-semibold text-gray-700 underline underline-offset-4 hover:text-black disabled:opacity-50">
            {skipLabel}
          </button>
        </div>
      )}
    </div>
  );
}

/** A plain banner at the top of a step: what went wrong, in words. */
export function StepAlert({ message, children }: { message: string; children?: React.ReactNode }) {
  if (!message) return null;
  return (
    <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800">
      <p>{message}</p>
      {children}
    </div>
  );
}
