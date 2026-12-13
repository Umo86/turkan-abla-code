/**
 * What the "Get your page ready" block shows (owner request, 6 Dec 2026):
 * ONLY what is still to do. Completed tasks are never listed.
 *
 *  - next:  the first required task still to do, shown prominently
 *  - rest:  the other required tasks (to go live, then card payments)
 *  - goLiveStep: every "needed to go live" task is done and the page is not
 *           live yet - one clear Go live step
 *  - show:  false once the page is live (the block is gone for good; optional
 *           ideas live behind a small "More ways to improve your page" link)
 *  - optional: optional tasks not done and not put aside with "Not now"
 *
 * Import-free (types only) so node --test loads it.
 */

import type { ChecklistItem } from "./setupChecklist.ts";

export interface SetupView {
  show: boolean;
  next: ChecklistItem | null;
  rest: ChecklistItem[];
  optional: ChecklistItem[];
  goLiveStep: boolean;
  /** "Needed to go live" tasks done / total. */
  done: number;
  total: number;
}

export function setupView(items: readonly ChecklistItem[], state: { isLive: boolean; blocked: boolean }): SetupView {
  const live = items.filter((item) => item.requiredFor === "live");
  const liveTodo = live.filter((item) => !item.done);
  const paymentsTodo = items.filter((item) => item.requiredFor === "payments" && !item.done);
  const optional = items.filter((item) => item.requiredFor === null && !item.done && !item.dismissed);
  if (state.isLive) {
    return { show: false, next: null, rest: [], optional, goLiveStep: false, done: live.length, total: live.length };
  }
  const required = [...liveTodo, ...paymentsTodo];
  // Card payments are never needed to go live: while live tasks remain, the
  // next task is a live one; once they are done, Go live comes first.
  const next = liveTodo.length > 0 ? required[0] : null;
  return {
    show: true,
    next,
    rest: next ? required.slice(1) : paymentsTodo,
    optional,
    goLiveStep: liveTodo.length === 0 && !state.blocked,
    done: live.length - liveTodo.length,
    total: live.length,
  };
}
