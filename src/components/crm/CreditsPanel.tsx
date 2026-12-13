"use client";

import { useEffect, useState } from "react";
import { Mail, MessageSquare } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { formatMoneyGbp, formatNumber, formatShortDate } from "@/lib/i18n/format";
import { crmFetch, type CrmOverview } from "@/lib/crm/crmClient";
import { EMAIL_PER_MONTH } from "@/lib/plans";
import { EMAIL_PACKS, EMAIL_PACK_ORDER, SMS_PACKS, SMS_PACK_ORDER, pencePerCredit, pencePerEmail } from "@/lib/billingCatalogue";

interface Purchase {
  channel: "email" | "sms";
  credits: number;
  reason: "purchase" | "grant";
  created_at: string;
}

/**
 * Balances, the monthly included emails, pack purchase (Stripe Checkout,
 * prices from billingCatalogue.ts) and purchase history. Every account type
 * can buy both kinds of pack.
 */
export default function CreditsPanel({ overview, checkoutState }: { overview: CrmOverview; checkoutState: "purchased" | "cancelled" | null }) {
  const t = useT(crmMessages);
  const { locale } = useLocale();
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const n = (v: number) => formatNumber(locale, v);
  const b = overview.balances;

  useEffect(() => {
    crmFetch<{ purchases: Purchase[] }>("/api/crm/credits")
      .then((r) => setPurchases(r.purchases))
      .catch(() => setPurchases([]));
  }, []);

  const buy = async (kind: "email" | "sms", pack: string) => {
    setBusy(pack);
    setError("");
    try {
      const result = await crmFetch<{ url?: string }>(kind === "email" ? "/api/billing/email-credits" : "/api/billing/sms-credits", { body: { pack, returnTo: "crm" } });
      if (result.url) window.location.assign(result.url);
      else throw new Error(t("err.checkoutUnavailable"));
    } catch (e) {
      // The SMS route answers in its own words; anything technical (a missing
      // Stripe price on a test site) becomes the friendly sentence.
      const message = e instanceof Error ? e.message : "";
      setError(!message || /stripe|price|key|configured|request failed/i.test(message) ? t("err.checkoutUnavailable") : message);
      setBusy(null);
    }
  };

  const packButton = (kind: "email" | "sms", id: string, credits: number, priceMinor: number, pence: number) => (
    <div key={id} className="flex flex-col rounded-2xl border border-gray-100 bg-white p-4 text-center shadow-sm">
      <p className="font-bold">{t(kind === "email" ? "credits.pack.email" : "credits.pack.sms", { count: n(credits) })}</p>
      <p className="mt-1 text-2xl font-bold">{formatMoneyGbp(priceMinor)}</p>
      <p className="text-xs text-gray-600">{t("credits.pack.per", { price: pence.toFixed(1) })}</p>
      <button type="button" disabled={busy !== null} onClick={() => void buy(kind, id)} className="mt-3 min-h-[44px] rounded-xl bg-black text-sm font-semibold text-white disabled:opacity-50 btn-hover">
        {busy === id ? t("credits.redirecting") : t("credits.pack.buy")}
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold">{t("credits.title")}</h2>
      {checkoutState === "purchased" && <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800">{t("credits.purchased")}</p>}
      {checkoutState === "cancelled" && <p role="status" className="rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-700">{t("credits.cancelledCheckout")}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl bg-black p-5 text-white">
          <p className="flex items-center gap-2 text-sm font-semibold text-[#F2BE71]"><Mail size={16} aria-hidden /> {t("credits.email")}</p>
          <p className="mt-2 text-4xl font-bold">{n(b.emailCredits)}</p>
          <p className="mt-3 text-sm font-semibold">{t("credits.allowance")}</p>
          <p className="text-sm text-white/80">
            {b.emailAllowance > 0 ? t("credits.allowanceLeft", { left: n(b.emailAllowanceLeft), total: n(b.emailAllowance) }) : t("credits.noAllowance", { smallEmails: n(EMAIL_PER_MONTH.small), bigEmails: n(EMAIL_PER_MONTH.big) })}
          </p>
          {b.emailAllowance > 0 && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/20" aria-hidden>
              <div className="h-full bg-[#F2BE71]" style={{ width: `${Math.min(100, (b.emailAllowanceLeft / b.emailAllowance) * 100)}%` }} />
            </div>
          )}
        </div>
        <div className="rounded-2xl border border-gray-100 bg-white p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-700"><MessageSquare size={16} aria-hidden /> {t("credits.sms")}</p>
          <p className="mt-2 text-4xl font-bold">{n(b.smsCredits)}</p>
          {/* Appointment-reminder texts belong to Silver/Gold - not said to a Turkey member. */}
          {!overview.business.turkey && <p className="mt-3 text-xs text-gray-600">{t("credits.smsNote")}</p>}
          {overview.business.turkey && <p className="mt-2 text-xs text-amber-800">{t("warn.turkeySms")}</p>}
        </div>
      </div>
      <p className="text-sm text-gray-700">{t("credits.how")}</p>

      <section aria-labelledby="crm-buy-email">
        <h3 id="crm-buy-email" className="mb-3 font-bold">{t("credits.buyEmail")}</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {EMAIL_PACK_ORDER.map((id) => packButton("email", id, EMAIL_PACKS[id].credits, EMAIL_PACKS[id].priceMinor, pencePerEmail(EMAIL_PACKS[id])))}
        </div>
      </section>
      <section aria-labelledby="crm-buy-sms">
        <h3 id="crm-buy-sms" className="mb-3 font-bold">{t("credits.buySms")}</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {SMS_PACK_ORDER.map((id) => packButton("sms", id, SMS_PACKS[id].credits, SMS_PACKS[id].priceMinor, pencePerCredit(SMS_PACKS[id])))}
        </div>
      </section>

      <section aria-labelledby="crm-history">
        <h3 id="crm-history" className="mb-3 font-bold">{t("credits.history")}</h3>
        {purchases === null ? (
          <p className="text-sm text-gray-500">{t("shell.loading")}</p>
        ) : purchases.length === 0 ? (
          <p className="text-sm text-gray-600">{t("credits.historyEmpty")}</p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white">
            {purchases.map((p, i) => (
              <li key={i} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-semibold">{t(p.channel === "email" ? "credits.history.email" : "credits.history.sms")}</span>
                  <span className="text-gray-500"> · {t(p.reason === "grant" ? "credits.history.grant" : "credits.history.purchase")}</span>
                </span>
                <span className="text-right">
                  <span className="block font-bold">+{n(p.credits)}</span>
                  <span className="block text-xs text-gray-500">{formatShortDate(locale, new Date(p.created_at))}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
