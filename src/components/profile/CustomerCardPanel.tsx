"use client";

import { useEffect, useState } from "react";
import { useT } from "@/context/LocaleContext";
import { profilesMessages } from "@/lib/i18n/messages/profiles";
import { authedFetch } from "@/lib/verifyLaterClient";
import type { CustomerCard } from "@/lib/customerCard";
import CustomerCardView from "./CustomerCardView";

type State = { status: "loading" } | { status: "ready"; card: CustomerCard } | { status: "unavailable" };

/**
 * The business side: a customer's Turkan Abla profile inside the Clients
 * panel. Fetched from /api/business/customer-card, which answers only for a
 * customer with a booking at this business (404 otherwise - shown as "not
 * available", never as an error about the person).
 */
export default function CustomerCardPanel({ customerId }: { customerId: string }) {
  const t = useT(profilesMessages);
  const [state, setState] = useState<State>({ status: "loading" });
  const [loadedFor, setLoadedFor] = useState(customerId);
  if (loadedFor !== customerId) {
    setLoadedFor(customerId);
    setState({ status: "loading" });
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await authedFetch(`/api/business/customer-card?customerId=${encodeURIComponent(customerId)}`, { method: "GET" });
        const result = await response.json().catch(() => ({}));
        if (cancelled) return;
        setState(response.ok && result.card ? { status: "ready", card: result.card as CustomerCard } : { status: "unavailable" });
      } catch {
        if (!cancelled) setState({ status: "unavailable" });
      }
    })();
    return () => { cancelled = true; };
  }, [customerId]);

  return (
    <section aria-labelledby="customer-card-title" className="mb-8" data-customer-card-panel>
      <h3 id="customer-card-title" className="mb-2 text-sm font-bold text-gray-900">{t("card.business.title")}</h3>
      {state.status === "loading" && <p role="status" className="rounded-2xl border border-gray-100 bg-gray-50 p-4 text-sm text-gray-600">{t("card.loading")}</p>}
      {state.status === "unavailable" && <p className="rounded-2xl border border-gray-100 bg-gray-50 p-4 text-sm text-gray-600">{t("card.unavailable")}</p>}
      {state.status === "ready" && <CustomerCardView card={state.card} mode="business" />}
    </section>
  );
}
