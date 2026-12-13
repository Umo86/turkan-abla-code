import type { Client } from "@/context/BusinessContext";

export type ClientSegment = "New" | "Loyal" | "Lapsed" | "High Spender" | "Birthday Soon";

const LAPSED_DAYS = 60;
const LOYAL_VISITS = 5;
const HIGH_SPENDER_THRESHOLD = 300;
const BIRTHDAY_WINDOW_DAYS = 30;

function daysSince(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const then = new Date(dateStr).getTime();
  if (Number.isNaN(then)) return null;
  return Math.floor((Date.now() - then) / (1000 * 60 * 60 * 24));
}

function isBirthdaySoon(birthday: string | null | undefined): boolean {
  if (!birthday) return false;
  const bday = new Date(birthday);
  if (Number.isNaN(bday.getTime())) return false;

  const now = new Date();
  const next = new Date(now.getFullYear(), bday.getMonth(), bday.getDate());
  if (next < now) next.setFullYear(now.getFullYear() + 1);

  const daysUntil = Math.floor((next.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  return daysUntil <= BIRTHDAY_WINDOW_DAYS;
}

/** Computed (never stored) segment tags for a client, matching the roadmap's Phase 4 auto-segments. */
export function getClientSegments(client: Client): ClientSegment[] {
  const segments: ClientSegment[] = [];
  const visitCount = client.visitCount || 0;
  const sinceLastVisit = daysSince(client.lastVisit);

  if (visitCount === 0) {
    segments.push("New");
  } else {
    if (sinceLastVisit !== null && sinceLastVisit > LAPSED_DAYS) {
      segments.push("Lapsed");
    }
    if (visitCount >= LOYAL_VISITS) {
      segments.push("Loyal");
    }
  }

  if ((client.totalSpent || 0) >= HIGH_SPENDER_THRESHOLD) {
    segments.push("High Spender");
  }

  if (isBirthdaySoon(client.birthday)) {
    segments.push("Birthday Soon");
  }

  return segments;
}

/**
 * Display labels, looked up in the `validation` namespace.
 *
 * The ClientSegment union IS the stored/compared value and the key of
 * SEGMENT_STYLES, so it stays English and byte-identical. Renderers show
 * `t(SEGMENT_LABEL_KEYS[segment])` instead of the raw segment.
 */
export const SEGMENT_LABEL_KEYS: Record<ClientSegment, string> = {
  New: "segment.new",
  Loyal: "segment.loyal",
  Lapsed: "segment.lapsed",
  "High Spender": "segment.highSpender",
  "Birthday Soon": "segment.birthdaySoon",
};

export const SEGMENT_STYLES: Record<ClientSegment, string> = {
  New: "bg-blue-50 text-blue-600 border-blue-100",
  Loyal: "bg-emerald-50 text-emerald-600 border-emerald-100",
  Lapsed: "bg-red-50 text-red-600 border-red-100",
  "High Spender": "bg-amber-50 text-amber-700 border-amber-100",
  "Birthday Soon": "bg-accent/10 text-accent-ink border-accent/30",
};
