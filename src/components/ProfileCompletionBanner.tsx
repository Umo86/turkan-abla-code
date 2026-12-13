"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { getMissingPersonalFields } from "@/lib/profileCompletion";
import { useT } from "@/context/LocaleContext";
import { dashboardMessages, PERSONAL_FIELD_LABEL_KEYS } from "@/lib/i18n/messages/dashboard";

const DISMISS_KEY = "profileNudgeDismissedAt";
const DISMISS_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface ProfileCompletionBannerProps {
  profile: Record<string, unknown> | null | undefined;
  onGoToSettings: () => void;
}

export default function ProfileCompletionBanner({ profile, onGoToSettings }: ProfileCompletionBannerProps) {
  const t = useT(dashboardMessages);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DISMISS_KEY);
      const dismissedAt = raw ? Number(raw) : NaN;
      setDismissed(Number.isFinite(dismissedAt) && Date.now() - dismissedAt < DISMISS_DURATION_MS);
    } catch {
      setDismissed(false);
    }
  }, []);

  // Wait for the dashboard to load the profile before judging completeness,
  // otherwise the banner flashes with every field "missing" during load.
  if (!profile) return null;

  const missing = getMissingPersonalFields(profile, { role: typeof profile.role === "string" ? profile.role : "business" });

  if (dismissed || missing.length === 0) return null;

  const handleDismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // localStorage unavailable - just hide for this session.
    }
    setDismissed(true);
  };

  return (
    <div className="px-4 sm:px-6 py-4 rounded-xl mb-8 flex flex-col sm:flex-row gap-3 justify-between sm:items-center bg-gray-50 border border-black/10 text-black">
      <div className="flex items-center gap-3">
        <span className="w-2 h-2 rounded-full block bg-accent"></span>
        <div>
          <p className="font-medium text-sm">{t("profile.banner.remaining", { count: missing.length })}</p>
          {/* getMissingPersonalFields returns ids, so the names are translated
              here rather than baked into the helper. */}
          <p className="mt-0.5 text-xs text-gray-600">
            {t("profile.banner.stillNeeded", {
              fields: missing.map((field) => t(PERSONAL_FIELD_LABEL_KEYS[field])).join(", "),
            })}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onGoToSettings}
          className="inline-flex min-h-11 items-center px-1 text-sm font-bold underline hover:no-underline whitespace-nowrap"
        >
          {t("profile.banner.completeNow")}
        </button>
        <button type="button" onClick={handleDismiss} aria-label={t("banner.dismiss")} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-gray-500 hover:text-black transition">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
