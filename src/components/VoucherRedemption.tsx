"use client";

import { useState } from "react";
import { useBusinessContext } from "@/context/BusinessContext";
import { CheckCircle2, XCircle, Ticket, Loader2 } from "lucide-react";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { redeemVoucherByCode, Voucher } from "@/lib/vouchers";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { formatMoney } from "@/lib/i18n/format";

const messages = mergeMessages(commonMessages, catalogueMessages);

export default function VoucherRedemption() {
  const { currency } = useBusinessContext();
  // Supabase identity - auth.currentUser is always null on this branch, so
  // redemption silently did nothing for every signed-in business.
  const { user } = useSupabaseUser();
  const t = useT(messages);
  const { locale } = useLocale();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Voucher | null>(null);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !code.trim()) return;

    setLoading(true);
    setError("");
    setResult(null);
    try {
      const voucher = await redeemVoucherByCode(code.trim(), locale);
      setResult(voucher);
      setCode("");
    } catch (err: any) {
      setError(err.message || t("state.error"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 md:p-8">
      <div className="flex items-center gap-3 mb-2">
        <Ticket className="text-accent-ink" size={22} />
        <h3 className="text-xl font-bold font-playfair">{t("redeem.title")}</h3>
      </div>
      <p className="text-sm text-gray-500 mb-6">{t("redeem.intro")}</p>

      <form onSubmit={handleRedeem} className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          aria-label={t("redeem.placeholder")}
          placeholder={t("redeem.placeholder")}
          className="flex-1 bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
        />
        <button
          type="submit"
          disabled={loading || !code.trim()}
          className="bg-rose text-white px-6 py-3 rounded-xl font-bold transition disabled:opacity-50 flex items-center justify-center gap-2 btn-hover"
        >
          {loading ? <Loader2 size={18} className="animate-spin" /> : t("redeem.action")}
        </button>
      </form>

      {error && (
        <div className="mt-4 flex items-start gap-2 bg-red-50 border border-red-100 text-red-600 rounded-xl px-4 py-3 text-sm">
          <XCircle size={18} className="shrink-0 mt-0.5" /> {error}
        </div>
      )}

      {result && (
        <div className="mt-4 flex items-start gap-2 bg-green-50 border border-green-100 text-green-700 rounded-xl px-4 py-3 text-sm">
          <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">{t("redeem.success", { title: result.offerTitle })}</p>
            <p>{result.customerName} &middot; {t("redeem.paid", { amount: formatMoney(Math.round((result.amountPaid || 0) * 100), currency) })}</p>
            {result.sessionsTotal != null && (
              <p className="font-semibold mt-1">
                {t("redeem.sessions", { remaining: String(result.sessionsRemaining ?? 0), total: result.sessionsTotal })}
                {result.sessionsRemaining === 0 && ` — ${t("redeem.packageUsed")}`}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
