"use client";

import { completedCreditOrder } from "@/lib/checkoutReceipt";
import { useEffect, useState } from "react";
import Link from "next/link";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { useT } from "@/context/LocaleContext";
import { useDelight } from "@/context/DelightContext";
import { bookingMessages } from "@/lib/i18n/messages/booking";

export default function CheckoutSuccessPage() {
  const t = useT(bookingMessages);
  const { celebrate } = useDelight();
  const [message, setMessage] = useState(t("checkout.confirming"));
  const [giftCodes, setGiftCodes] = useState<string[]>([]);

  useEffect(() => {
    const confirm = async () => {
      const token = await getSupabaseAccessToken().catch(() => null);
      const params = new URLSearchParams(window.location.search);
      const sessionId = params.get("session_id");
      // Set when the shop is paid on the business's own Stripe account.
      const stripeAccount = params.get("acct") || undefined;
      // r58: a session made with the business's own Stripe keys also names the business.
      const businessId = params.get("biz") || undefined;
      const orderId = params.get("order_id");
      if (!token || (!sessionId && !orderId)) { setMessage(t("checkout.noSession")); return; }
      try {
        if (!sessionId && orderId) {
          const receipt = await fetch("/api/orders", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
          if (!receipt.ok) throw new Error(t("checkout.noSession"));
          const { orders } = await receipt.json();
          const order = completedCreditOrder(orders, orderId);
          if (!order) throw new Error(t("checkout.noSession"));
          setGiftCodes(order.issuedGiftCardCodes || []);
          setMessage(t("checkout.confirmed"));
          celebrate("order_confirmed", { once: "checkout:" + orderId });
          return;
        }
        const response = await fetch("/api/checkout/confirm", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ sessionId, stripeAccount, businessId }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || t("checkout.failed"));
        const issuedCodes: string[] = Array.isArray(result.order?.issuedGiftCardCodes) ? result.order.issuedGiftCardCodes : [];
        setGiftCodes(issuedCodes);
        setMessage(t("checkout.confirmed"));
        // Once per checkout session: a reload confirms the same order again.
        celebrate(issuedCodes.length > 0 ? "gift_card_bought" : "order_confirmed", { once: `checkout:${sessionId}` });
      } catch (error) { setMessage(error instanceof Error ? error.message : t("checkout.failed")); }
    };
    void confirm();
  }, [t, celebrate]);

  return <main className="grid min-h-screen place-items-center bg-[#f7f7f7] p-6"><section className="w-full max-w-xl rounded-3xl bg-white p-8 text-center shadow-sm"><h1 className="font-playfair text-4xl font-bold">{t("checkout.thankYou")}</h1><p className="mt-4 text-gray-600" role="status">{message}</p>{giftCodes.length > 0 && <div className="mt-6 rounded-2xl bg-amber-50 p-5"><p className="font-bold">{t("checkout.giftCodes", { count: giftCodes.length })}</p>{giftCodes.map((code) => <code key={code} className="mt-2 block text-lg font-bold tracking-wider">{code}</code>)}<p className="mt-2 text-xs text-gray-600">{t("checkout.giftCodesBody")}</p></div>}<Link href="/customer/dashboard?tab=purchases" className="mt-7 inline-flex rounded-xl bg-black px-6 py-3 font-bold text-white btn-hover">{t("checkout.viewAccount")}</Link></section></main>;
}
