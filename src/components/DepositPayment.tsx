"use client";

import { useState } from "react";
import { loadStripe } from "@stripe/stripe-js/pure";
import type { Stripe as StripeJs } from "@stripe/stripe-js";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { Loader2 } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { formatMoney } from "@/lib/i18n/format";
import { KLARNA_UK_TERMS_URL } from "@/lib/klarna";

const messages = mergeMessages(commonMessages, bookingMessages);

/**
 * One Stripe.js instance per account. A payment made on the business's OWN
 * Stripe account (a direct charge - src/lib/connectRouting.ts) can only be
 * confirmed by Stripe.js loaded with that `stripeAccount`; a legacy charge on
 * the platform uses the plain instance ("" key).
 *
 * r58: a payment made with the business's OWN Stripe keys is confirmed by
 * Stripe.js loaded with the business's own publishable key - no
 * `stripeAccount` (it is not a Connect account of ours).
 */
const stripePromises = new Map<string, Promise<StripeJs | null>>();
export function stripeJsFor(stripeAccount?: string | null, publishableKey?: string | null) {
  const ownKey = publishableKey && /^pk_(live|test)_[0-9A-Za-z]+$/.test(publishableKey) ? publishableKey : "";
  const account = ownKey ? "" : stripeAccount || "";
  const cacheKey = ownKey ? `own:${ownKey}` : account;
  let promise = stripePromises.get(cacheKey);
  if (!promise) {
    const platformKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    const key = ownKey || (platformKey && !platformKey.includes("REPLACE_WITH") ? platformKey : "");
    promise = key ? loadStripe(key, account ? { stripeAccount: account } : undefined) : Promise.resolve(null);
    stripePromises.set(cacheKey, promise);
  }
  return promise;
}

/** True when the browser has a Stripe publishable key to pay with. */
export function depositPaymentConfigured(): boolean {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  return Boolean(key && !key.includes("REPLACE_WITH"));
}

interface DepositPaymentProps {
  clientSecret: string;
  /** The business's own Stripe account the payment lives on, or null (platform). */
  stripeAccount?: string | null;
  /** r58: the business's own publishable key (own Stripe keys), or null. */
  publishableKey?: string | null;
  /** True when this pays the whole price (no balance) rather than a deposit. */
  paidInFull?: boolean;
  currency: string;
  depositMinor: number;
  balanceDueMinor: number;
  /**
   * True only when the server created this PaymentIntent with Klarna listed
   * (GBP, UK business with live Stripe charges, plan covers Klarna's cost).
   * Never inferred in the browser - see src/lib/klarna.ts.
   */
  klarnaAvailable?: boolean;
  /** Called once Stripe reports the payment succeeded (or is processing); `status` is the PaymentIntent status. */
  onPaid: (status?: string) => void;
  /** Called when the customer backs out; the held booking is cancelled by the caller. */
  onCancel: () => void;
  cancelling?: boolean;
}

function DepositForm({ currency, depositMinor, balanceDueMinor, klarnaAvailable, paidInFull, onPaid, onCancel, cancelling }: Omit<DepositPaymentProps, "clientSecret" | "stripeAccount" | "publishableKey">) {
  const t = useT(messages);
  const stripe = useStripe();
  const elements = useElements();
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!stripe || !elements) return;
    setPaying(true);
    setError("");
    try {
      const result = await stripe.confirmPayment({
        elements,
        // Klarna and other redirect methods come back here; the webhook marks the
        // booking paid, and the bookings tab shows it.
        confirmParams: { return_url: `${window.location.origin}/customer/dashboard?tab=bookings` },
        redirect: "if_required",
      });
      if (result.error) {
        setError(result.error.message || t("modal.deposit.failed"));
        return;
      }
      onPaid(result.paymentIntent?.status);
    } catch {
      setError(t("modal.deposit.failed"));
    } finally {
      setPaying(false);
    }
  };

  const deposit = formatMoney(depositMinor, currency);
  const balance = formatMoney(balanceDueMinor, currency);

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="text-center">
        <p className="text-sm text-gray-700">
          {paidInFull ? t("modal.payFull.body", { amount: deposit }) : balanceDueMinor > 0 ? t("modal.deposit.body", { deposit, balance }) : t("modal.deposit.bodyFull", { deposit })}
        </p>
        <p className="mt-1 text-xs text-gray-500">{t("modal.deposit.hold")}</p>
        {klarnaAvailable && (
          // Klarna's name in text only - no logo or badge (brand assets need
          // Klarna's permission). The risk warning sits with the invitation, on
          // the same screen and at least half its size, per Klarna's UK
          // promotion rules; "unregulated" is deliberately NOT said - Pay in 3
          // is FCA-regulated Deferred Payment Credit since 15 July 2026.
          <div className="mt-3 rounded-xl border border-gray-200 bg-cream px-3 py-2.5 text-left">
            <p className="text-sm font-semibold text-gray-900">{t("modal.deposit.klarna.title")}</p>
            <p className="mt-1 text-xs leading-relaxed text-gray-600">
              {t("modal.deposit.klarna.warning")}{" "}
              <a
                href={KLARNA_UK_TERMS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center font-semibold text-accent-ink underline underline-offset-2"
              >
                {t("modal.deposit.klarna.terms")}
              </a>
            </p>
          </div>
        )}
      </div>
      <PaymentElement />
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={!stripe || paying || cancelling}
        className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-accent py-3.5 font-bold text-black transition disabled:cursor-not-allowed disabled:opacity-50 btn-hover-gold"
      >
        {paying && <Loader2 size={18} className="animate-spin" />}
        {paying ? t("modal.deposit.paying") : t("modal.deposit.pay", { deposit })}
      </button>
      <button
        type="button"
        onClick={onCancel}
        disabled={paying || cancelling}
        className="min-h-[44px] w-full text-sm font-semibold text-gray-600 underline underline-offset-4 disabled:opacity-50"
      >
        {t("modal.deposit.cancel")}
      </button>
    </form>
  );
}

export default function DepositPayment({ clientSecret, stripeAccount, publishableKey, ...rest }: DepositPaymentProps) {
  return (
    <Elements key={publishableKey ? `own:${publishableKey}` : stripeAccount || "platform"} stripe={stripeJsFor(stripeAccount, publishableKey)} options={{ clientSecret }}>
      <DepositForm {...rest} />
    </Elements>
  );
}
