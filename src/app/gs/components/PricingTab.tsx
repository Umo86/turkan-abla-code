"use client";

import { useCallback, useEffect, useState } from "react";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { adminHeaders } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

type LabelKey = keyof typeof adminMessages.en;

/**
 * Keyed by PRICE_FIELDS names in src/lib/platformPricing.ts. Only the fields
 * the server actually returns are rendered and saved, so this list can carry a
 * field the deployed catalogue does not have yet without breaking either side.
 */
const FIELDS: { key: string; labelKey: LabelKey; hintKey: LabelKey }[] = [
  { key: "offerBoost7dMinor", labelKey: "pricing.field.offerBoost7d", hintKey: "pricing.hint.offerBoost7d" },
  { key: "searchBoostWeeklyMinor", labelKey: "pricing.field.searchBoostWeekly", hintKey: "pricing.hint.searchBoostWeekly" },
  { key: "searchBoostMonthlyMinor", labelKey: "pricing.field.searchBoostMonthly", hintKey: "pricing.hint.searchBoostMonthly" },
  { key: "homepagePlacementWeeklyMinor", labelKey: "pricing.field.homepageWeekly", hintKey: "pricing.hint.homepageWeekly" },
  { key: "homepagePlacementMonthlyMinor", labelKey: "pricing.field.homepageMonthly", hintKey: "pricing.hint.homepageMonthly" },
  { key: "categoryPlacementWeeklyMinor", labelKey: "pricing.field.categoryWeekly", hintKey: "pricing.hint.categoryWeekly" },
  { key: "categoryPlacementMonthlyMinor", labelKey: "pricing.field.categoryMonthly", hintKey: "pricing.hint.categoryMonthly" },
];

/** Pounds shown in the input, pence stored server-side. */
const toPounds = (minor: number) => (minor / 100).toFixed(2);
const toMinor = (pounds: string) => Math.round(Number(pounds) * 100);

export default function PricingTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [available, setAvailable] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const seedFromPricing = (pricing: Record<string, unknown>) => {
    const present = FIELDS.filter((field) => typeof pricing[field.key] === "number");
    setAvailable(present.map((field) => field.key));
    setDraft(Object.fromEntries(present.map((field) => [field.key, toPounds(pricing[field.key] as number)])));
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/settings/pricing", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("pricing.loadFailed"));
      seedFromPricing((result.pricing ?? {}) as Record<string, unknown>);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("pricing.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload: Record<string, number> = {};
      for (const field of FIELDS) {
        if (!available.includes(field.key)) continue;
        const minor = toMinor(draft[field.key] ?? "");
        if (!Number.isInteger(minor) || minor <= 0) {
          throw new Error(t("pricing.invalid", { field: t(field.labelKey) }));
        }
        payload[field.key] = minor;
      }
      const response = await fetch("/api/admin/settings/pricing", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("pricing.updateFailed"));
      seedFromPricing((result.pricing ?? {}) as Record<string, unknown>);
      setNotice(t("pricing.updated"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("pricing.updateFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("pricing.title")}</h1>
        <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.refresh")}</button>
      </div>

      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}
      {notice && <div className="mb-4 p-4 bg-green-50 border border-green-200 text-green-800 rounded-xl text-sm">{notice}</div>}

      <div className="bg-white rounded-2xl shadow-sm p-6 max-w-2xl">
        <p className="mb-6 text-sm text-gray-600">{t("pricing.intro")}</p>

        {loading ? (
          <p className="text-gray-500 text-sm">{t("state.loading")}</p>
        ) : (
          <div className="space-y-5">
            {FIELDS.filter((field) => available.includes(field.key)).map((field) => (
              <div key={field.key}>
                <label htmlFor={`price-${field.key}`} className="block text-sm font-semibold text-gray-900">{t(field.labelKey)}</label>
                <p className="mt-0.5 mb-2 text-xs text-gray-500">{t(field.hintKey)}</p>
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 font-semibold">£</span>
                  <input
                    id={`price-${field.key}`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={draft[field.key] ?? ""}
                    onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
                    className="w-40 rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold outline-none focus:border-accent"
                  />
                </div>
              </div>
            ))}

            <button
              onClick={save}
              disabled={saving}
              className="mt-2 rounded-xl bg-accent px-6 py-3 text-sm font-bold text-black disabled:opacity-50 btn-hover-gold"
            >
              {saving ? t("action.saving") : t("pricing.save")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
