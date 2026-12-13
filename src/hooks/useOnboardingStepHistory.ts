"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Keeps the customer onboarding wizard's step in step with the browser, so
 * Back and Reload do what a person expects:
 *
 *  - RELOAD returns to the step she was looking at. The server remembers the
 *    furthest step saved, which is right after "Continue" but wrong after
 *    "Back" - so the step on screen is also kept in sessionStorage, per user.
 *  - The browser's BACK (and the Android back gesture) goes to the previous
 *    step instead of leaving the wizard. Each forward step is a history entry;
 *    the in-page Back button uses the same entries, so the two never disagree.
 *
 * Next.js integrates native pushState / replaceState calls with its router
 * (docs: "Using the native History API"); no URL changes here, only the state
 * object, so nothing re-renders on the server.
 *
 * It never lets a stored value move her FORWARD past what the server has
 * saved, and every storage / history call is wrapped: with either unavailable
 * the wizard simply behaves as it did before.
 */
export function useOnboardingStepHistory({
  step,
  setStep,
  ready,
  userId,
  total = 4,
  onNavigate,
}: {
  step: number;
  setStep: (step: number) => void;
  /** True once the saved profile (and with it the saved step) has loaded. */
  ready: boolean;
  userId: string | null | undefined;
  total?: number;
  /** Called when the step changes because of Back/Forward (to clear a stale error, say). */
  onNavigate?: () => void;
}): { goBack: () => void } {
  const storageKey = userId ? `ta_onboarding_step:${userId}` : null;
  const initialised = useRef(false);
  const restoreTried = useRef(false);
  const fromHistory = useRef(false);
  const lastStep = useRef(step);
  const stepRef = useRef(step);
  const onNavigateRef = useRef(onNavigate);

  useEffect(() => {
    stepRef.current = step;
    onNavigateRef.current = onNavigate;
  });

  useEffect(() => {
    if (!ready || !storageKey) return;

    // 1. First run after the profile loads: prefer the step she was on.
    if (!restoreTried.current) {
      restoreTried.current = true;
      const remembered = readNumber(() => window.sessionStorage.getItem(storageKey));
      if (remembered !== null && remembered >= 1 && remembered < step) {
        setStep(remembered);
        return; // this effect runs again with the restored step
      }
    }

    write(() => window.sessionStorage.setItem(storageKey, String(step)));

    if (!initialised.current) {
      // 2. Tag the entry we are on. A reload keeps the depth it already had.
      initialised.current = true;
      lastStep.current = step;
      write(() => window.history.replaceState({ taOnboardingStep: step, taOnboardingDepth: depthOf(window.history.state) }, ""));
      return;
    }

    if (fromHistory.current) {
      // 3a. The browser moved us; the entry already exists.
      fromHistory.current = false;
    } else if (step > lastStep.current) {
      // 3b. Forward by a button: a new entry, so browser Back returns here.
      write(() => window.history.pushState({ taOnboardingStep: step, taOnboardingDepth: depthOf(window.history.state) + 1 }, ""));
    } else if (step < lastStep.current) {
      // 3c. Back by the in-page button with no entry behind us to return to.
      write(() => window.history.replaceState({ taOnboardingStep: step, taOnboardingDepth: depthOf(window.history.state) }, ""));
    }
    lastStep.current = step;
  }, [ready, step, storageKey, setStep]);

  useEffect(() => {
    if (!ready) return;
    const onPop = (event: PopStateEvent) => {
      const target = stepOf(event.state);
      if (target === null || target < 1 || target > total || target === stepRef.current) return;
      fromHistory.current = true;
      onNavigateRef.current?.();
      setStep(target);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [ready, setStep, total]);

  const goBack = useCallback(() => {
    const current = stepRef.current;
    if (current <= 1) return;
    let viaHistory = false;
    try {
      // Only when the entry behind this one is ours - otherwise history.back()
      // would leave the wizard altogether.
      viaHistory = depthOf(window.history.state) > 0 && stepOf(window.history.state) === current;
      if (viaHistory) window.history.back();
    } catch {
      viaHistory = false;
    }
    if (!viaHistory) setStep(current - 1);
  }, [setStep]);

  return { goBack };
}

/** Forget the remembered step (onboarding finished). */
export function clearOnboardingStepMemory(userId: string | null | undefined): void {
  if (!userId) return;
  write(() => window.sessionStorage.removeItem(`ta_onboarding_step:${userId}`));
}

function stepOf(state: unknown): number | null {
  const value = (state as { taOnboardingStep?: unknown } | null)?.taOnboardingStep;
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function depthOf(state: unknown): number {
  const value = (state as { taOnboardingDepth?: unknown } | null)?.taOnboardingDepth;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

function readNumber(read: () => string | null): number | null {
  try {
    const raw = read();
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isInteger(value) ? value : null;
  } catch {
    return null;
  }
}

function write(action: () => void): void {
  try {
    action();
  } catch {
    // Storage or history unavailable (private mode, sandboxed frame): carry on without it.
  }
}
