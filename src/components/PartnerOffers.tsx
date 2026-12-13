"use client";

import { useEffect, useState } from "react";
import { Briefcase, ExternalLink } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useT } from "@/context/LocaleContext";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";

/**
 * "Business Services" - partner services curated by the platform (printing,
 * SEO, web design...). Clicking an offer opens the partner's site in a new
 * tab; a fire-and-forget beacon counts the click for the admin panel. Written
 * for non-technical owners: plain cards, one obvious button each.
 */

interface PartnerOffer {
  id: string;
  title: string;
  description: string;
  category: string;
  url: string;
  imageUrl: string;
  priceLabel: string;
}

export default function PartnerOffers() {
  const t = useT(catalogueMessages);
  const [offers, setOffers] = useState<PartnerOffer[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const response = await fetch("/api/partner-offers", {
          headers: { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
        });
        const result = await response.json();
        if (response.ok && !cancelled) setOffers(result.offers || []);
      } catch {
        // Empty state below covers a failed load - nothing scary for the owner.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const openOffer = (offer: PartnerOffer) => {
    // Open first so the popup isn't blocked, then count the click.
    window.open(offer.url, "_blank", "noopener");
    void (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        await fetch("/api/partner-offers", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
          body: JSON.stringify({ id: offer.id }),
        });
      } catch {
        /* the click still worked for the owner - tracking is best-effort */
      }
    })();
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="mb-2">
        <h2 className="text-3xl font-bold font-playfair mb-2">{t("partner.title")}</h2>
        <p className="text-gray-500">{t("partner.intro")}</p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((n) => (
            <div key={n} className="h-48 animate-pulse rounded-2xl border border-gray-100 bg-white" />
          ))}
        </div>
      ) : offers.length === 0 ? (
        <div className="rounded-2xl border border-gray-100 bg-white p-10 text-center shadow-sm">
          <Briefcase size={28} className="mx-auto text-gray-300" />
          <p className="mt-3 font-bold text-gray-700">{t("partner.empty.title")}</p>
          <p className="mt-1 text-sm text-gray-500">{t("partner.empty.body")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {offers.map((offer) => (
            <div key={offer.id} className="flex flex-col rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
              {offer.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={offer.imageUrl} alt="" className="mb-4 h-32 w-full rounded-xl object-cover" />
              ) : (
                <div className="mb-4 flex h-32 w-full items-center justify-center rounded-xl bg-accent/5 text-accent-ink">
                  <Briefcase size={28} />
                </div>
              )}
              <div className="mb-2 flex items-center gap-2">
                {offer.category && (
                  <span className="rounded bg-accent/10 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-accent-ink">
                    {offer.category}
                  </span>
                )}
                {offer.priceLabel && <span className="text-xs font-semibold text-gray-500">{offer.priceLabel}</span>}
              </div>
              <h3 className="font-playfair text-lg font-bold">{offer.title}</h3>
              {offer.description && <p className="mt-1 flex-1 text-sm leading-relaxed text-gray-500">{offer.description}</p>}
              <button
                type="button"
                onClick={() => openOffer(offer)}
                className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-black px-4 py-2.5 text-sm font-bold text-white transition btn-hover"
              >
                {t("partner.learnMore")} <ExternalLink size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
