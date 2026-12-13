import { Check, Sparkles, X } from "lucide-react";

import { serverT } from "@/utils/serverT";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import type { PlanId } from "@/lib/plans";
import PlanTierMark, { PLAN_TIER_BAR } from "@/components/PlanTierMark";

/**
 * A pricing card. Takes fully-formed strings: the caller builds them from
 * src/lib/plans.ts via businessPricingCards(t), so nothing here has to know
 * what a plan costs. `name` is the plan's display name in the reader's
 * language (planName() in src/lib/plans.ts - Bronze/Silver/Gold).
 */
export interface PricingCard {
  /** Set for the three business plans: draws the bronze/silver/gold accent. */
  planId?: PlanId;
  name: string;
  /** Short note after the name, e.g. "Free" so the card reads "Bronze — Free". */
  nameNote?: string;
  /** Rendered as-is, already formatted, e.g. "£0" or "£20". */
  price: string;
  /** Rendered after the price, e.g. "per month" or "forever". */
  priceSuffix?: string;
  tagline: string;
  highlights: string[];
  mostPopular?: boolean;
  /**
   * One feature drawn in brand gold above the list (customer job requests).
   * `included: false` shows it greyed out with a cross, so Free reads as
   * "not included" rather than silently omitting it.
   */
  featured?: { text: string; included: boolean; badge: string };
}

interface PlanCardProps {
  plan: PricingCard;
  /** Marks this card as what the business is on today (dashboard billing view). */
  current?: boolean;
  /** Compact cards for pricing-preview strips on marketing pages. */
  compact?: boolean;
  action?: React.ReactNode;
}

export default async function PlanCard({ plan, current, compact, action }: PlanCardProps) {
  const t = await serverT(marketingMessages);
  return (
    <div className={`relative flex flex-col overflow-hidden rounded-2xl border bg-white ${plan.mostPopular ? "border-ink" : "border-black/[.12]"} ${compact ? "p-6" : "p-6 md:p-8"}`}>
      {plan.planId && (
        <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 rounded-t-2xl ${PLAN_TIER_BAR[plan.planId]}`} />
      )}
      {/* r43: the badges sit inside the card, on their own line, so they never
          cut through the border. */}
      {(plan.mostPopular || current) && (
        <div className="mb-3 flex flex-wrap gap-2">
          {plan.mostPopular && (
            <span className="whitespace-nowrap rounded bg-ink px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-white">
              {t("planCard.mostPopular")}
            </span>
          )}
          {current && (
            <span className="whitespace-nowrap rounded border border-ink px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-ink">
              {t("planCard.yourPlan")}
            </span>
          )}
        </div>
      )}
      <h3 className={`flex flex-wrap items-center gap-x-2 font-playfair ${compact ? "text-xl" : "text-2xl"}`}>
        {plan.planId && <PlanTierMark plan={plan.planId} />}
        <span>{plan.name}</span>
        {plan.nameNote && (
          <span className="font-inter text-sm font-medium text-gray-500">
            <span aria-hidden="true">— </span>
            {plan.nameNote}
          </span>
        )}
      </h3>
      <p className="mt-3">
        <span className={`font-playfair leading-none ${compact ? "text-4xl" : "text-5xl"}`}>{plan.price}</span>
        {plan.priceSuffix && <span className="text-gray-600 text-sm"> {plan.priceSuffix}</span>}
      </p>
      <p className="text-sm text-gray-600 mt-2">{plan.tagline}</p>
      {plan.featured && (
        <div
          className={`mt-4 rounded border p-3 text-sm ${
            plan.featured.included ? "border-ink/20 bg-cream text-gray-900" : "border-gray-200 bg-gray-50 text-gray-600"
          }`}
        >
          {plan.featured.included && (
            <span className="mb-1.5 inline-flex items-center gap-1 rounded bg-black px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-accent">
              <Sparkles size={12} aria-hidden="true" /> {plan.featured.badge}
            </span>
          )}
          <p className="flex items-start gap-2 font-semibold">
            {plan.featured.included ? (
              <Check size={16} className="mt-0.5 shrink-0 text-black" aria-hidden="true" />
            ) : (
              <X size={16} className="mt-0.5 shrink-0 text-gray-500" aria-hidden="true" />
            )}
            <span>{plan.featured.text}</span>
          </p>
        </div>
      )}
      <ul className="mt-4 flex-1 space-y-2 text-sm">
        {(compact ? plan.highlights.slice(0, 4) : plan.highlights).map((highlight) => (
          <li key={highlight} className="flex items-start gap-2 text-gray-700">
            <Check size={16} className="text-ink shrink-0 mt-0.5" aria-hidden="true" />
            <span>{highlight}</span>
          </li>
        ))}
      </ul>
      {action && <div className="mt-auto pt-6">{action}</div>}
    </div>
  );
}
