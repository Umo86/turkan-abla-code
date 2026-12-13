"use client";

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Sparkles, X } from "lucide-react";
import { confettiPieces, type ConfettiPiece } from "@/lib/delight";

/**
 * The business celebration (end of sign-up, and going live): a black and gold
 * card IN THE PAGE FLOW with a short burst of gold pieces inside it.
 *
 * Why in-flow and not an overlay: the earlier full-screen moment covered the
 * finish buttons for about three seconds. This card is part of the layout -
 * the pieces are clipped to the card (overflow-hidden) and ignore the pointer
 * - so it can never sit on top of a button, at any screen size. It does not
 * take focus; its words are a polite status for screen readers.
 *
 * Reduced motion: no pieces, no movement - the card simply appears.
 */
export default function InlineCelebration({
  title,
  body,
  dismissLabel,
  seed = 1,
  kind,
}: {
  title: string;
  body: string;
  dismissLabel: string;
  seed?: number;
  kind: "signup" | "live";
}) {
  const reduced = useReducedMotion() ?? false;
  const [open, setOpen] = useState(true);
  const pieces = useMemo(() => (reduced ? [] : confettiPieces(28, seed * 7919)), [reduced, seed]);
  if (!open) return null;
  return (
    <motion.div
      role="status"
      data-celebration={kind}
      className="relative mb-5 overflow-hidden rounded-2xl border border-accent/60 bg-black px-5 py-5 pr-14 text-white sm:px-6"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0.15 : 0.35, ease: "easeOut" }}
    >
      {pieces.length > 0 && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {pieces.map((piece, index) => <Piece key={index} piece={piece} />)}
        </div>
      )}
      <div className="relative flex items-start gap-3">
        <Sparkles size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
        <div>
          <p className="font-playfair text-xl font-bold leading-snug text-white sm:text-2xl">{title}</p>
          <p className="mt-1 text-sm leading-relaxed text-white/85 sm:text-base">{body}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label={dismissLabel}
        className="absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-full text-white/70 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </motion.div>
  );
}

/** One gold piece, rising from the card's lower edge and fading inside it. */
function Piece({ piece }: { piece: ConfettiPiece }) {
  const style =
    piece.shape === "ribbon"
      ? { width: Math.max(2, Math.round(piece.size * 0.4)), height: Math.round(piece.size * 1.8), borderRadius: 1 }
      : piece.shape === "dot"
        ? { width: piece.size, height: piece.size, borderRadius: 9999 }
        : piece.shape === "diamond"
          ? { width: piece.size, height: piece.size, borderRadius: 1 }
          : { width: piece.size, height: Math.round(piece.size * 1.4), borderRadius: "80% 0 80% 0" };
  const left = `${Math.round((piece.dx + 0.5) * 100)}%`;
  const rise = Math.round(40 + piece.distance * 0.25);
  return (
    <motion.span
      className="absolute bottom-0 block will-change-transform"
      style={{ ...style, left, backgroundColor: piece.colour }}
      initial={{ y: 12, opacity: 0, rotate: 0 }}
      animate={{ y: [12, -rise, -rise * 0.8], opacity: [0, 1, 0], rotate: piece.rotate }}
      transition={{ duration: piece.duration * 0.8, delay: piece.delay, ease: "easeOut", times: [0, 0.5, 1] }}
    />
  );
}
