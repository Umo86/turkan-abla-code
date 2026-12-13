import type { PlanId } from "@/lib/plans";

/**
 * The bronze / silver / gold accent for each plan (Bronze = free, Silver =
 * small, Gold = big). Decorative only - the plan NAME always carries the
 * meaning in text, so nothing relies on telling the metals apart by colour.
 * Gold is the brand gold (#F2BE71); bronze and silver are muted metals that
 * sit quietly next to the black/gold/white palette.
 *
 * Full class strings (no concatenation) so Tailwind's scanner keeps them.
 */
export const PLAN_TIER_BAR: Record<PlanId, string> = {
  free: "bg-gradient-to-r from-[#8C5A2B] via-[#C99467] to-[#8C5A2B]",
  small: "bg-gradient-to-r from-[#8E949B] via-[#DDE1E5] to-[#8E949B]",
  big: "bg-gradient-to-r from-[#C9963F] via-[#F2BE71] to-[#C9963F]",
};

const DOT: Record<PlanId, string> = {
  free: "bg-gradient-to-br from-[#D9A273] to-[#7A4A20] ring-[#7A4A20]/30",
  small: "bg-gradient-to-br from-[#F1F3F5] to-[#8E949B] ring-[#6B7178]/30",
  big: "bg-gradient-to-br from-[#F8D9A0] to-[#B8862F] ring-[#8A6414]/30",
};

/** A small metal "medal" dot shown before a plan name. */
export default function PlanTierMark({ plan, className = "" }: { plan: PlanId; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-3 w-3 shrink-0 rounded-full ring-1 ${DOT[plan]} ${className}`}
    />
  );
}
