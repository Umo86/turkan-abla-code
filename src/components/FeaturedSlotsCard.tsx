"use client";

import { useCategoryLabel } from "@/hooks/useCategoryLabel";
import { useCallback, useEffect, useState } from "react";
import { Sparkles, Check, Home, Tag } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useLocale, useT } from "@/context/LocaleContext";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { formatMoneyGbp, formatShortDate } from "@/lib/i18n/format";

type Placement = { until?: number; category?: string };
type Placements = { homepage?: Placement; category?: Placement };
type SlotCount = { cap: number; taken: number };
type PlacementDuration = "week" | "month";

/**
 * The featured-slots purchase card (growth tab): a fixed number of paid
 * homepage and top-of-category slots, sold as one-off 7- or 30-day runs.
 *
 * Prices come from the platform config so an admin can change them without a
 * deploy; the charge itself is always priced server-side, so a tampered
 * response here cannot change what Stripe bills. Likewise the "{taken} of
 * {cap}" scarcity counts are display only - the oversell-proof check lives in
 * the database, and a purchase that loses the race is refunded in full (the
 * amber notice below).
 */
export default function FeaturedSlotsCard() {
  const t = useT(catalogueMessages);
  const categoryLabel = useCategoryLabel();
  const { locale } = useLocale();
  const [prices, setPrices] = useState<Record<string, number | null>>({
    "homepage:week": null,
    "homepage:month": null,
    "category:week": null,
    "category:month": null,
  });
  const [placements, setPlacements] = useState<Placements>({});
  const [categories, setCategories] = useState<string[]>([]);
  const [chosenCategory, setChosenCategory] = useState("");
  const [homepageSlots, setHomepageSlots] = useState<SlotCount | null>(null);
  const [categorySlots, setCategorySlots] = useState<Record<string, SlotCount>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"green" | "amber">("green");

  // Supabase token: these routes verify a Supabase JWT, so the old
  // auth.currentUser.getIdToken() was rejected on every call.
  const authedHeaders = useCallback(async () => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("error.signInAgain"));
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(await getAppCheckHeader().catch(() => ({}))),
    };
  }, [t]);

  const loadState = useCallback(async () => {
    try {
      const response = await fetch("/api/boost/placement", { headers: await authedHeaders() });
      if (!response.ok) return;
      const payload = await response.json();
      setPlacements((payload.placements as Placements) ?? {});
      setCategories(Array.isArray(payload.categories) ? payload.categories : []);
      setChosenCategory((current) => current || (Array.isArray(payload.categories) ? payload.categories[0] ?? "" : ""));
      if (payload.homepageSlots && typeof payload.homepageSlots.cap === "number") {
        setHomepageSlots(payload.homepageSlots as SlotCount);
      }
      if (payload.categorySlots && typeof payload.categorySlots === "object") {
        setCategorySlots(payload.categorySlots as Record<string, SlotCount>);
      }
    } catch {
      /* the card simply shows nothing bought yet */
    }
  }, [authedHeaders]);

  useEffect(() => {
    fetch("/api/pricing/boosts")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!payload?.pricing) return;
        setPrices({
          "homepage:week": payload.pricing.homepagePlacementWeeklyMinor ?? null,
          "homepage:month": payload.pricing.homepagePlacementMonthlyMinor ?? null,
          "category:week": payload.pricing.categoryPlacementWeeklyMinor ?? null,
          "category:month": payload.pricing.categoryPlacementMonthlyMinor ?? null,
        });
      })
      .catch(() => { /* prices simply stay hidden */ });
    void loadState();
  }, [loadState]);

  // A slot bought in this session is granted by /api/boost/confirm rather than
  // waiting on the webhook, so the card reflects it straight away. BoostConfirmer
  // owns ?boost (offers) and ?placement (the search subscription); this owns
  // ?slot. A "sold_out" outcome means the hard check in the database lost the
  // slot to another business and the payment was refunded - amber, not red,
  // because nothing is broken and no money is lost.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("slot") !== "success") return;
    const sessionId = params.get("session_id");
    if (!sessionId) return;
    (async () => {
      try {
        const response = await fetch("/api/boost/confirm", {
          method: "POST",
          headers: await authedHeaders(),
          body: JSON.stringify({ sessionId }),
        });
        const result = await response.json().catch(() => ({}));
        if (response.ok) {
          if (result.outcome === "sold_out") {
            setNotice(t("placement.refunded"));
            setNoticeTone("amber");
          } else {
            setNotice(t("placement.slotLive"));
            setNoticeTone("green");
          }
        }
        await loadState();
      } catch {
        /* the webhook will still grant it */
      } finally {
        window.history.replaceState({}, "", window.location.pathname);
      }
    })();
  }, [authedHeaders, loadState, t]);

  const buy = async (kind: "homepage" | "category", duration: PlacementDuration) => {
    setBusy(`${kind}:${duration}`);
    setError("");
    try {
      const response = await fetch("/api/boost/placement", {
        method: "POST",
        headers: await authedHeaders(),
        body: JSON.stringify({ kind, duration, ...(kind === "category" ? { category: chosenCategory } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("placement.error.checkout"));
      window.location.href = result.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("placement.error.checkout"));
      setBusy("");
    }
  };

  // Platform pricing is always GBP - it is our revenue, not a payout.
  const price = (minor: number | null) => (minor === null ? "" : formatMoneyGbp(minor));
  const liveUntil = (slot: Placement | undefined) =>
    Number(slot?.until || 0) > Date.now() ? formatShortDate(locale, new Date(Number(slot?.until))) : "";
  const homepageUntil = liveUntil(placements.homepage);
  const categoryUntil = liveUntil(placements.category);

  // The scarcity line and the sold-out lock. A current holder can always
  // extend, so "full" only disables the buttons for businesses without a live
  // slot on that surface - the server enforces the same rule.
  const slotsLeft = (slots: SlotCount | null) => (slots ? Math.max(slots.cap - slots.taken, 0) : null);
  const scarcityLines = (slots: SlotCount | null, held: boolean) => {
    if (!slots) return null;
    const left = slotsLeft(slots);
    return (
      <div className="mt-2 text-sm">
        <p className="font-semibold text-gray-700">{t("placement.slotsLeft", { taken: Math.min(slots.taken, slots.cap), cap: slots.cap })}</p>
        {left !== null && left <= 0 && !held ? (
          <p className="mt-1 text-amber-700">{t("placement.slotsFull")}</p>
        ) : left !== null && left <= 2 ? (
          <p className="mt-1 text-amber-700">{t("placement.slotsFew", { left })}</p>
        ) : null}
      </div>
    );
  };

  const chosenCategorySlots = chosenCategory ? categorySlots[chosenCategory] ?? null : null;
  const homepageHeld = Boolean(homepageUntil);
  // Extending is only ever the SAME category; holding a different one does not
  // unlock a sold-out chosen category.
  const categoryHeld = Boolean(categoryUntil) && placements.category?.category === chosenCategory;
  const homepageSoldOut = homepageSlots !== null && (slotsLeft(homepageSlots) ?? 1) <= 0 && !homepageHeld;
  const categorySoldOut = chosenCategorySlots !== null && (slotsLeft(chosenCategorySlots) ?? 1) <= 0 && !categoryHeld;

  const buyButton = (
    kind: "homepage" | "category",
    duration: PlacementDuration,
    disabled: boolean,
  ) => {
    const key = `${kind}:${duration}`;
    const minor = prices[key];
    return (
      <button
        onClick={() => buy(kind, duration)}
        disabled={disabled || busy !== ""}
        className={`w-full rounded-xl px-5 py-3 text-sm font-bold disabled:opacity-50 ${
          // Never white text on gold: the gold button carries black text.
          duration === "week" ? "bg-black text-white btn-hover" : "bg-accent text-black btn-hover-gold"
        }`}
      >
        {busy === key
          ? t("placement.opening")
          : minor !== null
            ? t(duration === "week" ? "placement.weekPriced" : "placement.monthPriced", { price: price(minor) })
            : t(duration === "week" ? "placement.weekly" : "placement.monthly")}
      </button>
    );
  };

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/10 text-accent-ink"><Sparkles size={20} /></div>
        <div>
          <h3 className="text-lg font-bold">{t("placement.featured.title")}</h3>
          <p className="text-sm text-gray-500">{t("placement.featured.intro")}</p>
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {notice && (
        <div
          className={`mb-4 rounded-xl border p-3 text-sm ${
            noticeTone === "amber"
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : "border-green-100 bg-green-50 text-green-800"
          }`}
        >
          {notice}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-gray-100 p-4">
          <p className="flex items-center gap-2 font-semibold"><Home size={16} className="text-accent-ink" /> {t("placement.homepage.title")}</p>
          <p className="mt-1 text-sm text-gray-500">{t("placement.homepage.benefit")}</p>
          {scarcityLines(homepageSlots, homepageHeld)}
          {homepageUntil ? (
            <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-green-700"><Check size={16} /> {t("placement.liveUntil", { date: homepageUntil })}</p>
          ) : null}
          <div className="mt-4 flex flex-col gap-2">
            {buyButton("homepage", "week", homepageSoldOut)}
            {buyButton("homepage", "month", homepageSoldOut)}
          </div>
        </div>

        <div className="rounded-xl border border-gray-100 p-4">
          <p className="flex items-center gap-2 font-semibold"><Tag size={16} className="text-accent-ink" /> {t("placement.category.title")}</p>
          <p className="mt-1 text-sm text-gray-500">{t("placement.category.benefit")}</p>
          {categories.length > 0 ? (
            <select
              value={chosenCategory}
              onChange={(event) => setChosenCategory(event.target.value)}
              className="mt-3 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-accent"
            >
              {categories.map((entry) => <option key={entry} value={entry}>{categoryLabel(entry)}</option>)}
            </select>
          ) : (
            <p className="mt-3 text-sm text-gray-500">{t("placement.category.noCategories")}</p>
          )}
          {scarcityLines(chosenCategorySlots, categoryHeld)}
          {categoryUntil ? (
            <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-green-700">
              <Check size={16} /> {t("placement.category.liveUntil", { category: placements.category?.category ? categoryLabel(placements.category.category) : t("placement.category.fallback"), date: categoryUntil })}
            </p>
          ) : null}
          <div className="mt-4 flex flex-col gap-2">
            {buyButton("category", "week", categorySoldOut || !chosenCategory)}
            {buyButton("category", "month", categorySoldOut || !chosenCategory)}
          </div>
        </div>
      </div>
    </div>
  );
}
