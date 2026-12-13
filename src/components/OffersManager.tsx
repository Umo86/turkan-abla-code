"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Trash2, Clock, X, Gift, Sparkles, Zap, Repeat, Check, ImagePlus, TrendingUp } from "lucide-react";
import { useBusinessContext, SpecialOffer, OfferLineItem } from "@/context/BusinessContext";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import DeleteConfirmationModal from "./DeleteConfirmationModal";
import { uploadOfferImage } from "@/lib/offerImages";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { formatMoney, formatMoneyGbp, formatShortDate } from "@/lib/i18n/format";
import { canCreateOffers, firstPlanWithOffers, planName } from "@/lib/plans";

const messages = mergeMessages(commonMessages, catalogueMessages);

/**
 * Authenticated JSON call to /api/business/offers. The two fallback messages
 * are passed in because this lives outside the component, where no hook can
 * reach the dictionary; the server's own errors are already localised.
 */
async function offersApi(
  method: "POST" | "PUT" | "DELETE",
  body: Record<string, unknown>,
  fallbacks: { signIn: string; failed: string }
) {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error(fallbacks.signIn);
  const response = await fetch("/api/business/offers", {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(await getAppCheckHeader().catch(() => ({}))),
    },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || fallbacks.failed);
  return result;
}

type OfferType = "services" | "giftcard" | "package";

const emptyLineItem: OfferLineItem = { name: "", price: 0 };
// Step order is fixed; only the caption is translated.
const STEP_KEYS = ["offers.step.type", "offers.step.details", "offers.step.pricing", "offers.step.review"] as const;

// Featuring an offer is the one thing here that is still bought, and platform
// pricing is always GBP - it is our revenue, not a payout - so it uses
// formatMoneyGbp rather than the business's own currency. Publishing an offer
// costs nothing: it comes with the plan.
const FALLBACK_BOOST_MINOR = 500;

export default function OffersManager() {
  const { specialOffers, setSpecialOffers, services, currency, currencySymbol } = useBusinessContext();
  // Offer and service prices are kept in major units (22.5); show them as
  // real money ("£22.50", "₺1.250") - never the raw number (r54 E18).
  const money = (major: unknown) => formatMoney(Math.round((Number(major) || 0) * 100), currency);
  const { user } = useSupabaseUser();
  const t = useT(messages);
  const { locale } = useLocale();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const activeOffersCount = specialOffers.filter((offer) => offer.status === "active" && new Date(offer.expiresAt).getTime() > Date.now()).length;
  const [editingOffer, setEditingOffer] = useState<SpecialOffer | null>(null);
  const [step, setStep] = useState(0);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [offerToDelete, setOfferToDelete] = useState<SpecialOffer | null>(null);
  const [saving, setSaving] = useState(false);

  const [offerType, setOfferType] = useState<OfferType>("services");
  const [serviceItems, setServiceItems] = useState<OfferLineItem[]>([{ ...emptyLineItem }]);
  const [giftCardValue, setGiftCardValue] = useState(0);
  const [isFlashSale, setIsFlashSale] = useState(false);
  const [packageService, setPackageService] = useState<OfferLineItem>({ ...emptyLineItem });
  const [sessionCount, setSessionCount] = useState(5);
  const [imageUrl, setImageUrl] = useState("");
  const [imageUploading, setImageUploading] = useState(false);
  const [imageError, setImageError] = useState("");
  const [boostPriceMinor, setBoostPriceMinor] = useState<number | null>(null);
  // How many days one offer runs for on this plan (7 on Small, 30 on Big).
  // null until the plan is known, in which case the copy leaves it out rather
  // than guessing at a number the server would not honour.
  const [offerDays, setOfferDays] = useState<number | null>(null);
  // What the plan allows, read from /api/account/plan with the same rules the
  // server applies (QA H7: Bronze was told "included in your plan" and then
  // Publish failed with a hidden 403). null until known.
  const [offerAccess, setOfferAccess] = useState<
    | { allowed: true; quotaLeft: number | null }
    | { allowed: false; upgradeName: string | null }
    | null
  >(null);
  // Every error is shown on screen: native alerts are suppressed by in-app browsers.
  const [pageNotice, setPageNotice] = useState("");
  const [wizardError, setWizardError] = useState("");
  const [boostingId, setBoostingId] = useState("");
  const [publishingId, setPublishingId] = useState("");
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    discountedPrice: 0,
    quantity: "" as string | number,
  });

  const boostPriceLabel = formatMoneyGbp(boostPriceMinor ?? FALLBACK_BOOST_MINOR);
  const apiFallbacks = { signIn: t("error.signInAgain"), failed: t("offers.error.apiSaveFailed") };

  // Every active service in the real catalogue, so a business can quick-add a
  // real priced service into a bundle instead of retyping it - independent of
  // whether it's been assigned to a staff member yet.
  const knownServices = useMemo(
    () => services.filter((s) => s.active).map((s) => ({ name: s.name, price: s.priceMinor / 100 })),
    [services]
  );

  const originalPrice = offerType === "giftcard"
    ? giftCardValue
    : offerType === "package"
      ? (Number(packageService.price) || 0) * sessionCount
      : serviceItems.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
  const savings = originalPrice - (formData.discountedPrice || 0);
  const savingsPct = originalPrice > 0 ? Math.round((savings / originalPrice) * 100) : 0;

  const resetForm = () => {
    setFormData({ title: "", description: "", discountedPrice: 0, quantity: "" });
    setOfferType("services");
    setServiceItems([{ ...emptyLineItem }]);
    setGiftCardValue(0);
    setIsFlashSale(false);
    setPackageService({ ...emptyLineItem });
    setSessionCount(5);
    setImageUrl("");
    setImageError("");
    setStep(0);
    setWizardError("");
  };

  // The feature (boost) price is set by the platform admin, so read it rather
  // than hardcoding. There is no listing price to read any more.
  useEffect(() => {
    fetch("/api/pricing/boosts")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!payload?.pricing) return;
        setBoostPriceMinor(payload.pricing.offerBoost7dMinor);
      })
      .catch(() => { /* button falls back to generic copy */ });
  }, []);

  // How long this plan lets an offer run. Display only - offersServer clamps
  // the real value, so a tampered response cannot buy a longer window.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const response = await fetch("/api/account/plan", {
          headers: { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
        });
        if (!response.ok) return;
        const payload = await response.json();
        const days = Number(payload?.limits?.offerMaxDays);
        if (!cancelled && Number.isFinite(days) && days > 0) setOfferDays(days);
        if (!cancelled) {
          if (canCreateOffers(String(payload?.plan || "free"))) {
            const quota = payload?.limits?.offersPerMonth;
            const used = Number(payload?.usage?.offersThisMonth) || 0;
            setOfferAccess({ allowed: true, quotaLeft: typeof quota === "number" ? Math.max(0, quota - used) : null });
          } else {
            // The same plans everywhere: name the cheapest one with offers.
            const target = firstPlanWithOffers();
            // In the reader's language (Gümüş / Altın), not the English name.
            setOfferAccess({ allowed: false, upgradeName: target ? planName(target, locale) : null });
          }
        }
      } catch {
        // The run length is a caption; leaving it out is better than a guess.
      }
    })();
    return () => { cancelled = true; };
  }, [locale]);

  const handleImageChange = async (file: File | undefined) => {
    if (!file) return;
    // Supabase identity, not auth.currentUser - login is Supabase-only now.
    if (!user) return;
    setImageUploading(true);
    setImageError("");
    try {
      setImageUrl(await uploadOfferImage(file, user.id));
    } catch (error) {
      setImageError(error instanceof Error ? error.message : t("offers.photo.failed"));
    } finally {
      setImageUploading(false);
    }
  };

  /**
   * Publishes an offer that has ended (or was left unpublished by the old £7
   * fee), and extends one that is still running. No payment: the plan covers
   * it, so this returns the updated offer instead of a checkout URL.
   */
  const republish = async (offer: SpecialOffer) => {
    setPublishingId(offer.id);
    try {
      const result = await offersApi("POST", { renew: true, offerId: offer.id }, apiFallbacks);
      setSpecialOffers(specialOffers.map((o) => (o.id === offer.id ? { ...o, ...result.offer } : o)));
    } catch (error) {
      setPageNotice(error instanceof Error ? error.message : t("offers.error.saveFailed"));
    } finally {
      setPublishingId("");
    }
  };

  /** Sends the business to Stripe to pay for top placement on this offer. */
  const buyBoost = async (offer: SpecialOffer) => {
    setBoostingId(offer.id);
    try {
      // Supabase token: /api/boost/offer verifies one, so the Firebase ID token
      // was rejected and no offer boost could ever be bought.
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error(t("error.signInAgain"));
      const response = await fetch("/api/boost/offer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(await getAppCheckHeader().catch(() => ({}))),
        },
        body: JSON.stringify({ offerId: offer.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("offers.error.checkoutFailed"));
      window.location.href = result.url;
    } catch (error) {
      setPageNotice(error instanceof Error ? error.message : t("offers.error.checkoutFailed"));
      setBoostingId("");
    }
  };

  const addServiceRow = () => setServiceItems([...serviceItems, { ...emptyLineItem }]);
  const removeServiceRow = (index: number) => setServiceItems(serviceItems.filter((_, i) => i !== index));
  const updateServiceRow = (index: number, patch: Partial<OfferLineItem>) =>
    setServiceItems(serviceItems.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const quickAddService = (svc: OfferLineItem) => {
    if (serviceItems.some((s) => s.name === svc.name)) return;
    const items = serviceItems.filter((s) => s.name.trim());
    setServiceItems([...items, { ...svc }]);
  };

  // Returns the validation error (if any) for the fields that are actually
  // rendered on step `s`, so a step is only checked once the user has seen it.
  const stepFieldsError = (s: number): string => {
    if (s === 1) {
      if (!formData.title.trim()) return t("offers.error.title");
      if (!formData.description.trim()) return t("offers.error.description");
      if (offerType === "giftcard" && giftCardValue <= 0) return t("offers.error.giftValue");
      if (offerType === "package" && (!packageService.name.trim() || (Number(packageService.price) || 0) <= 0)) return t("offers.error.package");
      if (offerType === "services" && originalPrice <= 0) return t("offers.error.services");
    }
    if (s === 2) {
      if (formData.discountedPrice <= 0) return t("offers.error.discountedPrice");
    }
    return "";
  };

  const goToStep = (target: number) => {
    if (target > step) {
      for (let s = 0; s < target; s++) {
        const error = stepFieldsError(s);
        if (error) { setWizardError(error); return; }
      }
    }
    setWizardError("");
    setStep(target);
  };

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setWizardError(t("offers.error.signedOut"));
      return;
    }
    const error = stepFieldsError(0) || stepFieldsError(1) || stepFieldsError(2);
    if (error) { setWizardError(error); return; }
    setWizardError("");

    setSaving(true);
    try {
      const quantity = formData.quantity === "" ? null : Number(formData.quantity);
      const basePayload = {
        title: formData.title,
        description: formData.description,
        discountedPrice: formData.discountedPrice,
        quantity,
        offerType,
        services: offerType === "services" ? serviceItems.filter((s) => s.name.trim() && s.price > 0) : offerType === "package" ? [packageService] : [],
        giftCardValue: offerType === "giftcard" ? giftCardValue : null,
        sessionCount: offerType === "package" ? sessionCount : null,
        isFlashSale,
        imageUrl,
      };

      if (editingOffer) {
        const result = await offersApi("PUT", { ...basePayload, offerId: editingOffer.id }, apiFallbacks);
        setSpecialOffers(specialOffers.map(o => o.id === editingOffer.id ? { ...o, ...result.offer } : o));
        setIsModalOpen(false);
        setEditingOffer(null);
      } else {
        // The offer is live the moment the server accepts it - there is no
        // payment step, so nothing to redirect to.
        const result = await offersApi("POST", basePayload, apiFallbacks);
        setSpecialOffers([result.offer, ...specialOffers]);
        setIsModalOpen(false);
        setEditingOffer(null);
      }
    } catch (error) {
      console.error("Error saving offer:", error);
      // Shown inside the wizard, next to the Publish button (e.g. the plan's
      // 403 or the monthly limit) - it used to vanish into an alert.
      setWizardError(error instanceof Error ? error.message : t("offers.error.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOffer = async () => {
    if (!offerToDelete) return;
    try {
      await offersApi("DELETE", { offerId: offerToDelete.id }, apiFallbacks);
      setSpecialOffers(specialOffers.filter(o => o.id !== offerToDelete.id));
      setDeleteModalOpen(false);
      setOfferToDelete(null);
    } catch (error) {
      console.error("Error deleting offer:", error);
      setDeleteModalOpen(false);
      setPageNotice(t("offers.error.deleteFailed"));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-2xl font-bold font-playfair">{t("offers.title")}</h2>
          <p className="text-sm text-gray-500">{t("offers.intro")}</p>
        </div>
        {offerAccess?.allowed !== false && (
        <button
          onClick={() => {
            resetForm();
            setEditingOffer(null);
            setIsModalOpen(true);
          }}
          disabled={offerAccess?.allowed === true && offerAccess.quotaLeft === 0}
          className="min-h-11 bg-rose text-white px-4 py-2 rounded-xl flex items-center gap-2 text-sm font-medium transition shadow-sm disabled:opacity-50 btn-hover"
        >
          <Plus size={16} /> {t("offers.create")}
        </button>
        )}
      </div>

      {pageNotice && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          <span>{pageNotice}</span>
          <button type="button" onClick={() => setPageNotice("")} aria-label={t("action.close")} className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center"><X size={16} /></button>
        </div>
      )}

      {offerAccess?.allowed === false ? (
        // Locked up front, with the right next step for the market (QA H7).
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">{t("offers.locked.title")}</p>
          {offerAccess.upgradeName && (
            <p className="mt-1">{t("offers.locked.plans", { plan: offerAccess.upgradeName })}</p>
          )}
          {offerAccess.upgradeName && (
            <Link href="/dashboard?tab=settings" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-black px-4 text-sm font-bold text-white btn-hover">
              {t("offers.locked.cta", { plan: offerAccess.upgradeName })}
            </Link>
          )}
        </div>
      ) : offerAccess?.allowed === true && offerAccess.quotaLeft === 0 ? (
        <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{t("offers.quotaUsed")}</p>
      ) : (
        <p className="text-xs text-gray-500">
          {t("offers.summary", { count: activeOffersCount, boost: boostPriceLabel })}
        </p>
      )}

      {/* Locked with nothing to list: the empty table ("create an offer...")
          contradicted the lock, so it is hidden. Offers made before a
          downgrade are still listed. */}
      {!(offerAccess?.allowed === false && specialOffers.length === 0) && (
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <table className="table-stack w-full text-left border-collapse">
          <thead>
            <tr className="bg-gray-50 text-gray-500 text-sm border-b border-gray-100">
              <th className="p-4 font-medium">{t("offers.col.title")}</th>
              <th className="p-4 font-medium">{t("offers.col.discount")}</th>
              <th className="p-4 font-medium">{t("offers.col.expires")}</th>
              <th className="p-4 font-medium">{t("offers.col.sold")}</th>
              <th className="p-4 font-medium text-right">{t("offers.col.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {specialOffers.map(offer => (
              <tr key={offer.id} className="border-b border-gray-50 hover:bg-gray-50/50 transition">
                <td className="p-4">
                  <div className="flex items-center gap-2">
                    {offer.offerType === "giftcard" ? (
                      <Gift size={14} className="text-accent-ink shrink-0" />
                    ) : offer.offerType === "package" ? (
                      <Repeat size={14} className="text-accent-ink shrink-0" />
                    ) : (
                      <Sparkles size={14} className="text-accent-ink shrink-0" />
                    )}
                    <div className="font-bold text-gray-800">{offer.title}</div>
                    {offer.isFlashSale && (
                      <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-white bg-red-500 px-2 py-0.5 rounded shrink-0">
                        <Zap size={10} /> {t("offers.flashBadge")}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-500 truncate max-w-[220px] mt-0.5">
                    {offer.offerType === "giftcard"
                      ? t("offers.giftCardValue", { amount: money(offer.giftCardValue) })
                      : offer.offerType === "package"
                        ? t("offers.packageSummary", { count: offer.sessionCount || 0, service: offer.services?.[0]?.name || t("offers.sessionsFallback") })
                        : offer.services && offer.services.length > 0
                          ? t("offers.bundled", { count: offer.services.length })
                          : offer.description}
                  </div>
                </td>
                <td data-label={t("offers.col.discount")} className="p-4">
                  <div className="flex items-center gap-2">
                    <span className="line-through text-gray-500 text-xs">{money(offer.originalPrice)}</span>
                    <span className="font-bold text-accent-ink">{money(offer.discountedPrice)}</span>
                  </div>
                </td>
                <td data-label={t("offers.col.expires")} className="p-4 text-sm text-gray-600">
                  {offer.status === "pending_payment" ? (
                    <span className="rounded bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">{t("offers.notPublished")}</span>
                  ) : offer.status === "active" && new Date(offer.expiresAt).getTime() > Date.now() ? (
                    <div className="flex items-center gap-1">
                      <Clock size={14} className="text-gray-500" />
                      {t("offers.daysLeft", { count: Math.max(1, Math.ceil((new Date(offer.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000))) })}
                    </div>
                  ) : (
                    <span className="rounded bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-500">{t("offers.ended")}</span>
                  )}
                </td>
                <td data-label={t("offers.col.sold")} className="p-4 text-sm text-gray-600">
                  {offer.sold || 0}{offer.quantity != null ? ` / ${offer.quantity}` : ""}
                </td>
                <td className="p-4 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <button
                      onClick={() => {
                        setEditingOffer(offer);
                        setOfferType(offer.offerType || "services");
                        setServiceItems(offer.services && offer.services.length > 0 ? offer.services : [{ ...emptyLineItem }]);
                        setGiftCardValue(offer.giftCardValue || 0);
                        setIsFlashSale(offer.isFlashSale || false);
                        setImageUrl(offer.imageUrl || "");
                        setPackageService(offer.offerType === "package" && offer.services?.[0] ? offer.services[0] : { ...emptyLineItem });
                        setSessionCount(offer.sessionCount || 5);
                        setFormData({
                          title: offer.title,
                          description: offer.description,
                          discountedPrice: offer.discountedPrice,
                          quantity: offer.quantity == null ? "" : offer.quantity,
                        });
                        setStep(0);
                        setIsModalOpen(true);
                      }}
                      className="min-h-11 text-sm font-medium text-gray-600 transition px-3 py-1.5 bg-gray-50 rounded-lg btn-hover"
                    >
                      {t("action.edit")}
                    </button>
                    {offer.status === "pending_payment" || (offer.status !== "active" && offer.status) || (offer.status === "active" && new Date(offer.expiresAt).getTime() <= Date.now()) ? (
                      <button
                        onClick={() => republish(offer)}
                        disabled={publishingId === offer.id}
                        className="min-h-11 rounded-lg bg-rose px-3 py-1.5 text-sm font-semibold text-white transition disabled:opacity-50 btn-hover"
                      >
                        {publishingId === offer.id
                          ? t("offers.publishing")
                          : offer.status === "pending_payment"
                            ? t("offers.publishNow")
                            : t("offers.relist")}
                      </button>
                    ) : (offer.boostedUntil || 0) > Date.now() ? (
                      <span className="flex items-center gap-1.5 rounded-lg bg-accent/10 px-3 py-1.5 text-sm font-semibold text-accent-ink" title={t("offers.featuredUntil", { date: formatShortDate(locale, new Date(offer.boostedUntil!)) })}>
                        <TrendingUp size={14} /> {t("offers.featured")}
                      </span>
                    ) : (
                      <>
                        <button
                          onClick={() => buyBoost(offer)}
                          disabled={boostingId === offer.id}
                          className="flex min-h-11 items-center gap-1.5 rounded-lg bg-black px-3 py-1.5 text-sm font-semibold text-white transition disabled:opacity-50 btn-hover"
                        >
                          <TrendingUp size={14} />
                          {boostingId === offer.id
                            ? t("offers.opening")
                            : boostPriceMinor
                              ? t("offers.featurePriced", { price: formatMoneyGbp(boostPriceMinor) })
                              : t("offers.feature")}
                        </button>
                        <button
                          onClick={() => republish(offer)}
                          disabled={publishingId === offer.id}
                          className="min-h-11 rounded-lg bg-gray-100 px-3 py-1.5 text-sm font-semibold text-gray-700 transition disabled:opacity-50 btn-hover"
                          title={t("offers.renewHint")}
                        >
                          {publishingId === offer.id ? t("offers.publishing") : t("offers.renew")}
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => {
                        setOfferToDelete(offer);
                        setDeleteModalOpen(true);
                      }}
                      className="min-h-11 text-sm font-medium text-red-500 hover:text-red-600 transition px-3 py-1.5 bg-red-50 rounded-lg hover:bg-red-100"
                    >
                      {t("action.delete")}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {specialOffers.length === 0 && (
              <tr>
                <td colSpan={5} className="p-8 text-center text-gray-500">
                  {t("offers.empty")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-xl my-8">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-xl font-bold font-playfair">{t(editingOffer ? "offers.modal.edit" : "offers.modal.create")}</h3>
              <button onClick={() => setIsModalOpen(false)} aria-label={t("action.close")} className="inline-flex min-h-11 min-w-11 items-center justify-center -m-2 text-gray-500 hover:text-gray-600 transition"><X size={20} /></button>
            </div>

            {/* Step indicator */}
            <div className="flex items-center gap-2 mb-6">
              {STEP_KEYS.map((labelKey, i) => (
                <div key={labelKey} className="flex items-center gap-2 flex-1">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${i < step ? "bg-rose text-white" : i === step ? "bg-accent/15 text-accent-ink border-2 border-accent" : "bg-gray-100 text-gray-500"}`}>
                    {i < step ? <Check size={14} /> : i + 1}
                  </div>
                  {i < STEP_KEYS.length - 1 && <div className={`h-0.5 flex-1 ${i < step ? "bg-accent" : "bg-gray-100"}`} />}
                </div>
              ))}
            </div>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-5">{t(STEP_KEYS[step])}</p>

            <form onSubmit={handleSaveOffer} className="space-y-4">
              {/* Step 0: Offer type */}
              {step === 0 && (
                <div className="space-y-3">
                  <p className="text-sm text-gray-500">{t("offers.type.question")}</p>
                  <div className="grid gap-3">
                    {([
                      { id: "services" as const, icon: Sparkles, title: t("offers.type.services.title"), text: t("offers.type.services.text") },
                      { id: "package" as const, icon: Repeat, title: t("offers.type.package.title"), text: t("offers.type.package.text") },
                      { id: "giftcard" as const, icon: Gift, title: t("offers.type.giftcard.title"), text: t("offers.type.giftcard.text") },
                    ]).map(({ id, icon: Icon, title, text }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setOfferType(id)}
                        className={`flex items-start gap-3 p-4 rounded-xl border-2 text-left transition ${offerType === id ? "border-accent bg-accent/5" : "border-gray-100 hover:border-gray-200"}`}
                      >
                        <Icon size={20} className="text-accent-ink shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold text-sm">{title}</p>
                          <p className="text-xs text-gray-500 mt-0.5">{text}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 1: Details */}
              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("offers.field.title")}</label>
                    <input required type="text" value={formData.title} onChange={e => setFormData({...formData, title: e.target.value})} className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition" placeholder={offerType === "giftcard" ? t("offers.field.titlePlaceholderGift", { symbol: currencySymbol }) : t("offers.field.titlePlaceholder")} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("offers.field.description")}</label>
                    <textarea required value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition h-20 resize-none" placeholder={t("offers.field.descriptionPlaceholder")} />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("offers.photo.label")}</label>
                    <p className="mb-2 text-xs text-gray-500">{t("offers.photo.hint")}</p>
                    <div className="flex items-center gap-4">
                      {imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={imageUrl} alt={t("offers.photo.alt")} className="h-20 w-28 rounded-xl object-cover border border-gray-200" />
                      ) : (
                        <div className="flex h-20 w-28 items-center justify-center rounded-xl border border-dashed border-gray-300 bg-gray-50 text-gray-500"><ImagePlus size={22} /></div>
                      )}
                      <div className="flex flex-col gap-2">
                        <label className="cursor-pointer rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold hover:border-black">
                          {t(imageUploading ? "offers.photo.uploading" : imageUrl ? "offers.photo.replace" : "offers.photo.upload")}
                          <input type="file" accept="image/*" className="hidden" disabled={imageUploading} onChange={(e) => handleImageChange(e.target.files?.[0])} />
                        </label>
                        {imageUrl && <button type="button" onClick={() => setImageUrl("")} className="inline-flex min-h-11 items-center text-left text-xs font-semibold text-red-600">{t("offers.photo.remove")}</button>}
                      </div>
                    </div>
                    {imageError && <p className="mt-2 text-xs font-semibold text-red-600">{imageError}</p>}
                  </div>

                  {offerType === "services" ? (
                    <div className="space-y-3">
                      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider">{t("offers.bundle.label")}</label>

                      {knownServices.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {knownServices.map((svc) => (
                            <button
                              type="button"
                              key={svc.name}
                              onClick={() => quickAddService(svc)}
                              className="min-h-11 text-xs font-medium px-3 py-1.5 rounded bg-accent/10 text-accent-ink transition btn-hover"
                            >
                              + {svc.name} ({money(svc.price)})
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-gray-500">{t("offers.bundle.noServices")}</p>
                      )}

                      <div className="space-y-2">
                        {serviceItems.map((item, i) => (
                          <div key={i} className="flex gap-2 items-center">
                            <input
                              type="text"
                              value={item.name}
                              onChange={e => updateServiceRow(i, { name: e.target.value })}
                              placeholder={t("offers.serviceNamePlaceholder")}
                              className="flex-1 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
                            />
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.price || ""}
                              onChange={e => updateServiceRow(i, { price: parseFloat(e.target.value) || 0 })}
                              placeholder={currencySymbol}
                              className="w-24 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
                            />
                            <button type="button" onClick={() => removeServiceRow(i)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-gray-500 hover:text-red-500 transition p-1">
                              <Trash2 size={16} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button type="button" onClick={addServiceRow} className="flex min-h-11 items-center gap-1 text-sm font-semibold text-accent-ink hover:underline">
                        <Plus size={14} /> {t("offers.addAnother")}
                      </button>
                    </div>
                  ) : offerType === "package" ? (
                    <div className="space-y-3">
                      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider">{t("offers.package.label")}</label>
                      <p className="text-xs text-gray-500">{t("offers.package.hint")}</p>

                      {knownServices.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {knownServices.map((svc) => (
                            <button
                              type="button"
                              key={svc.name}
                              onClick={() => setPackageService({ ...svc })}
                              className="min-h-11 text-xs font-medium px-3 py-1.5 rounded bg-accent/10 text-accent-ink transition btn-hover"
                            >
                              {svc.name} ({money(svc.price)})
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-gray-500">{t("offers.package.noServices")}</p>
                      )}

                      <div className="flex gap-2 items-center">
                        <input
                          type="text"
                          value={packageService.name}
                          onChange={e => setPackageService({ ...packageService, name: e.target.value })}
                          placeholder={t("offers.serviceNamePlaceholder")}
                          className="flex-1 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={packageService.price || ""}
                          onChange={e => setPackageService({ ...packageService, price: parseFloat(e.target.value) || 0 })}
                          placeholder={t("offers.package.perSession", { symbol: currencySymbol })}
                          className="w-32 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("offers.package.sessions")}</label>
                        <input
                          type="number"
                          min="2"
                          step="1"
                          value={sessionCount}
                          onChange={e => setSessionCount(Math.max(2, parseInt(e.target.value) || 2))}
                          className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("offers.giftValue", { symbol: currencySymbol })}</label>
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        value={giftCardValue || ""}
                        onChange={e => setGiftCardValue(parseFloat(e.target.value) || 0)}
                        className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition"
                        placeholder={t("offers.giftValuePlaceholder")}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: Pricing & schedule */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("offers.originalPrice", { symbol: currencySymbol })}</label>
                      <div className="w-full bg-gray-100 border border-gray-100 rounded-xl px-4 py-3 text-gray-500 font-semibold">
                        {money(originalPrice)}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("offers.discountedPrice", { symbol: currencySymbol })}</label>
                      <input required type="number" min="0" step="0.01" value={formData.discountedPrice || ""} onChange={e => setFormData({...formData, discountedPrice: parseFloat(e.target.value) || 0})} className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition" />
                    </div>
                  </div>

                  {originalPrice > 0 && formData.discountedPrice > 0 && (
                    <p className={`text-sm font-semibold ${savings > 0 ? "text-green-600" : "text-red-500"}`}>
                      {savings > 0
                        ? t("offers.saves", { amount: money(savings), percent: savingsPct })
                        : t("offers.priceTooHigh")}
                    </p>
                  )}

                  <label className="flex items-center gap-3 p-3 bg-red-50 border border-red-100 rounded-xl cursor-pointer">
                    <input type="checkbox" checked={isFlashSale} onChange={e => setIsFlashSale(e.target.checked)} className="rounded border-gray-300" />
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-red-600"><Zap size={14} /> {t("offers.flashSale")}</span>
                    <span className="text-xs text-red-500/80">{t("offers.flashSaleHint")}</span>
                  </label>

                  {offerDays !== null && (
                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs text-gray-600">
                      <Clock size={13} className="mb-0.5 mr-1.5 inline text-gray-500" />
                      {t("offers.runsFor", { days: offerDays })}
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("offers.quantity")}</label>
                    <input type="number" min="1" step="1" value={formData.quantity} onChange={e => setFormData({...formData, quantity: e.target.value})} className="w-full bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition" placeholder={t("offers.quantityPlaceholder")} />
                  </div>
                </div>
              )}

              {/* Step 3: Review */}
              {step === 3 && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-gray-100 p-4 space-y-2 bg-gray-50">
                    <div className="flex items-center gap-2">
                      {offerType === "giftcard" ? <Gift size={16} className="text-accent-ink" /> : offerType === "package" ? <Repeat size={16} className="text-accent-ink" /> : <Sparkles size={16} className="text-accent-ink" />}
                      <p className="font-bold">{formData.title || t("offers.untitled")}</p>
                      {isFlashSale && <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-white bg-red-500 px-2 py-0.5 rounded"><Zap size={10} /> {t("offers.flashBadge")}</span>}
                    </div>
                    <p className="text-sm text-gray-600">{formData.description}</p>
                    <p className="text-sm text-gray-500">
                      {offerType === "giftcard"
                        ? t("offers.giftCardValue", { amount: `${currencySymbol}${giftCardValue}` })
                        : offerType === "package"
                          ? t("offers.packageSummary", { count: sessionCount, service: packageService.name || t("offers.sessionsFallback") })
                          : serviceItems.filter((s) => s.name.trim()).map((s) => s.name).join(", ") || t("offers.noServicesAdded")}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <span className="line-through text-gray-500 text-sm">{money(originalPrice)}</span>
                      <span className="font-bold text-accent-ink">{money(formData.discountedPrice)}</span>
                      {savings > 0 && <span className="text-xs text-green-600 font-semibold">{t("offers.savePercent", { percent: savingsPct })}</span>}
                    </div>
                    <p className="text-xs text-gray-500">
                      {t("offers.reviewMeta", { availability: formData.quantity === "" ? t("offers.unlimited") : t("offers.available", { count: formData.quantity }) })}
                    </p>
                  </div>
                  {/* "Included in your plan" only when the plan really includes it. */}
                  {offerAccess?.allowed === true && <p className="text-sm text-gray-500">{t("offers.reviewNote")}</p>}
                </div>
              )}

              {wizardError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{wizardError}</p>}
              <div className="flex gap-3 pt-4">
                {step > 0 && (
                  <button type="button" onClick={() => goToStep(step - 1)} className="flex-1 bg-gray-100 text-gray-700 py-3 rounded-xl font-bold transition btn-hover">
                    {t("action.back")}
                  </button>
                )}
                {step < STEP_KEYS.length - 1 ? (
                  <button type="button" onClick={() => goToStep(step + 1)} className="flex-1 bg-rose text-white py-3 rounded-xl font-bold transition btn-hover">
                    {t("action.continue")}
                  </button>
                ) : (
                  <button type="submit" disabled={saving} className="flex-1 bg-rose text-white py-3 rounded-xl font-bold transition disabled:opacity-60 btn-hover">
                    {saving ? t("action.saving") : editingOffer ? t("offers.saveChanges") : t("offers.publish")}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={deleteModalOpen}
        itemName={offerToDelete?.title || ""}
        onConfirm={handleDeleteOffer}
        onCancel={() => {
          setDeleteModalOpen(false);
          setOfferToDelete(null);
        }}
      />
    </div>
  );
}
