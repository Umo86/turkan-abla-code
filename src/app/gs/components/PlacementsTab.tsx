"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { formatDateTime, formatMoneyGbp } from "@/lib/i18n/format";
import { adminHeaders } from "../adminClient";
import AdminModal from "./AdminModal";

const messages = mergeMessages(commonMessages, adminMessages);

interface SlotRow {
  id: string;
  businessId: string;
  name: string;
  kind: string;
  category: string | null;
  startsAt: string | null;
  endsAt: string | null;
  amountMinor: number | null;
  currency: string | null;
  expired: boolean;
}

interface SearchBoostRow {
  businessId: string;
  name: string;
  interval: string | null;
  currentPeriodEnd: number | null;
  startedAt: number | null;
  subscriptionId: string | null;
}

interface OfferBoostRow {
  offerId: string;
  title: string;
  businessId: string;
  name: string;
  boostedAt: number | null;
}

interface PlacementsData {
  homepage: { capacity: number; taken: number; slots: SlotRow[] };
  categories: { category: string; capacity: number; taken: number; slots: SlotRow[] }[];
  searchBoosts: SearchBoostRow[];
  offerBoosts: OfferBoostRow[];
}

/** What the confirm modal is about to cancel. */
type CancelTarget =
  | { target: "placement"; slotId: string; label: string }
  | { target: "searchBoost"; businessId: string; label: string }
  | { target: "offerBoost"; offerId: string; label: string };

export default function PlacementsTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [data, setData] = useState<PlacementsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");
  const [cancelling, setCancelling] = useState<CancelTarget | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/placements", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("placements.loadFailed"));
      setData(result as PlacementsData);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("placements.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  useEffect(() => {
    load();
  }, [load]);

  const confirmCancel = async () => {
    if (!cancelling || busy) return;
    setBusy(true);
    setBanner("");
    setError("");
    try {
      const body: Record<string, unknown> = { action: "cancel", target: cancelling.target };
      if (cancelling.target === "placement") body.slotId = cancelling.slotId;
      if (cancelling.target === "searchBoost") body.businessId = cancelling.businessId;
      if (cancelling.target === "offerBoost") body.offerId = cancelling.offerId;

      const response = await fetch("/api/admin/placements", {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("placements.cancelFailed"));
      setBanner(t("placements.cancelled"));
      setCancelling(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("placements.cancelFailed"));
      setCancelling(null);
    } finally {
      setBusy(false);
    }
  };

  const dateLabel = (value: string | number | null) => {
    if (!value) return "-";
    const date = typeof value === "number" ? new Date(value) : new Date(value);
    return Number.isFinite(date.getTime()) ? formatDateTime(locale, date) : "-";
  };

  const slotTable = (slots: SlotRow[]) =>
    slots.length === 0 ? (
      <p className="p-4 text-sm text-gray-500">{t("placements.empty")}</p>
    ) : (
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-100 text-left text-gray-500">
            <th className="p-4">{t("table.business")}</th>
            <th className="p-4">{t("placements.col.until")}</th>
            <th className="p-4">{t("placements.col.amount")}</th>
            <th className="p-4">{t("table.status")}</th>
            <th className="p-4">{t("table.actions")}</th>
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => (
            <tr key={slot.id} className={`border-b border-gray-50 ${slot.expired ? "text-gray-500" : ""}`}>
              <td className="p-4">{slot.name || slot.businessId}</td>
              <td className="p-4 whitespace-nowrap text-xs">{dateLabel(slot.endsAt)}</td>
              <td className="p-4">{typeof slot.amountMinor === "number" ? formatMoneyGbp(slot.amountMinor) : "-"}</td>
              <td className="p-4">{slot.expired ? t("placements.expired") : t("placements.active")}</td>
              <td className="p-4">
                {!slot.expired && (
                  <button
                    onClick={() => setCancelling({ target: "placement", slotId: slot.id, label: slot.name || slot.businessId })}
                    className="text-red-600 font-semibold"
                  >
                    {t("placements.cancel")}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("placements.title")}</h1>
        <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.refresh")}</button>
      </div>

      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}
      {banner && <div className="mb-4 p-4 bg-green-50 border border-green-200 text-green-700 rounded-xl text-sm">{banner}</div>}

      {loading || !data ? (
        <p className="text-sm text-gray-500">{t("state.loading")}</p>
      ) : (
        <div className="space-y-8">
          {/* Homepage slots */}
          <section className="bg-white rounded-2xl shadow-sm overflow-x-auto">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between">
              <h2 className="font-bold text-gray-900">{t("placements.homepage")}</h2>
              <span className="text-xs font-semibold text-gray-500 bg-gray-100 rounded px-3 py-1">
                {t("placements.occupancy", { taken: data.homepage.taken, capacity: data.homepage.capacity })}
              </span>
            </div>
            {slotTable(data.homepage.slots)}
          </section>

          {/* Category slots */}
          {data.categories.map((group) => (
            <section key={group.category} className="bg-white rounded-2xl shadow-sm overflow-x-auto">
              <div className="p-4 border-b border-gray-100 flex items-center justify-between">
                <h2 className="font-bold text-gray-900">{t("placements.categoryTitle", { category: group.category })}</h2>
                <span className="text-xs font-semibold text-gray-500 bg-gray-100 rounded px-3 py-1">
                  {t("placements.occupancy", { taken: group.taken, capacity: group.capacity })}
                </span>
              </div>
              {slotTable(group.slots)}
            </section>
          ))}

          {/* Search boosts */}
          <section className="bg-white rounded-2xl shadow-sm overflow-x-auto">
            <div className="p-4 border-b border-gray-100">
              <h2 className="font-bold text-gray-900">{t("placements.searchBoosts")}</h2>
            </div>
            {data.searchBoosts.length === 0 ? (
              <p className="p-4 text-sm text-gray-500">{t("placements.empty")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-left text-gray-500">
                    <th className="p-4">{t("table.business")}</th>
                    <th className="p-4">{t("placements.col.interval")}</th>
                    <th className="p-4">{t("placements.col.renews")}</th>
                    <th className="p-4">{t("table.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.searchBoosts.map((boost) => (
                    <tr key={boost.businessId} className="border-b border-gray-50">
                      <td className="p-4">{boost.name || boost.businessId}</td>
                      <td className="p-4">
                        {boost.interval === "week"
                          ? t("placements.interval.week")
                          : boost.interval === "month"
                            ? t("placements.interval.month")
                            : "-"}
                      </td>
                      <td className="p-4 whitespace-nowrap text-xs">{dateLabel(boost.currentPeriodEnd)}</td>
                      <td className="p-4">
                        <button
                          onClick={() => setCancelling({ target: "searchBoost", businessId: boost.businessId, label: boost.name || boost.businessId })}
                          className="text-red-600 font-semibold"
                        >
                          {t("placements.cancel")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Offer boosts */}
          <section className="bg-white rounded-2xl shadow-sm overflow-x-auto">
            <div className="p-4 border-b border-gray-100">
              <h2 className="font-bold text-gray-900">{t("placements.offerBoosts")}</h2>
            </div>
            {data.offerBoosts.length === 0 ? (
              <p className="p-4 text-sm text-gray-500">{t("placements.empty")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-left text-gray-500">
                    <th className="p-4">{t("table.title")}</th>
                    <th className="p-4">{t("table.business")}</th>
                    <th className="p-4">{t("placements.col.boostedAt")}</th>
                    <th className="p-4">{t("table.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.offerBoosts.map((boost) => (
                    <tr key={boost.offerId} className="border-b border-gray-50">
                      <td className="p-4">{boost.title || boost.offerId}</td>
                      <td className="p-4">{boost.name || boost.businessId}</td>
                      <td className="p-4 whitespace-nowrap text-xs">{dateLabel(boost.boostedAt)}</td>
                      <td className="p-4">
                        <button
                          onClick={() => setCancelling({ target: "offerBoost", offerId: boost.offerId, label: boost.title || boost.offerId })}
                          className="text-red-600 font-semibold"
                        >
                          {t("placements.cancel")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}

      <AdminModal isOpen={!!cancelling} title={t("placements.cancelConfirmTitle")} onClose={() => setCancelling(null)}>
        {cancelling && (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">{cancelling.label}</p>
            {/* Honest about money: this frees the surface only. */}
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-sm">
              {t("placements.refundNote")}
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setCancelling(null)} className="flex-1 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl btn-hover">
                {t("action.cancel")}
              </button>
              <button
                onClick={confirmCancel}
                disabled={busy}
                className="flex-1 py-2 bg-red-600 text-white font-semibold rounded-xl disabled:opacity-50"
              >
                {busy ? t("action.saving") : t("placements.confirm")}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
