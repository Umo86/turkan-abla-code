/**
 * Background refresh that lets the database sleep.
 *
 * Neon (free plan: ~400 awake-hours a month at 0.25 CU) scales the database to
 * zero after 5 idle minutes, and every query wakes it again. A page that polls
 * forever - a salon's calendar left open on a reception tablet - would keep it
 * awake all day. So polling only runs while the tab is visible AND someone has
 * touched the page recently; after `idleMs` without input it stops, and the
 * first click, key press, touch or return to the tab refreshes immediately and
 * resumes.
 */
export function startPolling(
  fn: () => void,
  intervalMs: number,
  { idleMs = 10 * 60_000 }: { idleMs?: number } = {}
): () => void {
  if (typeof window === "undefined") return () => {};

  let lastActivity = Date.now();
  let idle = false;

  const active = () => document.visibilityState === "visible" && Date.now() - lastActivity < idleMs;

  const timer = window.setInterval(() => {
    if (active()) fn();
    else if (Date.now() - lastActivity >= idleMs) idle = true;
  }, intervalMs);

  const onActivity = () => {
    lastActivity = Date.now();
    if (idle) {
      idle = false;
      fn();
    }
  };
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    lastActivity = Date.now();
    idle = false;
    fn();
  };

  const events = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
  for (const e of events) window.addEventListener(e, onActivity, { passive: true });
  document.addEventListener("visibilitychange", onVisible);

  return () => {
    window.clearInterval(timer);
    for (const e of events) window.removeEventListener(e, onActivity);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
