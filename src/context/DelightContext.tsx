"use client";

/**
 * The customer "delight" system: ONE place that shows the small thank-you pill
 * and the bigger milestone moments, so every page triggers them the same way:
 *
 *   const { celebrate } = useDelight();
 *   ...after the server has confirmed the action...
 *   celebrate("review_submitted");
 *
 * Mounted once, in the root layout. It is deliberately inert until a
 * CUSTOMER-facing page calls it - nothing in the business dashboard, the staff
 * area or the admin triggers a moment, and nothing should.
 *
 * What the provider owns:
 *  - the queue (one moment at a time, duplicates dropped - src/lib/delight.ts);
 *  - the timer, including pausing while a big moment is hovered or focused;
 *  - the polite live region that announces the message to screen readers. It
 *    is always in the DOM (an empty region that is filled later is announced;
 *    one that is inserted together with its text often is not);
 *  - the "after navigation" hand-off for success paths that end in a full page
 *    load.
 *
 * The visuals are a separate chunk (src/components/delight/DelightLayer.tsx),
 * loaded the first time a moment is shown, so pages that never celebrate pay
 * for a context and an empty <div>.
 *
 * Call it ONLY on real success, and never for a sad action: a cancellation
 * uses the `neutral` moment "booking_cancelled", which has no animation.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";

import { useT } from "@/context/LocaleContext";
import { delightMessages } from "@/lib/i18n/messages/delight";
import { onAccountReset } from "@/lib/accountScope";
import {
  DELIGHT_MOMENTS,
  EMPTY_QUEUE,
  FLASH_STORAGE_KEY,
  advanceDelight,
  claimOnce,
  enqueueDelight,
  hasClaimedOnce,
  messageKeysFor,
  nextVariantIndex,
  parseFlash,
  presentationFor,
  serializeFlash,
  stripEmoji,
  type DelightAction,
  type DelightKey,
  type DelightQueueState,
  type DelightRequest,
  type DelightVars,
  type StorageLike,
} from "@/lib/delight";

const DelightLayer = dynamic(() => import("@/components/delight/DelightLayer"), { ssr: false });

export interface CelebrateOptions {
  /** Values for placeholders in the message, e.g. `{ points: 50 }`. */
  vars?: DelightVars;
  /**
   * Show this moment at most once EVER for this id (persisted). Use a stable id
   * that includes who or what it is about, e.g. `first_booking:<customerId>`.
   */
  once?: string;
  /** A next-step button, big moments only. */
  action?: DelightAction;
}

export type DelightMessageKey = keyof (typeof delightMessages)["en"];

/** What the visual layer needs to draw the moment on screen. */
export interface DelightView {
  request: DelightRequest;
  title: string;
  body: string | null;
  actionLabel: string | null;
}

interface DelightContextValue {
  /** Shows a moment now. Returns false when it was dropped (duplicate, or a once-only moment already seen). */
  celebrate: (key: DelightKey, options?: CelebrateOptions) => boolean;
  /** Stores a moment for the NEXT page, for success paths that end in a full page load. */
  celebrateAfterNavigation: (key: DelightKey, options?: Omit<CelebrateOptions, "action">) => void;
  /** Has a once-only id already been used? (For choosing between a "first" and a "later" moment.) */
  hasCelebratedOnce: (id: string) => boolean;
  /** Marks a once-only id as used without showing anything. */
  markCelebratedOnce: (id: string) => void;
}

const noop: DelightContextValue = {
  celebrate: () => false,
  celebrateAfterNavigation: () => {},
  hasCelebratedOnce: () => false,
  markCelebratedOnce: () => {},
};

const DelightContext = createContext<DelightContextValue>(noop);

/** Safe everywhere: outside the provider (the pre-launch holding page) every call is a no-op. */
export function useDelight(): DelightContextValue {
  return useContext(DelightContext);
}

const LAST_VARIANT_KEY = "ta_delight_last";

function safeStorage(kind: "local" | "session"): StorageLike | null {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    // Storage disabled (private mode, blocked cookies): the in-memory fallbacks take over.
    return null;
  }
}

export function DelightProvider({ children }: { children: ReactNode }) {
  const t = useT(delightMessages);
  const [queue, setQueue] = useState<DelightQueueState>(EMPTY_QUEUE);
  // The layer chunk is requested on the first moment and then stays mounted, so
  // exit animations can finish and later moments appear instantly.
  const [layerWanted, setLayerWanted] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const queueRef = useRef(queue);
  const nextId = useRef(1);
  const lastVariant = useRef<Partial<Record<DelightKey, number>> | null>(null);

  const readLastVariants = useCallback(() => {
    if (lastVariant.current) return lastVariant.current;
    let stored: Partial<Record<DelightKey, number>> = {};
    try {
      const raw = safeStorage("local")?.getItem(LAST_VARIANT_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (parsed && typeof parsed === "object") stored = parsed as Partial<Record<DelightKey, number>>;
    } catch {
      // A corrupt value just means the rotation starts over.
    }
    lastVariant.current = stored;
    return stored;
  }, []);

  const celebrate = useCallback(
    (key: DelightKey, options?: CelebrateOptions) => {
      const spec = DELIGHT_MOMENTS[key];
      if (!spec) return false;
      if (options?.once && hasClaimedOnce(options.once, safeStorage("local"))) return false;

      const variants = readLastVariants();
      const variant = nextVariantIndex(spec.variants, variants[key]);
      const request: DelightRequest = {
        id: nextId.current++,
        key,
        variant,
        ...(options?.vars ? { vars: options.vars } : {}),
        ...(options?.action && spec.level === "big" ? { action: options.action } : {}),
      };

      const next = enqueueDelight(queueRef.current, request, Date.now());
      if (next === queueRef.current) return false; // duplicate - dropped
      queueRef.current = next;
      setQueue(next);
      setLayerWanted(true);

      // Only now, when it will really be shown, is the once-only id spent.
      if (options?.once) claimOnce(options.once, safeStorage("local"));
      variants[key] = variant;
      try {
        safeStorage("local")?.setItem(LAST_VARIANT_KEY, JSON.stringify(variants));
      } catch {
        // Rotation still works for this page from the ref.
      }
      return true;
    },
    [readLastVariants]
  );

  const celebrateAfterNavigation = useCallback((key: DelightKey, options?: Omit<CelebrateOptions, "action">) => {
    try {
      safeStorage("session")?.setItem(
        FLASH_STORAGE_KEY,
        serializeFlash({ key, ...(options?.vars ? { vars: options.vars } : {}), ...(options?.once ? { once: options.once } : {}) }, Date.now())
      );
    } catch {
      // Without session storage the message is simply not shown on the next page.
    }
  }, []);

  const hasCelebratedOnce = useCallback((id: string) => hasClaimedOnce(id, safeStorage("local")), []);
  const markCelebratedOnce = useCallback((id: string) => {
    claimOnce(id, safeStorage("local"));
  }, []);

  // r28: a moment queued for the account that just signed out (or was
  // replaced in this tab) is not shown to the next one.
  useEffect(() => onAccountReset(() => {
    queueRef.current = EMPTY_QUEUE;
    setQueue(EMPTY_QUEUE);
    setAnnouncement("");
  }), []);

  // Pick up a moment the previous page left behind.
  useEffect(() => {
    const storage = safeStorage("session");
    let raw: string | null = null;
    try {
      raw = storage?.getItem(FLASH_STORAGE_KEY) ?? null;
      if (raw) storage?.removeItem?.(FLASH_STORAGE_KEY);
    } catch {
      raw = null;
    }
    const flash = parseFlash(raw, Date.now());
    if (flash) celebrate(flash.key, { vars: flash.vars, once: flash.once });
  }, [celebrate]);

  // ---- Timing -------------------------------------------------------------
  const current = queue.current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remaining = useRef(0);
  const startedAt = useRef(0);

  const finish = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = advanceDelight(queueRef.current);
    queueRef.current = next;
    setQueue(next);
  }, []);

  const startTimer = useCallback(
    (ms: number) => {
      if (timer.current) clearTimeout(timer.current);
      remaining.current = ms;
      startedAt.current = Date.now();
      timer.current = setTimeout(finish, ms);
    },
    [finish]
  );

  const pause = useCallback(() => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    remaining.current = Math.max(600, remaining.current - (Date.now() - startedAt.current));
  }, []);

  const resume = useCallback(() => {
    if (timer.current || !queueRef.current.current) return;
    startTimer(remaining.current);
  }, [startTimer]);

  const currentId = current?.id ?? null;
  useEffect(() => {
    if (currentId === null) return;
    const request = queueRef.current.current;
    if (!request) return;
    // The duration does not depend on reduced motion (it is reading time), so
    // the provider does not need the media query; the layer applies it.
    startTimer(presentationFor(DELIGHT_MOMENTS[request.key].level, false, Boolean(request.action)).durationMs);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [currentId, startTimer]);

  // Escape closes whatever is showing. A listener rather than a focused
  // element, because a moment must never take focus.
  useEffect(() => {
    if (currentId === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [currentId, finish]);

  // ---- Copy ---------------------------------------------------------------
  const view = useMemo<DelightView | null>(() => {
    if (!current) return null;
    const keys = messageKeysFor(current.key, current.variant);
    return {
      request: current,
      title: t(keys.title as DelightMessageKey, current.vars),
      body: keys.body ? t(keys.body as DelightMessageKey, current.vars) : null,
      actionLabel: current.action ? t(current.action.labelKey as DelightMessageKey) : null,
    };
  }, [current, t]);

  useEffect(() => {
    // Cleared between moments so two identical lines in a row are both read.
    setAnnouncement(view ? stripEmoji([view.title, view.body].filter(Boolean).join(". ")) : "");
  }, [view]);

  const value = useMemo(
    () => ({ celebrate, celebrateAfterNavigation, hasCelebratedOnce, markCelebratedOnce }),
    [celebrate, celebrateAfterNavigation, hasCelebratedOnce, markCelebratedOnce]
  );

  return (
    <DelightContext.Provider value={value}>
      {children}
      {/* Polite: waits for the screen reader to finish what it is saying, and
          never moves focus. The visible pill is a duplicate, hidden from AT. */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-delight-live="">
        {announcement}
      </div>
      {layerWanted && <DelightLayer view={view} dismissLabel={t("dismiss")} onDismiss={finish} onPause={pause} onResume={resume} />}
    </DelightContext.Provider>
  );
}
