"use client";

import { useEffect, useRef, useState } from "react";
import { startLoadWatchdog } from "@/lib/loadWatchdog";

/**
 * While `loading` is true: retry once after a while, then report `stalled`
 * so the page can say so and offer "Try again" (src/lib/loadWatchdog.ts).
 * `tryAgain` runs the retry at once and starts the watch over.
 */
export function useLoadWatchdog(loading: boolean, retry: () => void): { stalled: boolean; tryAgain: () => void } {
  const [stalled, setStalled] = useState(false);
  const [round, setRound] = useState(0);
  const retryRef = useRef(retry);
  useEffect(() => {
    retryRef.current = retry;
  }, [retry]);

  useEffect(() => {
    if (!loading) return;
    return startLoadWatchdog({
      onRetry: () => retryRef.current(),
      onStall: () => setStalled(true),
    });
  }, [loading, round]);

  return {
    stalled: loading && stalled,
    tryAgain: () => {
      setStalled(false);
      setRound((value) => value + 1);
      retryRef.current();
    },
  };
}
