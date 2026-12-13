"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

/**
 * The step change in the business sign-up wizard and the customer onboarding:
 * the old step fades out and the new one slides in a few pixels from the side
 * it comes from (forward from the right, Back from the left). Short (0.22 s),
 * transform + opacity only, so nothing reflows and nothing jumps.
 * `mode="wait"` keeps one step in the layout at a time.
 *
 * Reduced motion: a plain cross-fade, no movement.
 *
 * Only the step BODY moves. The progress bar, the heading focus and the
 * entered answers live outside it (in the wizard's state), so Back and
 * Forward keep every answer.
 */
const variants = {
  enter: ({ dir, still }: { dir: number; still: boolean }) => ({ opacity: 0, x: still ? 0 : 16 * dir }),
  shown: { opacity: 1, x: 0 },
  leave: ({ dir, still }: { dir: number; still: boolean }) => ({ opacity: 0, x: still ? 0 : -16 * dir }),
};

export default function StepTransition({ stepKey, index, children }: { stepKey: string | number; /** The step's position, for the direction. Defaults to a numeric stepKey. */ index?: number; children: React.ReactNode }) {
  const still = useReducedMotion() ?? false;
  const position = typeof index === "number" ? index : typeof stepKey === "number" ? stepKey : 0;
  // Derived during render (no effect): which way the step moved.
  const [last, setLast] = useState(position);
  const [dir, setDir] = useState(1);
  if (last !== position) {
    setDir(position < last ? -1 : 1);
    setLast(position);
  }
  const custom = { dir, still };
  return (
    <AnimatePresence mode="wait" initial={false} custom={custom}>
      <motion.div
        key={stepKey}
        data-step-transition={String(stepKey)}
        custom={custom}
        variants={variants}
        initial="enter"
        animate="shown"
        exit="leave"
        transition={{ duration: still ? 0.12 : 0.22, ease: [0.16, 1, 0.3, 1] }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
