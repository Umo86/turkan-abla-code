"use client";

import { useEffect, useId, useRef } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";

/**
 * Styled yes/no confirmation - the in-app replacement for `window.confirm()`.
 *
 * Native dialogs clash with the design, and embedded webviews (in-app
 * browsers, some mobile shells) suppress them entirely, which makes the
 * action silently do nothing. DeleteConfirmationModal stays the right tool
 * for destructive deletes that deserve type-to-confirm friction; this one is
 * for everyday "are you sure?" moments like cancelling a booking.
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  busy = false,
  hideConfirm = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  /** Defaults to the shared "Yes, continue" / "Go back" pair in the caller's language. */
  confirmLabel?: string;
  cancelLabel?: string;
  /** Disables both buttons and spins the confirm while the action runs. */
  busy?: boolean;
  /** Only the "go back" button: the action is not possible (r56 R4). */
  hideConfirm?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  // Hooks run before the early return: an `if (!open) return null` above a hook
  // changes the hook count between renders.
  const t = useT(commonMessages);
  const titleId = useId();
  const messageId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // The latest props for the key handler, which is attached once per opening.
  const latest = useRef({ busy, onCancel });
  useEffect(() => {
    latest.current = { busy, onCancel };
  });

  // A real modal (final check r28): focus moves into it (to the safe choice,
  // "Go back"), Tab stays inside it, Escape is "Go back", and focus returns to
  // whatever opened it when it closes.
  useEffect(() => {
    if (!open) return;
    const opener = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (latest.current.busy) return;
        event.preventDefault();
        latest.current.onCancel();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const buttons = [...dialogRef.current.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
      if (buttons.length === 0) {
        event.preventDefault();
        return;
      }
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener && typeof opener.focus === "function" && opener.isConnected) opener.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        data-confirm-dialog
        className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200"
      >
        <div className="p-6 flex gap-3 items-start">
          <div className="w-10 h-10 bg-red-50 text-red-500 rounded-full flex items-center justify-center flex-shrink-0" aria-hidden="true">
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0">
            <h3 id={titleId} className="text-lg font-bold text-gray-900">{title}</h3>
            <p id={messageId} className="text-sm text-gray-600 mt-1">{message}</p>
          </div>
        </div>
        {/* Each label stays on one line: when both do not fit side by side
            (320px, "Evet, devam et") they stack instead of wrapping. */}
        <div className="flex flex-wrap gap-3 px-6 pb-6">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[44px] flex-1 basis-auto whitespace-nowrap px-4 py-3 bg-gray-100 text-gray-700 font-semibold rounded-xl transition disabled:opacity-50 btn-hover"
          >
            {cancelLabel ?? t("dialog.cancelDefault")}
          </button>
          {!hideConfirm && <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="min-h-[44px] flex-1 basis-auto whitespace-nowrap px-4 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy && <Loader2 size={16} className="animate-spin" />}
            {confirmLabel ?? t("dialog.confirmDefault")}
          </button>}
        </div>
      </div>
    </div>
  );
}
