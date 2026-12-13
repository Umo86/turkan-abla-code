"use client";

import { useEffect, useState } from "react";
import { useConfirmEmailGate } from "@/components/verify/useConfirmEmailGate";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Clock, Tag, ArrowLeft, MapPin, Loader2, Gift, Sparkles, Zap, Repeat } from "lucide-react";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { businessPath } from "@/lib/businessPath";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { useT } from "@/context/LocaleContext";
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { commonMessages } from "@/lib/i18n/messages/common";
import { mergeMessages } from "@/lib/i18n/t";
import { formatMoney } from "@/lib/i18n/format";

const messages = mergeMessages(commonMessages, bookingMessages);

/** Offer prices are held in major units, in the offer's own currency (£, € or ₺). */
const moneyIn = (currency: string) => (amount: number) => formatMoney(Math.round(Number(amount) * 100), currency);

/** The public DTO /api/offers returns - richer than the dashboard shape. */
interface PublicOffer {
  id: string;
  businessId: string;
  businessSlug?: string;
  businessName: string;
  businessLocation: string;
  title: string;
  description: string;
  originalPrice: number;
  discountedPrice: number;
  currency: string;
  expiresAt: string;
  remaining: number | null;
  offerType: "services" | "giftcard" | "package";
  services: { name: string; duration: number; price: number }[];
  giftCardValue: number | null;
  isFlashSale: boolean;
  sessionCount: number | null;
  savingPercent: number;
  imageUrl: string;
  businessImage: string;
  isBoosted: boolean;
  venueOnly: boolean;
}

type CountdownT = (
  key: "offer.expired" | "offer.endsInDays" | "offer.endsInHours",
  vars?: Record<string, string | number>
) => string;

function timeRemaining(expiresAt: string, t: CountdownT) {
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return { text: t("offer.expired"), isExpired: true };
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(hours / 24);
  if (days > 0) return { text: t("offer.endsInDays", { days, hours: hours % 24 }), isExpired: false };
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return { text: t("offer.endsInHours", { hours, minutes }), isExpired: false };
}

export default function OfferDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;
  const t = useT(messages);
  const [offer, setOffer] = useState<PublicOffer | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // A failed request is not the same as a missing offer: the first is worth a
  // retry, the second is final.
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Supabase identity - login is Supabase-only on this branch, so the old
  // Firebase onAuthStateChanged always reported "signed out" and this page
  // bounced every real customer to the login screen.
  const { user, loading: authLoading } = useSupabaseUser();
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState("");

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setLoadError(false);
      setNotFound(false);
      try {
        // The public feed applies the published-business and active-listing
        // gates server-side; an offer missing from it is not purchasable.
        const response = await fetch("/api/offers");
        if (!response.ok) throw new Error(`offers feed ${response.status}`);
        const data = await response.json();
        const match = Array.isArray(data.offers) ? (data.offers as PublicOffer[]).find((item) => item.id === id) : null;
        if (match) setOffer(match);
        else setNotFound(true);
      } catch (err) {
        console.error("Error loading offer:", err);
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    };
    if (id) load();
  }, [id, reloadKey]);

  // Verify later: buying needs a confirmed email - asked for in place.
  const emailGate = useConfirmEmailGate();

  const handleBuy = async () => {
    if (!user) {
      router.push(`/customer?redirect=/offers/${id}`);
      return;
    }
    if (!(await emailGate.ensureVerified())) return;
    setBuyError("");
    setBuying(true);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error(t("offer.error.signInAgain"));

      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          offerId: id,
          customerName: String(user.user_metadata?.displayName || user.user_metadata?.display_name || ""),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("offer.error.checkoutFailed"));
      window.location.href = data.url;
    } catch (err: unknown) {
      setBuyError(err instanceof Error ? err.message : t("state.error"));
      setBuying(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-screen bg-white flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-accent" />
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center px-6 text-center">
        <Tag className="h-16 w-16 text-gray-300 mb-4" />
        <h1 className="text-2xl font-playfair font-bold text-gray-900 mb-2">{t("state.error")}</h1>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => setReloadKey((n) => n + 1)} className="btn-rose">
            {t("action.retry")}
          </button>
          <Link href="/offers" className="inline-flex min-h-[44px] items-center rounded border border-gray-300 px-6 font-semibold text-gray-700 btn-hover">
            {t("offer.browseAll")}
          </Link>
        </div>
      </main>
    );
  }

  if (notFound || !offer) {
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center px-6 text-center">
        <Tag className="h-16 w-16 text-gray-300 mb-4" />
        <h1 className="text-2xl font-playfair font-bold text-gray-900 mb-2">{t("offer.notFoundTitle")}</h1>
        <p className="text-gray-500 mb-6">{t("offer.notFoundBody")}</p>
        <Link href="/offers" className="px-6 py-3 bg-accent text-black rounded-xl font-bold transition btn-hover-gold">
          {t("offer.browseAll")}
        </Link>
      </main>
    );
  }

  const money = moneyIn(offer.currency);
  const time = timeRemaining(offer.expiresAt, t);
  const savings = offer.originalPrice - offer.discountedPrice;
  const pct = offer.originalPrice > 0 ? Math.round((savings / offer.originalPrice) * 100) : 0;
  // The public feed pre-computes remaining stock (null = unlimited) and drops
  // sold-out offers entirely, so this is just a same-session guard.
  const remaining = offer.remaining;
  const soldOut = remaining === 0;
  const unavailable = time.isExpired || soldOut;

  return (
    <main className="min-h-screen bg-gray-50">
      {emailGate.dialog}
      <div className="max-w-4xl mx-auto px-6 py-10">
        <Link href="/offers" className="inline-flex items-center gap-2 text-sm font-semibold text-gray-500 hover:text-black transition mb-6">
          <ArrowLeft size={16} /> {t("offer.backToAll")}
        </Link>

        <div className="bg-white rounded-3xl overflow-hidden shadow-sm border border-gray-100">
          <div className="bg-accent text-black p-8 md:p-12 relative">
            {pct > 0 && (
              <span className="absolute top-6 right-6 bg-black text-accent text-sm font-bold px-4 py-2 rounded shadow">
                {t("offer.savePercent", { percent: pct })}
              </span>
            )}
            <div className="flex items-center gap-3">
              <Link href={businessPath({ id: offer.businessId, slug: offer.businessSlug })} className="text-black/80 text-xs font-bold uppercase tracking-[0.2em] hover:underline">
                {offer.businessName}
              </Link>
              {offer.isFlashSale && (
                <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-widest text-white bg-red-500 px-2.5 py-1 rounded animate-pulse">
                  <Zap size={11} /> {t("offer.flashSale")}
                </span>
              )}
            </div>
            <h1 className="text-3xl md:text-5xl font-playfair font-bold mt-3">{offer.title}</h1>
            <div className={`inline-flex items-center gap-2 mt-6 text-sm font-bold px-4 py-2 rounded ${time.isExpired ? "bg-gray-700 text-gray-300" : "bg-white/10 text-white"}`}>
              <Clock size={14} /> {time.text}
            </div>
          </div>

          <div className="p-8 md:p-12 space-y-8">
            <div>
              <h2 className="text-lg font-bold text-gray-900 mb-2">{t("offer.aboutTitle")}</h2>
              <p className="text-gray-600 leading-relaxed">{offer.description}</p>
            </div>

            {offer.offerType === "giftcard" ? (
              <div className="bg-accent/5 border border-accent/20 rounded-2xl p-5 flex items-center gap-4">
                <div className="w-12 h-12 bg-accent/10 rounded-full flex items-center justify-center text-accent-ink shrink-0">
                  <Gift size={24} />
                </div>
                <p className="text-gray-700">
                  {t("offer.giftCardBody", {
                    value: money(Number(offer.giftCardValue || 0)),
                    business: offer.businessName,
                  })}
                </p>
              </div>
            ) : offer.offerType === "package" ? (
              <div className="bg-accent/5 border border-accent/20 rounded-2xl p-5 flex items-center gap-4">
                <div className="w-12 h-12 bg-accent/10 rounded-full flex items-center justify-center text-accent-ink shrink-0">
                  <Repeat size={24} />
                </div>
                <p className="text-gray-700">
                  {t("offer.packageBody", {
                    count: Number(offer.sessionCount || 0),
                    service: offer.services?.[0]?.name || t("offer.chosenService"),
                    business: offer.businessName,
                  })}
                </p>
              </div>
            ) : offer.services && offer.services.length > 0 ? (
              <div>
                <h2 className="text-lg font-bold text-gray-900 mb-3 flex items-center gap-2">
                  <Sparkles size={18} className="text-accent-ink" /> {t("offer.included")}
                </h2>
                <div className="bg-gray-50 rounded-2xl divide-y divide-gray-100">
                  {offer.services.map((svc, i) => (
                    <div key={i} className="flex items-center justify-between px-5 py-3 text-sm">
                      <span className="text-gray-700">{svc.name}</span>
                      <span className="text-gray-500">{money(svc.price)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex items-end gap-4">
              <div>
                <span className="text-sm text-gray-500 line-through block">{t("offer.usualPrice", { price: money(offer.originalPrice) })}</span>
                <span className="text-4xl font-bold text-gray-900">{money(offer.discountedPrice)}</span>
              </div>
              {savings > 0 && (
                <span className="text-green-600 font-semibold mb-1">{t("offer.youSave", { amount: money(savings) })}</span>
              )}
            </div>

            <div className="bg-gray-50 rounded-2xl p-5 text-sm text-gray-500 space-y-1">
              <p className="flex items-center gap-2"><MapPin size={14} className="text-accent-ink" /> {offer.businessLocation
                ? t("offer.redeemableAtIn", { business: offer.businessName, location: offer.businessLocation })
                : t("offer.redeemableAt", { business: offer.businessName })}</p>
              {offer.venueOnly ? (
                <p>{t("offer.venueOnly")}</p>
              ) : (
                <p>{t("offer.voucherTerms")}</p>
              )}
              <p>{t("offer.noFees")}</p>
              {remaining !== null && !soldOut && (
                <p className="text-accent-ink font-semibold">{t("offer.remaining", { count: remaining })}</p>
              )}
            </div>

            {buyError && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3">{buyError}</p>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              {offer.venueOnly ? (
                <Link href={businessPath({ id: offer.businessId, slug: offer.businessSlug })} className="flex-1 rounded-xl bg-accent py-4 text-center font-bold text-black transition btn-hover-gold">
                  {t("offer.bookAtVenue")}
                </Link>
              ) : (
                <button
                  onClick={handleBuy}
                  disabled={unavailable || buying || authLoading}
                  className="flex-1 py-4 bg-accent text-black rounded-xl font-bold transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 btn-hover-gold"
                >
                  {buying ? (
                    <><Loader2 size={18} className="animate-spin" /> {t("offer.redirecting")}</>
                  ) : time.isExpired ? (
                    t("offer.ended")
                  ) : soldOut ? (
                    t("offer.soldOut")
                  ) : (
                    t("offer.buy", { price: money(offer.discountedPrice) })
                  )}
                </button>
              )}
              <Link href={businessPath({ id: offer.businessId, slug: offer.businessSlug })} className="flex-1 rounded-xl border border-gray-200 bg-white py-4 text-center font-bold text-black transition btn-hover">
                {t("offer.viewSalon")}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
