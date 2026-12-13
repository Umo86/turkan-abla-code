"use client";

import { useEffect, useState } from "react";
import type { SupportedCurrency } from "@/lib/markets";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { peopleMessages } from "@/lib/i18n/messages/people";

const messages = mergeMessages(commonMessages, peopleMessages);

type Settings = { currency: SupportedCurrency; collectionEnabled: boolean; shippingEnabled: boolean; supportedCountries: ("GB" | "TR")[]; flatRateMinor: number; freeShippingThresholdMinor: number | null };
const defaults: Settings = { currency: "GBP", collectionEnabled: true, shippingEnabled: false, supportedCountries: ["GB"], flatRateMinor: 0, freeShippingThresholdMinor: null };

export default function ShippingSettingsPanel() {
  const t = useT(messages);
  const [settings, setSettings] = useState(defaults);
  const [message, setMessage] = useState("");
  const headers = async () => ({ "Content-Type": "application/json", Authorization: `Bearer ${await getSupabaseAccessToken()}`, ...(await getAppCheckHeader()) });
  useEffect(() => { const load = async () => { if (!(await getSupabaseAccessToken())) return; const response = await fetch("/api/shipping-settings", { headers: await headers() }); const result = await response.json(); if (result.shippingSettings) setSettings(result.shippingSettings); }; void load(); }, []);
  const save = async () => { setMessage(""); const response = await fetch("/api/shipping-settings", { method: "PUT", headers: await headers(), body: JSON.stringify(settings) }); const result = await response.json(); setMessage(response.ok ? t("shipping.saved") : result.error || t("shipping.error.saveFailed")); };
  return (
    <section className="rounded-3xl bg-white p-6 shadow-sm md:p-8">
      <h2 className="font-playfair text-2xl font-bold">{t("shipping.title")}</h2>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <label className="check rounded-xl border p-4">
          <input type="checkbox" checked={settings.collectionEnabled} onChange={(event) => setSettings({ ...settings, collectionEnabled: event.target.checked })}/> {t("shipping.collection")}
        </label>
        <label className="check rounded-xl border p-4">
          <input type="checkbox" checked={settings.shippingEnabled} onChange={(event) => setSettings({ ...settings, shippingEnabled: event.target.checked })}/> {t("shipping.shipping")}
        </label>
        <label className="label">
          {t("shipping.currency")}
          {/* The currency CODES are stored values, so they are never translated. */}
          <select value={settings.currency} onChange={(event) => setSettings({ ...settings, currency: event.target.value as SupportedCurrency })} className="control mt-2">
            <option value="GBP">GBP</option>
            <option value="EUR">EUR</option>
            <option value="TRY">TRY</option>
          </select>
        </label>
        <label className="label">
          {t("shipping.flatRate")}
          <input type="number" min="0" step="0.01" value={settings.flatRateMinor / 100} onChange={(event) => setSettings({ ...settings, flatRateMinor: Math.round(Number(event.target.value) * 100) })} className="control mt-2"/>
        </label>
        <label className="label">
          {t("shipping.freeThreshold")}
          <input type="number" min="0" step="0.01" value={settings.freeShippingThresholdMinor === null ? "" : settings.freeShippingThresholdMinor / 100} onChange={(event) => setSettings({ ...settings, freeShippingThresholdMinor: event.target.value ? Math.round(Number(event.target.value) * 100) : null })} className="control mt-2"/>
        </label>
        <div>
          <p className="label">{t("shipping.countries")}</p>
          <div className="mt-2 flex gap-3">
            {(["GB", "TR"] as const).map((country) => (
              <label key={country} className="check rounded-xl border p-3">
                <input type="checkbox" checked={settings.supportedCountries.includes(country)} onChange={(event) => setSettings({ ...settings, supportedCountries: event.target.checked ? [...settings.supportedCountries, country] : settings.supportedCountries.filter((item) => item !== country) })}/>
                {country === "GB" ? t("shipping.country.gb") : t("shipping.country.tr")}
              </label>
            ))}
          </div>
        </div>
      </div>
      <button type="button" onClick={() => void save()} className="mt-6 rounded-xl bg-black px-5 py-3 font-bold text-white btn-hover">{t("shipping.save")}</button>
      {message && <p role="status" className="mt-3 text-sm">{message}</p>}
    </section>
  );
}
