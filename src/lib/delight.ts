/**
 * Customer "delight" moments: the small thank-you a customer sees when she
 * completes something (a booking, a review, a step of onboarding).
 *
 * This file is the PURE half - the catalogue, the rotation, the queue, the
 * once-only store and the reduced-motion rules. No React, no DOM, no `@/`
 * imports, so `node --test` loads it directly (tests/delight.test.mjs).
 * The React half is src/context/DelightContext.tsx and
 * src/components/delight/*.
 *
 * Rules this module enforces, so no call site has to remember them:
 *  - one moment on screen at a time, the rest wait in a short queue;
 *  - the same moment fired again within a few seconds is dropped;
 *  - a "once" moment (the first-booking celebration) can only ever be claimed
 *    one time per id, across reloads;
 *  - reduced motion means a fade and nothing else.
 */

export type DelightLevel = "small" | "big" | "neutral";

/**
 * `calm` is the icon for neutral confirmations (a cancellation): a plain tick,
 * never animated, never gold.
 */
export type DelightIcon = "sparkle" | "heart" | "check" | "calm";

interface MomentSpec {
  level: DelightLevel;
  icon: DelightIcon;
  /** How many wordings exist for this moment in the delight dictionary. */
  variants: number;
}

/**
 * Every moment the app can show. The copy for each lives in
 * src/lib/i18n/messages/delight.ts under `<key>.<n>` (small / neutral) or
 * `<key>.<n>.title` + `<key>.<n>.body` (big); tests/delight.test.mjs checks
 * that the two files agree.
 *
 * Sad or unwelcome actions get `neutral`, never a celebration - a cancellation
 * is confirmed kindly and that is all.
 */
export const DELIGHT_MOMENTS = {
  // Account and onboarding
  account_created: { level: "small", icon: "sparkle", variants: 3 },
  onboarding_about: { level: "small", icon: "heart", variants: 3 },
  onboarding_services: { level: "small", icon: "sparkle", variants: 3 },
  onboarding_location: { level: "small", icon: "check", variants: 3 },
  onboarding_finished: { level: "big", icon: "sparkle", variants: 3 },
  // Bookings
  first_booking: { level: "big", icon: "heart", variants: 3 },
  booking_confirmed: { level: "small", icon: "check", variants: 4 },
  booking_rescheduled: { level: "small", icon: "check", variants: 3 },
  booking_cancelled: { level: "neutral", icon: "calm", variants: 2 },
  waitlist_joined: { level: "small", icon: "check", variants: 2 },
  // Reviews
  review_submitted: { level: "small", icon: "heart", variants: 3 },
  // Job requests
  job_posted: { level: "big", icon: "sparkle", variants: 3 },
  quote_accepted: { level: "big", icon: "heart", variants: 3 },
  // Purchases
  voucher_claimed: { level: "small", icon: "sparkle", variants: 3 },
  gift_card_bought: { level: "small", icon: "heart", variants: 3 },
  order_confirmed: { level: "small", icon: "check", variants: 2 },
  // Profile
  profile_updated: { level: "small", icon: "check", variants: 3 },
  profile_photo_updated: { level: "small", icon: "sparkle", variants: 2 },
  // Sharing and loyalty
  referral_shared: { level: "small", icon: "heart", variants: 2 },
  points_earned: { level: "small", icon: "sparkle", variants: 2 },
  birthday: { level: "big", icon: "heart", variants: 2 },
} as const satisfies Record<string, MomentSpec>;

export type DelightKey = keyof typeof DELIGHT_MOMENTS;

export const DELIGHT_KEYS = Object.keys(DELIGHT_MOMENTS) as DelightKey[];

export function isDelightKey(value: unknown): value is DelightKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(DELIGHT_MOMENTS, value);
}

/** Values interpolated into a message, e.g. `{points}`. */
export type DelightVars = Record<string, string | number>;

/** An optional next-step button on a big moment. `labelKey` is a delight dictionary key. */
export interface DelightAction {
  href: string;
  labelKey: string;
}

export interface DelightRequest {
  id: number;
  key: DelightKey;
  /** 0-based index into the moment's wordings. */
  variant: number;
  vars?: DelightVars;
  action?: DelightAction;
}

// ---------------------------------------------------------------------------
// Copy lookup
// ---------------------------------------------------------------------------

/** Dictionary keys for one wording of a moment. Big moments have a title and a body. */
export function messageKeysFor(key: DelightKey, variant: number): { title: string; body: string | null } {
  const spec = DELIGHT_MOMENTS[key];
  const n = (((Math.trunc(variant) % spec.variants) + spec.variants) % spec.variants) + 1;
  if (spec.level === "big") return { title: `${key}.${n}.title`, body: `${key}.${n}.body` };
  return { title: `${key}.${n}`, body: null };
}

/**
 * Which wording to show next. Never the one shown last time (when there is a
 * choice), so the same action twice in a row does not read like a recording.
 *
 * `random` is injectable for tests; it must return a number in [0, 1).
 */
export function nextVariantIndex(count: number, last: number | null | undefined, random: () => number = Math.random): number {
  if (!Number.isInteger(count) || count <= 1) return 0;
  const roll = Math.min(0.999999, Math.max(0, random()));
  const hasLast = typeof last === "number" && Number.isInteger(last) && last >= 0 && last < count;
  if (!hasLast) return Math.floor(roll * count);
  // Pick among the other (count - 1) wordings, then step over the last one.
  const pick = Math.floor(roll * (count - 1));
  return pick >= (last as number) ? pick + 1 : pick;
}

/**
 * Emoji read aloud ("sparkles", "yellow heart") add noise for a screen-reader
 * user, so the announced text drops them. Also drops the variation selector
 * and zero-width joiner that travel with some emoji.
 */
export function stripEmoji(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
}

/** How many emoji a string contains (used by the tone tests: at most one per message). */
export function countEmoji(text: string): number {
  return (text.match(/\p{Extended_Pictographic}/gu) ?? []).length;
}

/**
 * Which animated mark goes with a line of copy.
 *
 * The copy may end in an emoji and the moment has an icon of its own; showing
 * a gold heart next to "💛" (or a sparkle next to "✨") says the same thing
 * twice. So:
 *  - a neutral confirmation always gets the plain tick;
 *  - a pill whose line already carries an emoji gets the self-drawing tick,
 *    and the moment's own heart or sparkle is kept for lines without one;
 *  - a milestone, whose mark is an ornament above the headline, takes the
 *    OTHER symbol from the one in its copy.
 */
export function iconFor(key: DelightKey, text: string): DelightIcon {
  const spec: MomentSpec = DELIGHT_MOMENTS[key];
  if (spec.level === "neutral") return "calm";
  const hasHeart = /[\u{1F49B}\u{1F90D}\u{2764}\u{1F496}]/u.test(text);
  const hasEmoji = countEmoji(text) > 0;
  if (spec.level === "big") {
    if (hasHeart) return "sparkle";
    if (hasEmoji) return "heart";
    return spec.icon === "check" || spec.icon === "calm" ? "sparkle" : spec.icon;
  }
  return hasEmoji ? "check" : spec.icon;
}

// ---------------------------------------------------------------------------
// Queue: one at a time, no duplicates, never a pile-up
// ---------------------------------------------------------------------------

/** The same moment fired again inside this window is dropped. */
export const DEDUPE_WINDOW_MS = 4000;
/** At most this many moments wait behind the one on screen. */
export const MAX_PENDING = 2;

export interface DelightQueueState {
  current: DelightRequest | null;
  pending: DelightRequest[];
  /** When each key was last accepted, for the duplicate window. */
  lastAcceptedAt: Partial<Record<DelightKey, number>>;
}

export const EMPTY_QUEUE: DelightQueueState = { current: null, pending: [], lastAcceptedAt: {} };

/**
 * Adds a moment, or returns the SAME state object when it is dropped (so the
 * caller can tell with `next === state`).
 *
 * Dropped when: the same key is on screen, already waiting, or was accepted
 * less than DEDUPE_WINDOW_MS ago. When the queue is full, the oldest waiting
 * SMALL moment gives way - a milestone is never the one discarded. A milestone
 * that arrives while a pill is showing replaces the pill immediately.
 */
export function enqueueDelight(state: DelightQueueState, request: DelightRequest, now: number): DelightQueueState {
  if (state.current?.key === request.key) return state;
  if (state.pending.some((item) => item.key === request.key)) return state;
  const last = state.lastAcceptedAt[request.key];
  if (typeof last === "number" && now - last < DEDUPE_WINDOW_MS) return state;

  const lastAcceptedAt = { ...state.lastAcceptedAt, [request.key]: now };
  if (!state.current) return { current: request, pending: state.pending, lastAcceptedAt };

  // A milestone does not wait behind a pill: it takes over at once and the
  // pill is let go (it was a passing thank-you). A neutral confirmation is
  // information the customer needs, so that one is never cut short.
  if (DELIGHT_MOMENTS[request.key].level === "big" && DELIGHT_MOMENTS[state.current.key].level === "small") {
    return { current: request, pending: state.pending, lastAcceptedAt };
  }

  let pending = [...state.pending, request];
  if (pending.length > MAX_PENDING) {
    const dropIndex = pending.findIndex((item) => DELIGHT_MOMENTS[item.key].level !== "big");
    // All milestones: the newest one is the one that waits its turn elsewhere.
    pending = dropIndex === -1 ? pending.slice(0, MAX_PENDING) : pending.filter((_, index) => index !== dropIndex);
  }
  return { current: state.current, pending, lastAcceptedAt };
}

/** The moment on screen has finished (timed out or dismissed): show the next, if any. */
export function advanceDelight(state: DelightQueueState): DelightQueueState {
  if (!state.current && state.pending.length === 0) return state;
  const [next, ...rest] = state.pending;
  return { current: next ?? null, pending: rest, lastAcceptedAt: state.lastAcceptedAt };
}

// ---------------------------------------------------------------------------
// Presentation: timing and reduced motion
// ---------------------------------------------------------------------------

export interface DelightPresentation {
  /** How long the moment stays before it dismisses itself. */
  durationMs: number;
  /** Movement allowed (slide, pop, self-drawing tick). False = opacity fade only. */
  motion: boolean;
  /** The gold burst behind a big moment. */
  confetti: boolean;
  /** The moment covers the page width and dims what is behind it. */
  fullWidth: boolean;
}

/**
 * How a moment is shown.
 *
 * `prefers-reduced-motion` removes ALL movement and the confetti; the message
 * still appears (as a fade) for the same length of time, because the timing is
 * about reading, not about animation. A big moment with a next-step button
 * stays longer so the button can actually be reached.
 */
export function presentationFor(level: DelightLevel, reducedMotion: boolean, hasAction = false): DelightPresentation {
  const durationMs = level === "big" ? (hasAction ? 5200 : 3200) : level === "neutral" ? 3200 : 2300;
  return {
    durationMs,
    motion: !reducedMotion && level !== "neutral",
    confetti: !reducedMotion && level === "big",
    fullWidth: level === "big",
  };
}

// ---------------------------------------------------------------------------
// Once-only moments
// ---------------------------------------------------------------------------

/** The slice of the Web Storage API this module needs (so tests can pass a fake). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const ONCE_STORAGE_PREFIX = "ta_delight_once:";

/**
 * Process-lifetime fallback for browsers where storage throws (private mode,
 * blocked cookies): the moment still cannot repeat within the page.
 */
const memoryOnce = new Set<string>();

/** Has this once-only id already been used? Never throws. */
export function hasClaimedOnce(id: string, storage: StorageLike | null | undefined, memory: Set<string> = memoryOnce): boolean {
  if (memory.has(id)) return true;
  try {
    return storage?.getItem(ONCE_STORAGE_PREFIX + id) != null;
  } catch {
    return false;
  }
}

/**
 * Claims a once-only id. Returns true the FIRST time only. The claim is
 * recorded in memory as well as storage, so a storage failure degrades to
 * "once per page load" rather than "every time".
 */
export function claimOnce(id: string, storage: StorageLike | null | undefined, memory: Set<string> = memoryOnce, now: number = Date.now()): boolean {
  if (hasClaimedOnce(id, storage, memory)) return false;
  memory.add(id);
  try {
    storage?.setItem(ONCE_STORAGE_PREFIX + id, String(now));
  } catch {
    // Memory still holds it for this page.
  }
  return true;
}

/**
 * Is the booking just made this customer's first?
 *
 * `totalBookings` is the count the server returns for her AFTER the new
 * booking was created (so 1 means "only this one"), or null when it could not
 * be loaded. Unknown is treated as NOT first: congratulating a regular on her
 * "first booking" is worse than giving a first-timer the smaller thank-you.
 */
export function isFirstBooking(totalBookings: number | null | undefined, alreadyCelebrated: boolean, includesNewBooking = true): boolean {
  if (alreadyCelebrated) return false;
  // Exactly one, and it is the one just made. A list of 0 (or one that does not
  // contain the new booking) is a read that has not caught up - or an RLS /
  // token hiccup returning [] - and must not crown a regular's "first" booking.
  return totalBookings === 1 && includesNewBooking;
}

/**
 * Loyalty points gained since the customer last looked at her dashboard.
 *
 * Points are awarded by the server when a booking completes, so there is no
 * client-side "earned" event to hook; the dashboard compares the balance with
 * the one it showed last time. No stored balance (first visit on this device,
 * storage cleared) means no baseline, so nothing is claimed.
 */
export function pointsGainedSince(previousRaw: string | null | undefined, total: number): number {
  if (previousRaw == null || previousRaw === "") return 0;
  const previous = Number(previousRaw);
  if (!Number.isFinite(previous) || !Number.isFinite(total)) return 0;
  const gained = Math.round(total - previous);
  return gained > 0 ? gained : 0;
}

// ---------------------------------------------------------------------------
// A moment that must survive a full page load
// ---------------------------------------------------------------------------

export const FLASH_STORAGE_KEY = "ta_delight_flash";
/** A stored moment older than this is stale (the navigation never happened). */
export const FLASH_MAX_AGE_MS = 30_000;

export interface DelightFlash {
  key: DelightKey;
  vars?: DelightVars;
  once?: string;
}

/**
 * Several success paths end in `window.location.href = ...` (sign-up into
 * onboarding, for one), which would unmount the message before it was seen.
 * Those store the moment and the next page shows it.
 */
export function serializeFlash(flash: DelightFlash, now: number): string {
  return JSON.stringify({ ...flash, at: now });
}

/** Parses a stored moment. Anything malformed, unknown or stale is null - never a throw. */
export function parseFlash(raw: string | null | undefined, now: number): DelightFlash | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || !isDelightKey(parsed.key)) return null;
    const at = Number(parsed.at);
    if (!Number.isFinite(at) || now - at > FLASH_MAX_AGE_MS || at - now > 1000) return null;
    const vars: DelightVars = {};
    if (parsed.vars && typeof parsed.vars === "object") {
      for (const [name, value] of Object.entries(parsed.vars as Record<string, unknown>)) {
        if (typeof value === "string") vars[name] = value.slice(0, 80);
        else if (typeof value === "number" && Number.isFinite(value)) vars[name] = value;
      }
    }
    return {
      key: parsed.key,
      ...(Object.keys(vars).length > 0 ? { vars } : {}),
      ...(typeof parsed.once === "string" && parsed.once ? { once: parsed.once.slice(0, 120) } : {}),
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Confetti layout
// ---------------------------------------------------------------------------

/** Black, gold and white only - the brand palette, not party colours. */
export const CONFETTI_COLOURS = ["#F2BE71", "#F8D9A0", "#FFFFFF", "#D9A441"] as const;

export type ConfettiShape = "ribbon" | "dot" | "diamond" | "petal";

export interface ConfettiPiece {
  /**
   * Which way it leaves the band: up in a burst, or down in a slow drift. Half
   * go each way, so the pieces frame the message instead of crossing it.
   */
  direction: "up" | "down";
  /** Horizontal travel, as a fraction of the viewport width (-0.5 .. 0.5). */
  dx: number;
  /** How far from the centre of the band it travels, in px. */
  distance: number;
  rotate: number;
  delay: number;
  duration: number;
  size: number;
  shape: ConfettiShape;
  colour: string;
}

/**
 * A deterministic burst: the same `seed` always gives the same pieces, so the
 * layout can be tested and never depends on Math.random during render.
 */
export function confettiPieces(count: number, seed = 1): ConfettiPiece[] {
  // mulberry32
  let state = (Math.trunc(seed) || 1) >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shapes: ConfettiShape[] = ["ribbon", "dot", "diamond", "petal"];
  const total = Math.max(0, Math.min(60, Math.trunc(count)));
  return Array.from({ length: total }, (_, index) => {
    // Spread evenly left to right, then jitter, so the burst never clumps.
    const spread = total > 1 ? index / (total - 1) - 0.5 : 0;
    const direction = index % 2 === 0 ? "up" : "down";
    return {
      direction,
      dx: Math.max(-0.5, Math.min(0.5, spread + (random() - 0.5) * 0.14)),
      distance: Math.round(150 + random() * 190),
      rotate: Math.round((random() - 0.5) * 540),
      delay: Math.round(random() * 260) / 1000,
      duration: (direction === "up" ? 1.9 : 2.3) + Math.round(random() * 70) / 100,
      size: 5 + Math.round(random() * 6),
      shape: shapes[(index + (index >> 1)) % shapes.length],
      colour: CONFETTI_COLOURS[Math.floor(random() * CONFETTI_COLOURS.length)],
    };
  });
}
