/**
 * A loading screen must never wait silently for ever (live test r24: the
 * business dashboard sat on its spinner after the sign-up wizard until the
 * page was reloaded by hand).
 *
 * While something is still loading: after `retryAfterMs` the load is retried
 * ONCE; if it is still not there `giveUpAfterMs` later, the page says so and
 * offers "Try again" (which starts the same cycle over).
 *
 * No React here, and the timers are injectable, so the timing is unit tested
 * (tests/r27-live-fixes.test.mjs).
 */

export const LOAD_RETRY_AFTER_MS = 8000;
export const LOAD_GIVE_UP_AFTER_MS = 7000;

export interface LoadWatchdogOptions {
  /** Called once, when the first wait runs out. */
  onRetry: () => void;
  /** Called when the wait after the retry runs out too. */
  onStall: () => void;
  retryAfterMs?: number;
  giveUpAfterMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** Starts the watch. Call the returned function as soon as the data arrives
 * (or the screen goes away): nothing fires after that. */
export function startLoadWatchdog(options: LoadWatchdogOptions): () => void {
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  let stopped = false;
  let handle: unknown = setTimer(() => {
    if (stopped) return;
    options.onRetry();
    handle = setTimer(() => {
      if (stopped) return;
      options.onStall();
    }, options.giveUpAfterMs ?? LOAD_GIVE_UP_AFTER_MS);
  }, options.retryAfterMs ?? LOAD_RETRY_AFTER_MS);
  return () => {
    stopped = true;
    clearTimer(handle);
  };
}
