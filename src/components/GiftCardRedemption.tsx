"use client";

import { useRef, useState } from "react";
import { CheckCircle2, Gift, Loader2, XCircle } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { formatMoney } from "@/lib/i18n/format";
import { formatGiftCardCode, normalizeGiftCardCode, spendableMinor } from "@/lib/giftCards";

const messages = mergeMessages(commonMessages, catalogueMessages);

type CardView = { maskedCode: string; currency: string; balanceMinor: number; reservedMinor: number; status: string };

/**
 * In-person gift-card use at the till, for the owner (Vouchers tab) and for
 * staff (their Redeem tab). The server does the work in one conditional
 * UPDATE and reports the new balance; nothing here trusts a local number.
 */
export default function GiftCardRedemption() {
  const t = useT(messages);
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<"" | "check" | "redeem">("");
  const [error, setError] = useState("");
  const [card, setCard] = useState<CardView | null>(null);
  const [done, setDone] = useState<{ spentMinor: number; card: CardView } | null>(null);

  // A lost response must not debit the same card twice on retry.
  const attempt = useRef<{ key: string; requestId: string } | null>(null);
  const call = async (action: "check" | "redeem", amountMinor?: number) => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("error.signInAgain"));
    if (action === "redeem") {
      const key = normalizeGiftCardCode(code) + ":" + amountMinor;
      if (attempt.current?.key !== key) attempt.current = { key, requestId: crypto.randomUUID() };
    }
    const response = await fetch("/api/gift-cards/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
      body: JSON.stringify({ action, code, ...(amountMinor ? { amountMinor, requestId: attempt.current?.requestId } : {}) }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.giftCard) throw new Error(result.error || t("giftRedeem.failed"));
    return result as { giftCard: CardView; spentMinor: number };
  };

  const check = async () => {
    if (!code.trim()) return;
    setBusy("check"); setError(""); setDone(null);
    try { setCard((await call("check")).giftCard); }
    catch (err) { setCard(null); setError(err instanceof Error ? err.message : t("giftRedeem.failed")); }
    finally { setBusy(""); }
  };

  const redeem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const value = Number(amount.replace(",", "."));
    const amountMinor = Math.round(value * 100);
    if (!code.trim() || !Number.isFinite(value) || amountMinor <= 0 || Math.abs(value * 100 - amountMinor) > 1e-6) {
      setError(t("giftRedeem.enterAmount"));
      return;
    }
    setBusy("redeem"); setError("");
    try {
      const result = await call("redeem", amountMinor);
      attempt.current = null;
      setDone({ spentMinor: result.spentMinor, card: result.giftCard });
      setCard(result.giftCard);
      setAmount("");
    } catch (err) { setError(err instanceof Error ? err.message : t("giftRedeem.failed")); }
    finally { setBusy(""); }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 md:p-8">
      <div className="flex items-center gap-3 mb-2">
        <Gift className="text-accent-ink" size={22} />
        <h3 className="text-xl font-bold font-playfair">{t("giftRedeem.title")}</h3>
      </div>
      <p className="text-sm text-gray-500 mb-6">{t("giftRedeem.intro")}</p>

      <form onSubmit={redeem} className="space-y-3">
        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider" htmlFor="gift-redeem-code">{t("giftRedeem.codeLabel")}</label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="gift-redeem-code"
            type="text"
            autoComplete="off"
            value={code}
            onChange={(e) => { setCode(e.target.value.toUpperCase()); setCard(null); setDone(null); }}
            onBlur={() => code && setCode(formatGiftCardCode(code))}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            className="flex-1 bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
          />
          <button type="button" onClick={() => void check()} disabled={!!busy || !code.trim()} className="min-h-[44px] border border-gray-200 px-5 py-3 rounded-xl font-semibold disabled:opacity-50">
            {busy === "check" ? <Loader2 size={18} className="animate-spin" /> : t("giftRedeem.check")}
          </button>
        </div>
        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider" htmlFor="gift-redeem-amount">{t("giftRedeem.amountLabel")}</label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="gift-redeem-amount"
            type="number"
            inputMode="decimal"
            min={0.01}
            step={0.01}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="flex-1 bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
          />
          <button type="submit" disabled={!!busy || !code.trim() || !amount} className="min-h-[44px] bg-rose text-white px-6 py-3 rounded-xl font-bold transition disabled:opacity-50 flex items-center justify-center gap-2 btn-hover">
            {busy === "redeem" ? <Loader2 size={18} className="animate-spin" /> : t("giftRedeem.action")}
          </button>
        </div>
      </form>

      {card && !done && (
        <div role="status" className="mt-4 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-sm">
          <p className="font-bold">{t("giftRedeem.balance", { amount: formatMoney(spendableMinor(card), card.currency) })}</p>
          {card.reservedMinor > 0 && <p className="text-gray-600">{t("giftRedeem.held", { amount: formatMoney(card.reservedMinor, card.currency) })}</p>}
        </div>
      )}
      {error && (
        <div role="alert" className="mt-4 flex items-start gap-2 bg-red-50 border border-red-100 text-red-600 rounded-xl px-4 py-3 text-sm">
          <XCircle size={18} className="shrink-0 mt-0.5" /> {error}
        </div>
      )}
      {done && (
        <div role="status" className="mt-4 flex items-start gap-2 bg-green-50 border border-green-100 text-green-700 rounded-xl px-4 py-3 text-sm">
          <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
          <p className="font-bold">{t("giftRedeem.success", {
            amount: formatMoney(done.spentMinor, done.card.currency),
            balance: formatMoney(done.card.balanceMinor, done.card.currency),
          })}</p>
        </div>
      )}
    </div>
  );
}
