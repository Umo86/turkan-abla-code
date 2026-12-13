"use client";

import { useEffect, useState } from "react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useT } from "@/context/LocaleContext";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";

/**
 * Stripe sends the business back to /dashboard?boost=success&session_id=... .
 * The webhook is the source of truth, but it can lag by a few seconds, so this
 * confirms the same session directly. Both paths share the offerBoosts/{sessionId}
 * key, so whichever lands first wins and the other is a no-op.
 */
type BoostMessageKey = "boost.placementActive" | "boost.featured";

export default function BoostConfirmer() {
  const t = useT(dashboardMessages);
  // The KEY is held in state, not the sentence: a language switch has to
  // re-render this banner in the new language, and it does not re-run the
  // effect that confirmed the Stripe session.
  const [messageKey, setMessageKey] = useState<BoostMessageKey | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("session_id");

    if (params.get("placement") === "success") setMessageKey("boost.placementActive");
    // Only the £5 feature boost and the placement slots come back through here.
    // Publishing an offer never opens a checkout now, so there is no ?listing
    // return to confirm.
    if (params.get("boost") !== "success" || !sessionId) {
      if (params.get("placement")) window.history.replaceState({}, "", window.location.pathname);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        // Supabase token - /api/boost/confirm verifies one, so the Firebase ID
        // token this used to send meant a boost was never confirmed in-session.
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const response = await fetch("/api/boost/confirm", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            ...(await getAppCheckHeader().catch(() => ({}))),
          },
          body: JSON.stringify({ sessionId }),
        });
        if (!cancelled && response.ok) setMessageKey("boost.featured");
      } catch {
        // The webhook still applies the boost; no need to alarm the user here.
      } finally {
        if (!cancelled) window.history.replaceState({}, "", window.location.pathname);
      }
    })();

    return () => { cancelled = true; };
  }, []);

  if (!messageKey) return null;
  return (
    <div className="mb-6 rounded-2xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-800">
      {t(messageKey)}
    </div>
  );
}
