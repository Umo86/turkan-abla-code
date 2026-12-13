"use client";

import dynamic from "next/dynamic";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import type { DelightView } from "@/context/DelightContext";
import { DELIGHT_MOMENTS, iconFor, presentationFor } from "@/lib/delight";
import DelightIcon from "./DelightIcon";

// The milestone moment (band + gold burst) is its own chunk: most visits only
// ever see the pill, and the pill should not wait for confetti code.
const DelightBurst = dynamic(() => import("./DelightBurst"), { ssr: false });

/**
 * Everything a moment draws on screen. Loaded on demand by DelightProvider.
 *
 * PLACEMENT of the small pill: top centre, on every screen size, just BELOW
 * the site navbar (75px tall on a phone, 91px from md up). It used to sit on
 * top of the navbar, covering the logo and the language switch and swallowing
 * a tap meant for them for two seconds. The bottom of
 * the viewport belongs to the cookie banner, the install prompt and the
 * sticky action bars, and the pill must never sit on the button the customer
 * needs next - which is almost always at the bottom or in the page body.
 *
 * ACCESSIBILITY: the pill is `aria-hidden` and cannot take focus - the polite
 * live region in the provider is what screen readers hear. A tap dismisses it;
 * so does Escape.
 */
export default function DelightLayer({
  view,
  dismissLabel,
  onDismiss,
  onPause,
  onResume,
}: {
  view: DelightView | null;
  dismissLabel: string;
  onDismiss: () => void;
  onPause: () => void;
  onResume: () => void;
}) {
  const reducedMotion = useReducedMotion() ?? false;
  const spec = view ? DELIGHT_MOMENTS[view.request.key] : null;
  const presentation = spec && view ? presentationFor(spec.level, reducedMotion, Boolean(view.request.action)) : null;
  const pill = view && spec && presentation && !presentation.fullWidth ? { view, spec, presentation } : null;
  const burst = view && presentation?.fullWidth ? view : null;

  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-[80] flex justify-center px-4 pt-[calc(env(safe-area-inset-top)+5.25rem)] md:pt-[calc(env(safe-area-inset-top)+6.5rem)]"
        data-delight-layer=""
      >
        <AnimatePresence mode="wait">
          {pill && (
            <motion.div
              key={pill.view.request.id}
              aria-hidden="true"
              data-delight="small"
              data-delight-key={pill.view.request.key}
              onClick={onDismiss}
              // Opacity only under reduced motion; a short drop-in otherwise.
              initial={pill.presentation.motion ? { opacity: 0, y: -14, scale: 0.96 } : { opacity: 0 }}
              animate={pill.presentation.motion ? { opacity: 1, y: 0, scale: 1 } : { opacity: 1 }}
              exit={pill.presentation.motion ? { opacity: 0, y: -8, scale: 0.98 } : { opacity: 0 }}
              transition={{ duration: 0.28, ease: "easeOut" }}
              // 1.75rem corners: a full pill on one line, a soft card if a long
              // (usually Turkish) line wraps to two. `text-wrap: balance` keeps
              // an emoji from being left alone on the second line.
              className={`pointer-events-auto flex max-w-[min(22rem,calc(100vw-4rem))] cursor-pointer items-center gap-2.5 rounded-[1.75rem] bg-black py-2.5 pl-3 pr-4 text-sm font-semibold leading-snug text-white shadow-[0_10px_30px_rgba(0,0,0,0.28)] ring-1 [text-wrap:balance] sm:max-w-md ${
                pill.spec.level === "neutral" ? "ring-white/15" : "ring-accent/45"
              }`}
            >
              <span className="shrink-0">
                <DelightIcon name={iconFor(pill.view.request.key, pill.view.title)} animated={pill.presentation.motion} />
              </span>
              <span>{pill.view.title}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {burst && (
          <DelightBurst
            key={burst.request.id}
            view={burst}
            reducedMotion={reducedMotion}
            dismissLabel={dismissLabel}
            onDismiss={onDismiss}
            onPause={onPause}
            onResume={onResume}
          />
        )}
      </AnimatePresence>
    </>
  );
}
