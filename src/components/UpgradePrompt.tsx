"use client";

import Link from "next/link";
import { Sparkles, Wallet, X } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";
import { mergeMessages } from "@/lib/i18n/t";

const messages = mergeMessages(commonMessages, dashboardMessages);

/**
 * A billing notice.
 *
 * This used to be the "upgrade to unlock this feature" gate. There are no locked
 * features any more - everything is included on the free platform - so it now
 * carries the two things that actually cost money: buying SMS credits, and the
 * per-seat charge for adding a team member.
 */
interface UpgradePromptProps {
  title: string;
  body: string;
  /** Already-translated by the caller; falls back to "Go to billing". */
  ctaLabel?: string;
  /** Jump straight to the Billing panel in Settings (dashboard callback). */
  onGoToBilling?: () => void;
  /** Used when no dashboard callback is available. */
  ctaHref?: string;
  variant?: "inline" | "modal" | "banner";
  onDismiss?: () => void;
}

export default function UpgradePrompt({
  title,
  body,
  ctaLabel,
  onGoToBilling,
  ctaHref = "/pricing",
  variant = "inline",
  onDismiss,
}: UpgradePromptProps) {
  const t = useT(messages);
  const label = ctaLabel ?? t("upgradePrompt.defaultCta");

  const content = (
    <div className={variant === "banner" ? "flex flex-col sm:flex-row sm:items-center gap-4" : "text-center"}>
      <div className={variant === "banner" ? "flex items-center gap-3 flex-1" : "flex flex-col items-center gap-3"}>
        <div className="w-10 h-10 rounded-full bg-accent/10 flex items-center justify-center shrink-0">
          <Wallet className="text-accent-ink" size={18} />
        </div>
        <div className={variant === "banner" ? "" : "mt-1"}>
          <p className="font-bold text-gray-900">{title}</p>
          <p className="text-sm text-gray-500 mt-0.5">{body}</p>
        </div>
      </div>
      <div className={`flex items-center gap-3 ${variant === "banner" ? "" : "justify-center mt-4"}`}>
        {onGoToBilling ? (
          <button onClick={onGoToBilling} className="bg-accent text-black px-5 py-2.5 rounded-xl font-bold text-sm transition flex items-center gap-2 btn-hover-gold">
            <Sparkles size={15} /> {label}
          </button>
        ) : (
          <Link href={ctaHref} className="bg-accent text-black px-5 py-2.5 rounded-xl font-bold text-sm transition flex items-center gap-2 btn-hover-gold">
            <Sparkles size={15} /> {label}
          </Link>
        )}
      </div>
    </div>
  );

  if (variant === "modal") {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onDismiss}>
        <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-8 relative" onClick={(e) => e.stopPropagation()}>
          {onDismiss && (
            <button onClick={onDismiss} className="absolute top-4 right-4 text-gray-500 hover:text-gray-700" aria-label={t("action.close")}>
              <X size={20} />
            </button>
          )}
          {content}
        </div>
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border border-accent/20 bg-accent/5 ${variant === "banner" ? "px-5 py-4" : "p-6"}`}>
      {content}
    </div>
  );
}
