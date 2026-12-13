"use client";

import { ArrowLeft } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { businessOverviewMessages } from "@/lib/i18n/messages/businessOverview";

/**
 * r52: a set-up task that lives on another tab (first service, payouts,
 * team...) used to leave the owner there with no way back to the next task.
 * This slim bar sits above that tab until they return to the Overview, where
 * the set-up block shows what is next.
 */
export default function SetupReturnBar({ onBack }: { onBack: () => void }) {
  const t = useT(businessOverviewMessages);
  return (
    <div data-setup-return className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded border border-gray-200 bg-white px-4 py-2">
      <p className="text-sm text-gray-700">{t("setup.backTitle")}</p>
      <button type="button" onClick={onBack} className="btn-outline min-h-[44px] px-4 text-sm">
        <ArrowLeft size={16} aria-hidden="true" /> {t("setup.back")}
      </button>
    </div>
  );
}
