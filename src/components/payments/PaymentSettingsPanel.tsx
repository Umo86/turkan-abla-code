"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CreditCard, Loader2 } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useT } from "@/context/LocaleContext";
import { paymentMethodsMessages } from "@/lib/i18n/messages/paymentMethods";
import { cardAvailableInCountry, isPaymentMethodsChoice, type PaymentMethodsChoice } from "@/lib/paymentMethods";
import { PaymentMethodsOptions, PaymentsHelp } from "@/components/payments/PaymentMethodsChooser";

interface PaymentSettings {
  paymentMethods: PaymentMethodsChoice;
  country: string;
  cardAvailable: boolean;
  stripeConnected: boolean;
  cardReady: boolean;
  cardPending: boolean;
}

/**
 * Dashboard settings: "How will your customers pay?" - change the choice made
 * during sign-up, see whether card payments are actually on, jump to the
 * Payouts tab to connect Stripe, and ask for help.
 * Saved through /api/account/payment-methods (service role).
 */
export default function PaymentSettingsPanel({ onOpenPayouts }: { onOpenPayouts: () => void }) {
  const t = useT(paymentMethodsMessages);
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [value, setValue] = useState<PaymentMethodsChoice | "">("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const headers = useCallback(async () => {
    const token = await getSupabaseAccessToken();
    return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(await getAppCheckHeader().catch(() => ({}))) };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/account/payment-methods", { headers: await headers() });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "");
        if (cancelled) return;
        setSettings(result as PaymentSettings);
        setValue(isPaymentMethodsChoice(result.paymentMethods) ? result.paymentMethods : "cash");
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  const save = async () => {
    if (!value) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/account/payment-methods", {
        method: "POST",
        headers: await headers(),
        body: JSON.stringify({ paymentMethods: value }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "");
      setSettings(result as PaymentSettings);
      setNotice(t("pm.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "");
    } finally {
      setSaving(false);
    }
  };

  const wantsCard = value === "card" || value === "both";
  const changed = settings !== null && value !== settings.paymentMethods;

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm md:p-8">
      <div className="mb-1 flex items-center gap-3">
        <CreditCard className="text-accent-ink" size={22} aria-hidden="true" />
        <h3 className="font-playfair text-xl font-bold">{t("pm.settingsTitle")}</h3>
      </div>
      <p className="mb-5 text-sm text-gray-600">{t("pm.lede")}</p>

      {!settings && !error ? (
        <p role="status" className="flex items-center gap-2 py-4 text-sm text-gray-500">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
        </p>
      ) : settings ? (
        <>
          <p className="mb-3 font-bold text-gray-900">{t("pm.title")}</p>
          <PaymentMethodsOptions country={settings.country} value={value} onChange={(next) => { setValue(next); setNotice(""); }} name="settings-payment-methods" />

          {settings.cardAvailable && (
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving || !changed}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-black px-5 font-bold text-white transition disabled:opacity-50 btn-hover"
              >
                {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                {saving ? t("pm.saving") : t("pm.save")}
              </button>
              {notice && <p role="status" className="text-sm font-semibold text-green-700">{notice}</p>}
            </div>
          )}

          {settings.cardAvailable && wantsCard && !changed && (
            <div className="mt-4 rounded-xl border border-gray-100 bg-gray-50 p-4 text-sm">
              {settings.cardReady ? (
                <p className="flex items-center gap-2 font-semibold text-green-800">
                  <CheckCircle2 size={16} aria-hidden="true" /> {t("pm.status.cardReady")}
                </p>
              ) : (
                <>
                  <p className="text-gray-800">{t("pm.status.cardPending")}</p>
                  <button
                    type="button"
                    onClick={onOpenPayouts}
                    className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-accent px-4 font-bold text-black transition btn-hover-gold"
                  >
                    {t("pm.connectStripe")}
                  </button>
                </>
              )}
            </div>
          )}
        </>
      ) : null}

      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="mt-6">
        <PaymentsHelp cardAvailable={settings ? cardAvailableInCountry(settings.country) : true} />
      </div>
    </div>
  );
}
