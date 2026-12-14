"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import type { ComponentType, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { Lock, MoreHorizontal, X } from "lucide-react";

export interface MobileTab {
  id: string;
  label: string;
  /** Shorter wording for the bar itself; the "More" sheet uses `label`. */
  shortLabel?: string;
  icon: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  /** Shown once, marked: the plan does not include it (opens its lock card). */
  locked?: boolean;
}

/** A page outside the dashboard, listed at the bottom of the "More" sheet (r30: Help, Contact). */
export interface MobileSheetLink {
  href: string;
  label: string;
  icon: MobileTab["icon"];
}

export interface MobileTabGroup {
  /** Heading in the "More" sheet; omit for an untitled group. */
  label?: string;
  tabs: MobileTab[];
}

/**
 * The phone menu of the signed-in dashboards (the desktop sidebar is
 * `hidden md:flex` and this is `md:hidden`). r29: a fixed row of at most five
 * equal buttons - never a sideways scroller. When there are more tabs than
 * fit, the row shows `primaryIds` plus "More", which opens every tab under
 * its group heading in a focus-trapped sheet (Escape closes it and focus
 * returns to "More").
 *
 * r43: the bar is fixed to the BOTTOM of the screen (64px + the safe area),
 * where a thumb reaches it; the page leaves room for it with
 * `pb-[calc(64px+env(safe-area-inset-bottom))]`. Account actions (language,
 * Sign out) live at the end of the "More" sheet (`footer`).
 */
export default function MobileTabBar({
  groups,
  primaryIds,
  quickAction,
  active,
  onSelect,
  label,
  moreLabel = "More",
  moreTitle = "All sections",
  closeLabel = "Close",
  lockedLabel = "",
  links = [],
  footer,
}: {
  groups: MobileTabGroup[];
  /** The tabs that sit in the bar. Omit when every tab fits (five or fewer). */
  primaryIds?: string[];
  quickAction?: { label: string; run: () => void };
  active: string;
  onSelect: (id: string) => void;
  label: string;
  moreLabel?: string;
  moreTitle?: string;
  closeLabel?: string;
  /** Screen-reader words for a locked tab, e.g. "Upgrade needed". */
  lockedLabel?: string;
  /** Links to other pages, after every tab at the bottom of the sheet. */
  links?: readonly MobileSheetLink[];
  /** Account controls at the very end of the "More" sheet (language, Sign out). */
  footer?: ReactNode;
}) {
  const all = groups.flatMap((group) => group.tabs);
  const primary = primaryIds
    ? primaryIds.map((id) => all.find((tab) => tab.id === id)).filter((tab): tab is MobileTab => Boolean(tab))
    : all;
  const hasMore = all.some((tab) => !primary.includes(tab));
  const activeInBar = primary.some((tab) => tab.id === active);

  const [open, setOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();

  const close = () => {
    setOpen(false);
    // Back to the control that opened the sheet.
    window.requestAnimationFrame(() => moreRef.current?.focus());
  };

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // First focus: the open tab if it is listed, else the first item.
    const panel = panelRef.current;
    const current = panel?.querySelector<HTMLElement>('[aria-current="page"]');
    (current ?? panel?.querySelector<HTMLElement>("[data-sheet-item]"))?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const onSheetKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]") ?? []
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const columns = primary.length + Number(Boolean(quickAction)) + (hasMore ? 1 : 0);

  return (
    <>
      <nav aria-label={label} data-tab-bar className="fixed inset-x-0 bottom-0 z-40 border-t border-black/[.12] bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="grid h-16 px-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {quickAction && <li className="col-start-3 row-start-1 flex items-center justify-center">
            <button type="button" aria-label={quickAction.label} onClick={quickAction.run} className="flex h-12 w-12 items-center justify-center rounded-full bg-[#dfb969] text-3xl text-black shadow-sm">+</button>
          </li>}
          {primary.map(({ id, label: text, shortLabel, icon: Icon, locked }) => {
            const isActive = id === active;
            return (
              <li key={id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => onSelect(id)}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={locked && lockedLabel ? `${shortLabel ?? text} (${lockedLabel})` : undefined}
                  className={`relative flex h-16 min-h-[56px] w-full flex-col items-center justify-center gap-1 px-0.5 text-center text-xs font-medium leading-tight transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink ${
                    isActive ? "text-ink font-semibold before:absolute before:inset-x-3 before:top-0 before:h-0.5 before:bg-ink" : "text-gray-600"
                  }`}
                >
                  <span className="relative">
                    <Icon size={22} aria-hidden="true" />
                    {locked && <Lock size={10} aria-hidden="true" className="absolute -right-2 -top-1" />}
                  </span>
                  <span className="line-clamp-2 max-w-full">{shortLabel ?? text}</span>
                </button>
              </li>
            );
          })}
          {hasMore && (
            <li className="min-w-0">
              <button
                ref={moreRef}
                type="button"
                data-more-button
                onClick={() => setOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={open}
                // The open tab lives in the sheet: "More" is where she is.
                aria-current={!activeInBar ? "page" : undefined}
                className={`relative flex h-16 min-h-[56px] w-full flex-col items-center justify-center gap-1 px-0.5 text-center text-xs font-medium leading-tight transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink ${
                  !activeInBar ? "text-ink font-semibold before:absolute before:inset-x-3 before:top-0 before:h-0.5 before:bg-ink" : "text-gray-600"
                }`}
              >
                <MoreHorizontal size={20} aria-hidden="true" />
                <span className="line-clamp-2 max-w-full">{moreLabel}</span>
              </button>
            </li>
          )}
        </ul>
      </nav>

      {open && (
        // Above the cookie banner (z-[70]): a bottom sheet sits exactly where
        // the banner floats, so under it the lower items could not be tapped.
        // Closing the sheet shows the banner again.
        <div className="fixed inset-0 z-[80] md:hidden">
          <div className="absolute inset-0 bg-black/50" aria-hidden="true" onClick={close} />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onKeyDown={onSheetKeyDown}
            className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-lg bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-2">
              <h2 id={titleId} className="font-playfair text-xl">{moreTitle}</h2>
              <button
                type="button"
                onClick={close}
                aria-label={closeLabel}
                className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose btn-hover"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {/* Named by the sheet title, not `label`: the bar behind it is
                already the "<label>" navigation landmark. */}
            <nav aria-labelledby={titleId} className="overflow-y-auto overscroll-contain px-3 pb-6 pt-2">
              {groups.map((group, gi) =>
                group.tabs.length === 0 ? null : (
                  <div key={group.label ?? gi} className={gi === 0 ? "" : "mt-3"}>
                    {group.label && (
                      <p className="px-3 pb-1 pt-2 text-xs font-medium uppercase tracking-[0.2em] text-gray-500">{group.label}</p>
                    )}
                    <ul>
                      {group.tabs.map(({ id, label: text, icon: Icon, locked }) => {
                        const isActive = id === active;
                        return (
                          <li key={id}>
                            <button
                              type="button"
                              data-sheet-item
                              onClick={() => {
                                onSelect(id);
                                close();
                              }}
                              aria-current={isActive ? "page" : undefined}
                              className={`flex min-h-[48px] w-full items-center gap-3 rounded px-3 text-left text-[15px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${
                                isActive ? "bg-ink text-white" : "text-gray-800 hover:bg-gray-100"
                              }`}
                            >
                              <Icon size={18} aria-hidden="true" />
                              <span className="min-w-0 flex-1">{text}</span>
                              {locked && (
                                <>
                                  <Lock size={14} aria-hidden="true" className={isActive ? "text-white" : "text-gray-500"} />
                                  {lockedLabel && <span className="sr-only">({lockedLabel})</span>}
                                </>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )
              )}
              {links.length > 0 && (
                <ul className="mt-3 border-t border-gray-100 pt-2" data-sheet-links>
                  {links.map(({ href, label: text, icon: Icon }) => (
                    <li key={href}>
                      <Link
                        href={href}
                        data-sheet-link
                        className="flex min-h-[48px] w-full items-center gap-3 rounded px-3 text-left text-[15px] font-medium text-gray-700 transition hover:bg-gray-100 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                      >
                        <Icon size={18} aria-hidden="true" />
                        <span className="min-w-0 flex-1">{text}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {footer && <div className="mt-3 border-t border-black/[.08] px-3 pt-3" data-sheet-footer>{footer}</div>}
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
