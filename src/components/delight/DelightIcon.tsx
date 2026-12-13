"use client";

import { motion } from "framer-motion";
import type { DelightIcon as DelightIconName } from "@/lib/delight";

/**
 * The small animated mark at the start of a pill: a tick that draws itself, a
 * heart that pops, or a sparkle that twinkles. Pure SVG, transform and
 * stroke-dash only, so it costs nothing on a mid-range phone.
 *
 * `animated={false}` (reduced motion, or a neutral confirmation) renders the
 * finished shape with no movement at all.
 */
export default function DelightIcon({ name, animated, size = 22 }: { name: DelightIconName; animated: boolean; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": true, focusable: false } as const;

  if (name === "calm") {
    // Neutral confirmations: a plain tick, no gold, never animated.
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9.25" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" />
        <path d="M7.75 12.4l2.85 2.85 5.65-6" stroke="rgba(255,255,255,0.85)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (name === "check") {
    return (
      <svg {...common}>
        <motion.circle
          cx="12"
          cy="12"
          r="9.25"
          stroke="var(--accent)"
          strokeWidth="1.5"
          initial={animated ? { pathLength: 0, opacity: 0 } : false}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.45, ease: "easeOut" }}
        />
        <motion.path
          d="M7.75 12.4l2.85 2.85 5.65-6"
          stroke="var(--accent)"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={animated ? { pathLength: 0 } : false}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.35, delay: animated ? 0.3 : 0, ease: "easeOut" }}
        />
      </svg>
    );
  }

  if (name === "heart") {
    return (
      <motion.svg
        {...common}
        initial={animated ? { scale: 0.3, opacity: 0 } : false}
        animate={animated ? { scale: [0.3, 1.25, 0.95, 1], opacity: 1 } : { scale: 1, opacity: 1 }}
        transition={{ duration: 0.6, ease: "easeOut", times: [0, 0.5, 0.78, 1] }}
      >
        <path
          d="M12 20.3s-7.2-4.35-7.2-9.6A4.2 4.2 0 0 1 9 6.5c1.25 0 2.35.6 3 1.55.65-.95 1.75-1.55 3-1.55a4.2 4.2 0 0 1 4.2 4.2c0 5.25-7.2 9.6-7.2 9.6Z"
          fill="var(--accent)"
        />
      </motion.svg>
    );
  }

  // sparkle
  return (
    <svg {...common}>
      <motion.path
        d="M11 3.5c.5 4.1 2.4 6 6.5 6.5-4.1.5-6 2.4-6.5 6.5-.5-4.1-2.4-6-6.5-6.5 4.1-.5 6-2.4 6.5-6.5Z"
        fill="var(--accent)"
        style={{ transformOrigin: "11px 10px" }}
        initial={animated ? { scale: 0, rotate: -45, opacity: 0 } : false}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      />
      <motion.path
        d="M18.5 14.5c.25 1.9 1.1 2.75 3 3-1.9.25-2.75 1.1-3 3-.25-1.9-1.1-2.75-3-3 1.9-.25 2.75-1.1 3-3Z"
        fill="var(--accent-light)"
        style={{ transformOrigin: "18.5px 17.5px" }}
        initial={animated ? { scale: 0, opacity: 0 } : false}
        animate={animated ? { scale: [0, 1.2, 1], opacity: 1 } : { scale: 1, opacity: 1 }}
        transition={{ duration: 0.45, delay: animated ? 0.28 : 0, ease: "easeOut" }}
      />
    </svg>
  );
}
