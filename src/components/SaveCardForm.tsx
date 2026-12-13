"use client";

import { useEffect, useState, useCallback } from "react";
import { loadStripe } from "@stripe/stripe-js/pure";
import type { Stripe as StripeJs } from "@stripe/stripe-js";
import { Elements, CardElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { CreditCard, Trash2, Plus } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { peopleMessages } from "@/lib/i18n/messages/people";

const messages = mergeMessages(commonMessages, peopleMessages);

let stripePromise: Promise<StripeJs | null> | null = null;
function getStripePromise() {
  if (!stripePromise) {
    const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    stripePromise = key && !key.includes("REPLACE_WITH") ? loadStripe(key) : Promise.resolve(null);
  }
  return stripePromise;
}

interface Card {
  id: string;
  brand?: string;
  last4?: string;
  expMonth?: number;
  expYear?: number;
}

// Supabase access token: the card routes verify one via requireServerUser, so a
// Firebase ID token is rejected outright - which took the saved card, and with it
// deposits and no-show fees, out of reach.
//
// `signedOutMessage` is passed in rather than hard-coded: this helper lives
// outside the component, so it cannot call the `useT` hook itself.
async function authedFetch(path: string, signedOutMessage: string, init: RequestInit = {}) {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error(signedOutMessage);
  return fetch(path, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

function AddCardInner({ onSaved }: { onSaved: () => void }) {
  const t = useT(messages);
  const stripe = useStripe();
  const elements = useElements();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setLoading(true);
    setError("");
    try {
      const res = await authedFetch("/api/stripe/create-setup-intent", t("cards.notSignedIn"), { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("cards.error.setupFailed"));

      const cardElement = elements.getElement(CardElement);
      if (!cardElement) throw new Error(t("cards.error.notReady"));

      const result = await stripe.confirmCardSetup(data.clientSecret, {
        payment_method: { card: cardElement },
      });

      if (result.error) {
        setError(result.error.message || t("cards.error.saveFailed"));
      } else {
        onSaved();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("cards.error.saveFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="p-4 border border-gray-200 rounded-xl bg-white">
        <CardElement options={{ style: { base: { fontSize: "16px" } } }} />
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {/* Off-session charge mandate (Stripe MIT rules + UK consumer law):
          saving a card with this wording on screen is the customer's
          authorisation for later deposit / no-show charges. */}
      <p className="text-xs leading-snug text-gray-500">{t("cards.mandate")}</p>
      <button
        type="submit"
        disabled={!stripe || loading}
        className="px-6 py-3 bg-rose text-white rounded-xl font-bold disabled:opacity-50 transition flex items-center gap-2 btn-hover"
      >
        <Plus size={16} /> {loading ? t("cards.saving") : t("cards.save")}
      </button>
    </form>
  );
}

export default function SaveCardForm() {
  const t = useT(messages);
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const configured = !!(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY && !process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY.includes("REPLACE_WITH"));

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authedFetch("/api/stripe/list-payment-methods", t("cards.notSignedIn"));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("cards.error.loadFailed"));
      setCards(data.cards || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("cards.error.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (configured) refresh();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDetach = async (id: string) => {
    try {
      await authedFetch("/api/stripe/detach-payment-method", t("cards.notSignedIn"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethodId: id }),
      });
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("cards.error.removeFailed"));
    }
  };

  if (!configured) {
    // A developer-configuration notice: the env var names and the file name are
    // literals, so they are interpolated rather than translated.
    return (
      <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-sm">
        {t("cards.notConfigured", {
          secretKey: "STRIPE_SECRET_KEY",
          publishableKey: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
          file: ".env.local",
        })}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {loading ? (
        <p className="text-sm text-gray-500">{t("cards.loading")}</p>
      ) : cards.length === 0 ? (
        <p className="text-sm text-gray-500">{t("cards.none")}</p>
      ) : (
        <div className="space-y-3">
          {cards.map((c) => (
            <div key={c.id} className="flex items-center justify-between p-4 bg-gray-50 rounded-xl border border-gray-100">
              <div className="flex items-center gap-3">
                <CreditCard className="text-gray-500" size={20} />
                <div className="text-sm">
                  {/* Brand and last four digits come from Stripe - never translated. */}
                  <p className="font-semibold capitalize">{c.brand} •••• {c.last4}</p>
                  <p className="text-gray-500">{t("cards.expires", { month: c.expMonth ?? "", year: c.expYear ?? "" })}</p>
                </div>
              </div>
              <button onClick={() => handleDetach(c.id)} aria-label={t("cards.removeAria")} className="p-2 text-red-500 hover:bg-red-50 rounded-xl transition">
                <Trash2 size={18} />
              </button>
            </div>
          ))}
        </div>
      )}

      {showAdd ? (
        <Elements stripe={getStripePromise()}>
          <AddCardInner
            onSaved={() => {
              setShowAdd(false);
              refresh();
            }}
          />
        </Elements>
      ) : (
        <button
          onClick={() => setShowAdd(true)}
          className="px-6 py-3 bg-gray-100 text-gray-700 rounded-xl font-bold transition flex items-center gap-2 btn-hover"
        >
          <Plus size={16} /> {t("cards.add")}
        </button>
      )}
    </div>
  );
}
