"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Banknote } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { useT } from "@/context/LocaleContext";
import { payoutsMessages } from "@/lib/i18n/messages/payouts";
import { takesOnlinePayments } from "@/lib/markets";

/**
 * Overview nudge for a UK/EU owner who chose card payments (card or both)
 * but cannot take them yet: no connected Stripe account, or one whose
 * onboarding is unfinished. Points at the Payouts tab. Reads only the stored
 * state (GET, no Stripe call), and shows nothing for Turkey, for a
 * cash-only business, while loading, or once payments are on.
 */
export default function PayoutsNudge({ country, onOpen, onReady }: { country: string | null; onOpen: () => void; onReady?: () => void }) {
  const t = useT(payoutsMessages);
  const online = country !== null && takesOnlinePayments(country);
  const [state, setState] = useState<"unknown" | "none" | "incomplete" | "ready">("unknown");
  // r34: the status check has finished (any outcome) - see onReady.
  const [checked, setChecked] = useState(false);
  const settled = country !== null && (!online || checked);
  useEffect(() => {
    if (settled) onReady?.();
  }, [settled, onReady]);

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const res = await fetch("/api/stripe/connect-status", { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        const wantsCard = data.paymentMethods === "card" || data.paymentMethods === "both";
        // r58: the business's own Stripe keys come first (they win over Connect).
        const own = data.ownKeys && typeof data.ownKeys === "object" ? (data.ownKeys as { connected?: unknown; chargesEnabled?: unknown }) : null;
        if (wantsCard && own?.connected === true) {
          setState(own.chargesEnabled === true ? "ready" : "incomplete");
          return;
        }
        setState(!wantsCard ? "ready" : !data.accountId ? "none" : data.chargesEnabled === true ? "ready" : "incomplete");
      } catch {
        /* a nudge only - stay quiet on failure */
      } finally {
        if (!cancelled) setChecked(true);
      }
    })();
    return () => { cancelled = true; };
  }, [online]);

  // Outside the Stripe Connect countries there is nothing to nudge about: the
  // Payouts tab explains, quietly, that customers pay at the business.
  if (!online || state === "unknown" || state === "ready") return null;
  const incomplete = state === "incomplete";

  return (
    <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-accent/40 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-accent">
          <Banknote size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="font-playfair text-lg font-bold">{incomplete ? t("payoutsTab.nudge.incompleteTitle") : t("payoutsTab.nudge.title")}</p>
          <p className="mt-0.5 text-sm text-gray-600">{incomplete ? t("payoutsTab.nudge.incompleteBody") : t("payoutsTab.nudge.body")}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-black px-5 py-3 text-sm font-bold text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 sm:w-auto btn-hover"
      >
        {t("payoutsTab.nudge.cta")} <ArrowRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
