"use client";

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, X } from "lucide-react";

import type { DelightView } from "@/context/DelightContext";
import { confettiPieces, iconFor, presentationFor, DELIGHT_MOMENTS, type ConfettiPiece } from "@/lib/delight";
import DelightIcon from "./DelightIcon";

/**
 * A milestone moment: a full-width black band with a serif headline, one line
 * underneath, and a short burst of gold, cream and white pieces behind it.
 *
 * Design notes:
 *  - Black, gold and white only. No rainbow confetti, nothing that spins for
 *    longer than the moment itself, nothing that could be read as a spinner.
 *  - It is NOT a dialog: it never takes focus and never traps it. It leaves by
 *    itself after about three seconds, or at once on a tap anywhere, Escape, or
 *    the close button. The countdown pauses while focus is inside the band
 *    or the pointer is on one of its two buttons, so the next-step button
 *    cannot vanish under a finger. It does NOT pause for a pointer merely
 *    resting on the band: the mouse is usually still where "Confirm" was,
 *    which is exactly where the band appears.
 *  - Every animated property is transform or opacity, the layer is `fixed`, and
 *    nothing here changes layout - no shift, no jank on a mid-range phone.
 *  - Reduced motion: no pieces, no shimmer, no countdown line, no movement.
 *    The band simply fades in and out.
 */
export default function DelightBurst({
  view,
  reducedMotion,
  dismissLabel,
  onDismiss,
  onPause,
  onResume,
}: {
  view: DelightView;
  reducedMotion: boolean;
  dismissLabel: string;
  onDismiss: () => void;
  onPause: () => void;
  onResume: () => void;
}) {
  const { request, title, body, actionLabel } = view;
  const spec = DELIGHT_MOMENTS[request.key];
  const presentation = presentationFor(spec.level, reducedMotion, Boolean(request.action));
  // Seeded by the request, so a moment keeps its layout across re-renders.
  const pieces = useMemo(() => (presentation.confetti ? confettiPieces(40, request.id * 7919) : []), [presentation.confetti, request.id]);

  // If someone tabs into the band and then closes it, give focus back to where
  // they were, rather than dropping it at the top of the document.
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const focusInside = useRef(false);
  useEffect(() => {
    return () => {
      if (focusInside.current) returnFocusTo.current?.focus?.();
    };
  }, []);

  return (
    <motion.div
      data-delight="big"
      data-delight-key={request.key}
      className="fixed inset-0 z-[90] flex items-center justify-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      onClick={onDismiss}
    >
      <div aria-hidden="true" className="absolute inset-0 bg-black/55" />

      {/* The burst. Decorative, so hidden from assistive tech and from the pointer. */}
      {pieces.length > 0 && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {pieces.map((piece, index) => (
            <Piece key={index} piece={piece} />
          ))}
        </div>
      )}

      <motion.div
        className="relative w-full overflow-hidden border-y border-accent/60 bg-black px-6 py-10 text-center text-white shadow-2xl sm:py-14"
        initial={presentation.motion ? { opacity: 0, y: 16, scaleY: 0.9 } : false}
        animate={presentation.motion ? { opacity: 1, y: 0, scaleY: 1 } : undefined}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        onFocus={(event) => {
          if (!focusInside.current) returnFocusTo.current = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
          focusInside.current = true;
          onPause();
        }}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          focusInside.current = false;
          onResume();
        }}
      >
        {/* A single slow sheen across the band - the "shimmer". */}
        {presentation.motion && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-accent/15 to-transparent"
            initial={{ x: "0%" }}
            animate={{ x: "420%" }}
            transition={{ duration: 1.6, delay: 0.25, ease: "easeInOut" }}
          />
        )}

        <div className="relative mx-auto max-w-xl">
          <div aria-hidden="true" className="mb-5 flex items-center justify-center gap-3">
            <span className="h-px w-10 bg-accent/60 sm:w-16" />
            <DelightIcon name={iconFor(request.key, `${title} ${body ?? ""}`)} animated={presentation.motion} size={26} />
            <span className="h-px w-10 bg-accent/60 sm:w-16" />
          </div>
          <p className="font-playfair text-3xl font-bold leading-tight text-white sm:text-5xl">{title}</p>
          {body && <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-white/85 sm:text-lg">{body}</p>}
          {request.action && actionLabel && (
            <Link
              href={request.action.href}
              onMouseEnter={onPause}
              onMouseLeave={onResume}
              className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded bg-accent px-7 text-sm font-bold text-black transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black btn-hover-gold"
            >
              {actionLabel} <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          onMouseEnter={onPause}
          onMouseLeave={onResume}
          aria-label={dismissLabel}
          className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full text-white/70 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-black btn-hover"
        >
          <X size={18} aria-hidden="true" />
        </button>

        {/* How long is left, as a thinning gold line. Decorative. */}
        {presentation.motion && (
          <motion.div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-px origin-left bg-accent"
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: presentation.durationMs / 1000, ease: "linear" }}
          />
        )}
      </motion.div>
    </motion.div>
  );
}

function Piece({ piece }: { piece: ConfettiPiece }) {
  const shape =
    piece.shape === "ribbon"
      ? { width: Math.max(2, Math.round(piece.size * 0.4)), height: Math.round(piece.size * 1.9), borderRadius: 1 }
      : piece.shape === "dot"
        ? { width: piece.size, height: piece.size, borderRadius: 9999 }
        : piece.shape === "diamond"
          ? { width: piece.size, height: piece.size, borderRadius: 1 }
          : { width: piece.size, height: Math.round(piece.size * 1.5), borderRadius: "80% 0 80% 0" };
  // Up: a quick rise that settles back a little. Down: a slow drift, like a
  // petal. Both fade out before they could come back across the band.
  const up = piece.direction === "up";
  const y = up ? [0, -piece.distance, -piece.distance * 0.78] : [0, piece.distance * 0.5, piece.distance];
  const timing = { duration: piece.duration, delay: 0.1 + piece.delay };
  return (
    <motion.span
      className="absolute left-1/2 top-1/2 block will-change-transform"
      style={{ ...shape, backgroundColor: piece.colour }}
      initial={{ x: "0vw", y: 0, opacity: 0, scale: 0.4, rotate: piece.shape === "diamond" ? 45 : 0 }}
      animate={{
        x: ["0vw", `${(piece.dx * 78).toFixed(2)}vw`, `${(piece.dx * 100).toFixed(2)}vw`],
        y,
        opacity: [0, 1, 1, 0],
        scale: [0.4, 1, 1, 0.85],
        rotate: piece.rotate,
      }}
      transition={{
        ...timing,
        ease: "easeOut",
        x: { ...timing, times: [0, 0.45, 1], ease: "easeOut" },
        y: { ...timing, times: up ? [0, 0.42, 1] : [0, 0.4, 1], ease: up ? ["easeOut", "easeInOut"] : "easeOut" },
        opacity: { ...timing, times: [0, 0.1, 0.7, 1] },
        scale: { ...timing, times: [0, 0.14, 0.8, 1] },
      }}
    />
  );
}
