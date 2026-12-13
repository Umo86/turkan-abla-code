"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * A real modal for a hand-made pop-up (r54 E9): focus moves into it, Tab and
 * Shift+Tab stay inside it, Escape closes it, and focus goes back to the
 * control that opened it. The caller adds role="dialog", aria-modal="true"
 * and aria-labelledby on the element `ref` points to.
 */
export function useModalDialog(ref: RefObject<HTMLElement | null>, onClose: () => void, open = true) {
  const latestClose = useRef(onClose);
  useEffect(() => {
    latestClose.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const opener = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const focusables = () =>
      ref.current
        ? Array.from(
            ref.current.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
            ),
          )
        : [];
    // First focusable (the close button), else the dialog itself.
    const first = focusables()[0];
    if (first) first.focus();
    else ref.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        latestClose.current();
        return;
      }
      if (event.key !== "Tab" || !ref.current) return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const head = items[0];
      const tail = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === head || !ref.current.contains(active))) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && (active === tail || !ref.current.contains(active))) {
        event.preventDefault();
        head.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener && typeof opener.focus === "function" && opener.isConnected) opener.focus();
    };
  }, [open, ref]);
}
