"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Copy, Check, Loader2, XCircle } from "lucide-react";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { Voucher } from "@/lib/vouchers";
import { trackPurchase } from "@/lib/analytics";
import { useT } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { bookingMessages } from "@/lib/i18n/messages/booking";

export default function OfferSuccessPage() {
  return (
    <Suspense fallback={<PageState><Loader2 className="animate-spin" size={40} /></PageState>}>
      <OfferSuccessInner />
    </Suspense>
  );
}

function PageState({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center px-6">
      <div className="text-gray-500">{children}</div>
    </main>
  );
}

function OfferSuccessInner() {
  const params = useParams();
  const offerId = params?.id as string;
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("session_id");
  // Set when the deal is paid on the business's own Stripe account.
  const stripeAccount = searchParams.get("acct") || undefined;
  // r58: a session made with the business's own Stripe keys also names the business.
  const businessId = searchParams.get("biz") || undefined;
  const t = useT(bookingMessages);
  const { celebrate } = useDelight();

  // Supabase identity - the old Firebase listener always reported "signed
  // out" here, so a paying customer could never see their voucher.
  const { user, loading: authLoading } = useSupabaseUser();
  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setError(t("voucher.signIn"));
      return;
    }
    if (!sessionId) {
      setError(t("voucher.missingSession"));
      return;
    }
    const confirm = async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) throw new Error(t("offer.error.signInAgain"));
        const res = await fetch("/api/checkout/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ sessionId, stripeAccount, businessId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || t("voucher.confirmFailed"));
        const purchasedVoucher = data.voucher as Voucher;
        setVoucher(purchasedVoucher);
        // Once per voucher: reloading this page confirms the same purchase again.
        if (purchasedVoucher?.id) celebrate("voucher_claimed", { once: `voucher:${purchasedVoucher.id}` });
        trackPurchase({ id: purchasedVoucher.id, value: purchasedVoucher.amountPaid, currency: purchasedVoucher.currency, itemName: purchasedVoucher.offerTitle });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : t("voucher.confirmError"));
      }
    };
    confirm();
  }, [user, authLoading, sessionId, stripeAccount, businessId, t, celebrate]);

  const copyCode = () => {
    if (!voucher) return;
    navigator.clipboard.writeText(voucher.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (error) {
    return (
      <PageState>
        <div className="flex flex-col items-center text-center max-w-md">
          <XCircle size={48} className="text-red-400 mb-4" />
          <h1 className="text-xl font-bold font-playfair text-gray-900 mb-2">{t("voucher.errorTitle")}</h1>
          <p className="text-gray-500 mb-6">{error}</p>
          <Link href={`/offers/${offerId}`} className="px-6 py-3 bg-accent text-black rounded-xl font-bold transition btn-hover-gold">
            {t("voucher.backToDeal")}
          </Link>
        </div>
      </PageState>
    );
  }

  if (!voucher) {
    return (
      <PageState>
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="animate-spin" size={40} />
          <p className="text-sm">{t("voucher.confirming")}</p>
        </div>
      </PageState>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center px-6 py-16">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-sm border border-gray-100 p-8 md:p-10 text-center">
        <CheckCircle2 size={56} className="text-green-500 mx-auto mb-4" />
        <h1 className="text-2xl font-playfair font-bold text-gray-900 mb-2">{t("voucher.readyTitle")}</h1>
        <p className="text-gray-500 mb-8">
          {t("voucher.readyBody", { title: voucher.offerTitle, business: voucher.businessName })}
        </p>

        <button
          onClick={copyCode}
          className="w-full flex items-center justify-between gap-3 bg-gray-50 border border-dashed border-gray-300 rounded-2xl px-6 py-5 mb-8 transition btn-hover"
        >
          <span className="text-2xl font-mono font-bold tracking-wider text-gray-900">{voucher.code}</span>
          {copied ? <Check size={20} className="text-green-500" /> : <Copy size={20} className="text-gray-500" />}
        </button>

        <div className="flex flex-col gap-3">
          <Link href="/customer/dashboard?tab=vouchers" className="w-full py-3 bg-accent text-black rounded-xl font-bold transition btn-hover-gold">
            {t("voucher.viewMine")}
          </Link>
          <Link href={`/business/${voucher.businessId}`} className="w-full py-3 bg-white text-black border border-gray-200 rounded-xl font-bold transition btn-hover">
            {t("offer.viewSalon")}
          </Link>
        </div>
      </div>
    </main>
  );
}
