"use client";

import { validStock, validPriceMinor } from "@/lib/shopValidation";
import { isBlankRequiredText } from "@/lib/businessFields";
import { formatMoney } from "@/lib/i18n/format";
import { useState } from "react";
import { AlertTriangle, Gift, Plus, X } from "lucide-react";
import { useBusinessContext, Product, GiftCard, giftCardFromApi } from "@/context/BusinessContext";
import { GIFT_CARD_MAX_MINOR, GIFT_CARD_MIN_MINOR, suspendNeedsConfirmation } from "@/lib/giftCards";
import { formatShortDate } from "@/lib/i18n/format";
import { useLocale } from "@/context/LocaleContext";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { uploadOfferImage } from "@/lib/offerImages";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";

const messages = mergeMessages(commonMessages, catalogueMessages);

/** Stored gift-card status -> label key. The value itself stays English. */
const GIFT_CARD_STATUS = [
  { value: "Active", labelKey: "giftCardStatus.active" },
  { value: "Paused", labelKey: "giftCardStatus.paused" },
  { value: "Cancelled", labelKey: "giftCardStatus.cancelled" },
] as const;

/**
 * The E-Commerce Store tab: product catalogue with real stock control
 * (SKU, units on hand, reserved units, low-stock warnings, sale pricing)
 * plus the gift-card ledger. Extracted from the inlined tab in
 * src/app/dashboard/page.tsx, which showed only name/price and silently
 * created every product with stock 0 and a sale flag that vanished on
 * reload (offer fields now persist in products.extra).
 *
 * Stock semantics: `quantity` is units on hand; `stockReserved` is held by
 * in-flight checkouts (server-managed, never editable here); available =
 * quantity - stockReserved. Gift cards have no stock (sold as codes).
 */

/** Ledger entry type (giftCardHistoryLines) -> label key. */
const GIFT_TX_KEYS: Record<string, "store.gift.tx.issued" | "store.gift.tx.redeemed" | "store.gift.tx.redeemedInPerson" | "store.gift.tx.refunded" | "store.gift.tx.adjusted" | "store.gift.tx.suspended" | "store.gift.tx.reactivated"> = {
  issued: "store.gift.tx.issued",
  redeemed: "store.gift.tx.redeemed",
  redeemed_in_person: "store.gift.tx.redeemedInPerson",
  refunded: "store.gift.tx.refunded",
  admin_adjustment: "store.gift.tx.adjusted",
  suspended: "store.gift.tx.suspended",
  reactivated: "store.gift.tx.reactivated",
};

type EditableProduct = Product & { originalStock?: number; fulfillmentModes?: string[] };

const LOW_STOCK_THRESHOLD = 3;

export default function StoreManager() {
  const {
    products, setProducts,
    giftCards, setGiftCards,
    clients,
    currency,
    currencySymbol,
  } = useBusinessContext();
  const { user } = useSupabaseUser();
  const t = useT(messages);
  const { locale } = useLocale();

  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<EditableProduct | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [productError, setProductError] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  // These used to be native alert() calls: suppressed outright in some in-app
  // browsers, and English browser chrome over a Turkish page. Inline instead,
  // the pattern StaffManager and ClientsManager use.
  const [giftCardError, setGiftCardError] = useState("");
  const [storeError, setStoreError] = useState("");

  const [isGiftCardModalOpen, setIsGiftCardModalOpen] = useState(false);
  const [newGiftCardVal, setNewGiftCardVal] = useState({ initialValue: "", assignedToClientId: "" });
  const [giftCardHistoryCode, setGiftCardHistoryCode] = useState<GiftCard | null>(null);
  const [issuingGiftCard, setIssuingGiftCard] = useState(false);
  const [issuedGiftCard, setIssuedGiftCard] = useState<{ code: string; emailedTo: string } | null>(null);
  const [giftCardNotice, setGiftCardNotice] = useState("");
  // Suspending a card (L8): was "Delete", which only ever suspended it.
  const [suspendTarget, setSuspendTarget] = useState<GiftCard | null>(null);
  const [suspendPaidConfirmed, setSuspendPaidConfirmed] = useState(false);
  const [suspendError, setSuspendError] = useState("");

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<{ id: string | number; type: "product"; name: string } | null>(null);

  const commerceRequest = async (path: string, method: string, body?: Record<string, unknown>) => {
    if (!user) throw new Error(t("error.signInAgain"));
    const token = await getSupabaseAccessToken();
    const response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("error.changeNotSaved"));
    return result;
  };

  const openNewProduct = () => {
    setProductError("");
    setEditingProduct({ id: "", name: "", description: "", sku: "", quantity: 0, price: 0, isOnOffer: false, offerPrice: 0, image: "", active: true });
    setIsProductModalOpen(true);
  };

  const openEditProduct = (product: Product) => {
    setProductError("");
    setEditingProduct({ ...product, originalStock: Number(product.quantity ?? 0) });
    setIsProductModalOpen(true);
  };

  /** Maps the modal draft to the API body; the response is what goes back
   * into local state so server-side clamps show immediately. */
  const handleSaveProduct = async () => {
    if (!editingProduct || !user) return;
    const draft = editingProduct;
    if (isBlankRequiredText(draft.name, true)) { setProductError(t("store.error.name")); return; }
    if (!String(draft.sku || "").trim()) { setProductError(t("store.error.sku")); return; }
    if (!draft.isGiftCard && (draft.quantity === "" || !validStock(Number(draft.quantity), draft.stockReserved))) {
      setProductError(t("store.error.stock"));
      return;
    }
    const validAmount = (price: unknown) => validPriceMinor(Math.round(Number(price) * 100)) && Math.round(Number(price) * 100) / 100 === Number(price);
    if (!validAmount(draft.price)) { setProductError(t("store.error.price")); return; }
    if (draft.isOnOffer && !(validAmount(draft.offerPrice) && Number(draft.offerPrice) < Number(draft.price))) {
      setProductError(t("store.error.offerPrice"));
      return;
    }
    setSavingProduct(true);
    setProductError("");
    try {
      const body = {
        name: draft.name.trim(),
        description: draft.description || "",
        sku: String(draft.sku).trim(),
        kind: draft.isGiftCard ? "gift_card" : "physical",
        priceMinor: Math.round(Number(draft.price) * 100),
        isOnOffer: draft.isOnOffer === true,
        offerPriceMinor: Math.round(Number(draft.offerPrice) * 100),
        currency,
        stock: Number(draft.quantity),
        expectedStock: draft.originalStock,
        images: draft.image ? [draft.image] : [],
        fulfillmentModes: draft.isGiftCard ? ["digital"] : ["collection", "shipping"],
        active: draft.active !== false,
      };
      const isExisting = products.some((p) => p.id === draft.id);
      const result = isExisting
        ? await commerceRequest("/api/products", "PATCH", { id: String(draft.id), ...body })
        : await commerceRequest("/api/products", "POST", body);
      const saved = result.product;
      const mapped: Product = {
        id: String(saved.id),
        name: String(saved.name || ""),
        description: String(saved.description || ""),
        sku: String(saved.sku || ""),
        quantity: Number(saved.stock || 0),
        stockReserved: Number(saved.stockReserved || 0),
        price: Number(saved.priceMinor || 0) / 100,
        isOnOffer: saved.isOnOffer === true,
        offerPrice: Number(saved.offerPriceMinor || 0) / 100 || Number(saved.priceMinor || 0) / 100,
        image: Array.isArray(saved.images) ? String(saved.images[0] || "") : "",
        isGiftCard: saved.kind === "gift_card",
        active: saved.active !== false,
      };
      setProducts(isExisting ? products.map((p) => (p.id === draft.id ? mapped : p)) : [...products, mapped]);
      setIsProductModalOpen(false);
    } catch (error) {
      setProductError(error instanceof Error ? error.message : t("store.error.saveFailed"));
    } finally {
      setSavingProduct(false);
    }
  };

  /** Pounds/euros typed in the dialog -> whole pence/cents, or null. */
  const giftValueMinor = (): number | null => {
    const val = Number(String(newGiftCardVal.initialValue).replace(",", "."));
    const minor = Math.round(val * 100);
    if (!Number.isFinite(val) || Math.abs(val * 100 - minor) > 1e-6 || minor < GIFT_CARD_MIN_MINOR || minor > GIFT_CARD_MAX_MINOR) return null;
    return minor;
  };

  /** Issues a REAL gift card (H1): a code the customer can use, emailed to the client when one is chosen. */
  const handleCreateGiftCard = async () => {
    if (!user) return;
    const amountMinor = giftValueMinor();
    if (amountMinor === null) {
      setGiftCardError(t("store.gift.limits", { min: formatMoney(GIFT_CARD_MIN_MINOR, currency), max: formatMoney(GIFT_CARD_MAX_MINOR, currency) }));
      return;
    }
    setGiftCardError("");
    setIssuingGiftCard(true);
    try {
      const result = await commerceRequest("/api/gift-cards", "POST", { amountMinor, clientId: newGiftCardVal.assignedToClientId || null });
      setGiftCards([giftCardFromApi(result.giftCard), ...giftCards]);
      setIssuedGiftCard({ code: String(result.code || ""), emailedTo: result.emailed ? String(result.giftCard?.recipientEmail || "") : "" });
      setNewGiftCardVal({ initialValue: "", assignedToClientId: "" });
    } catch (error) { setGiftCardError(error instanceof Error ? error.message : t("store.gift.createFailed")); }
    finally { setIssuingGiftCard(false); }
  };

  /** The old behaviour, kept as a clear second choice: a gift card PRODUCT customers can buy in the shop. */
  const handleSellGiftCardInShop = async () => {
    if (!user) return;
    const amountMinor = giftValueMinor();
    if (amountMinor === null) {
      setGiftCardError(t("store.gift.limits", { min: formatMoney(GIFT_CARD_MIN_MINOR, currency), max: formatMoney(GIFT_CARD_MAX_MINOR, currency) }));
      return;
    }
    const val = amountMinor / 100;
    setGiftCardError("");
    setIssuingGiftCard(true);
    try {
      const result = await commerceRequest("/api/products", "POST", { name: t("store.gift.productName", { amount: formatMoney(amountMinor, currency) }), description: t("store.gift.productDescription"), sku: `GIFT-${amountMinor}`, kind: "gift_card", priceMinor: amountMinor, currency, stock: 0, fulfillmentModes: ["digital"], active: true });
      setProducts([...products, { id: result.product.id, name: result.product.name, description: result.product.description, sku: result.product.sku, quantity: 0, price: val, isOnOffer: false, offerPrice: val, image: "", isGiftCard: true }]);
      setGiftCardNotice(t("store.gift.sellAdded"));
      setIsGiftCardModalOpen(false);
    } catch (error) { setGiftCardError(error instanceof Error ? error.message : t("store.gift.createFailed")); }
    finally { setIssuingGiftCard(false); }
  };

  const closeGiftCardModal = () => { setIsGiftCardModalOpen(false); setIssuedGiftCard(null); setGiftCardError(""); };

  /** PATCH a card's status; a paid card with money left needs the owner's confirmation (L8). */
  const setGiftCardStatus = async (gc: GiftCard, next: "active" | "suspended", confirmPaidBalance = false) => {
    const result = await commerceRequest("/api/gift-cards", "PATCH", { id: gc.id.toString(), status: next, ...(confirmPaidBalance ? { confirmPaidBalance: true } : {}) });
    setGiftCards(giftCards.map((g) => (g.id === gc.id ? { ...g, status: result.status === "active" ? "Active" : "Paused", rawStatus: result.status } : g)));
  };

  const openSuspend = (gc: GiftCard) => { setSuspendTarget(gc); setSuspendPaidConfirmed(false); setSuspendError(""); };

  const confirmSuspend = async () => {
    if (!suspendTarget) return;
    const paid = suspendNeedsConfirmation({ orderId: suspendTarget.paidOrderId ?? null, balanceMinor: Math.round(suspendTarget.balance * 100) });
    if (paid && !suspendPaidConfirmed) { setSuspendError(t("store.gift.suspendPaidWarning", { amount: formatMoney(Math.round(suspendTarget.balance * 100), suspendTarget.currency || currency) })); return; }
    try {
      await setGiftCardStatus(suspendTarget, "suspended", paid && suspendPaidConfirmed);
      setSuspendTarget(null);
    } catch (error) { setSuspendError(error instanceof Error ? error.message : t("store.error.saveFailed")); }
  };

  const confirmDelete = async () => {
    if (!itemToDelete) return;
    const idStr = itemToDelete.id.toString();
    if (itemToDelete.type === "product") {
      try {
        await commerceRequest(`/api/products?id=${encodeURIComponent(idStr)}`, "DELETE");
        setProducts(products.filter((p) => p.id !== itemToDelete.id));
      } catch (error) {
        setStoreError(error instanceof Error ? error.message : t("store.error.saveFailed"));
      }
    }
    setDeleteModalOpen(false);
    setItemToDelete(null);
  };

  const physicalProducts = products.filter((p) => !p.isGiftCard);

  const availableOf = (product: Product) =>
    Math.max(0, Math.floor(Number(product.quantity) || 0) - Math.max(0, Number(product.stockReserved) || 0));

  return (
    <div className="space-y-8 max-w-6xl">
      {storeError && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
          <span>{storeError}</span>
          <button type="button" onClick={() => setStoreError("")} aria-label={t("action.close")} className="-m-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-red-600 hover:text-red-800"><X size={16} /></button>
        </div>
      )}
      {/* Products with stock control */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h3 className="text-xl font-bold font-playfair">{t("store.products.title")}</h3>
            <p className="text-sm text-gray-500 mt-0.5">{t("store.products.intro")}</p>
          </div>
          <button onClick={openNewProduct} className="min-h-[44px] bg-rose text-white px-4 py-2 rounded-xl flex items-center gap-2 text-sm font-semibold transition btn-hover">
            <Plus size={16} /> {t("store.products.add")}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="table-stack w-full text-left">
            <thead>
              <tr className="text-gray-500 text-sm border-b border-gray-100">
                <th className="pb-3 font-medium">{t("store.col.product")}</th>
                <th className="pb-3 font-medium">{t("store.col.sku")}</th>
                <th className="pb-3 font-medium">{t("store.col.price")}</th>
                <th className="pb-3 font-medium">{t("store.col.inStock")}</th>
                <th className="pb-3 font-medium">{t("store.col.status")}</th>
                <th className="pb-3 font-medium">{t("store.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {physicalProducts.length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-gray-500 text-sm">{t("store.products.empty")}</td></tr>
              )}
              {physicalProducts.map((product) => {
                const available = availableOf(product);
                const reserved = Math.max(0, Number(product.stockReserved) || 0);
                return (
                  <tr key={product.id} className="border-b border-gray-50 hover:bg-gray-50 transition cursor-pointer" onClick={() => openEditProduct(product)}>
                    <td className="py-4">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                          {product.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={product.image} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-xs font-bold text-gray-300">IMG</div>
                          )}
                        </div>
                        <span className="font-medium">{product.name}</span>
                      </div>
                    </td>
                    <td data-label={t("store.col.sku")} className="py-4 font-mono text-xs text-gray-600">{product.sku || "—"}</td>
                    <td data-label={t("store.col.price")} className="py-4">
                      {product.isOnOffer ? (
                        <span>
                          <span className="text-gray-500 line-through mr-2">{formatMoney(Math.round(product.price * 100), currency)}</span>
                          <span className="font-bold text-red-600">{formatMoney(Math.round(product.offerPrice * 100), currency)}</span>
                        </span>
                      ) : (
                        <span>{formatMoney(Math.round(product.price * 100), currency)}</span>
                      )}
                    </td>
                    <td data-label={t("store.col.inStock")} className="py-4">
                      <span className={`font-bold ${available === 0 ? "text-red-600" : available <= LOW_STOCK_THRESHOLD ? "text-amber-600" : "text-gray-800"}`}>
                        {available}
                      </span>
                      {reserved > 0 && <span className="ml-1.5 text-xs text-gray-500">{t("store.reserved", { count: reserved })}</span>}
                      {available > 0 && available <= LOW_STOCK_THRESHOLD && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-xs font-bold uppercase text-amber-700"><AlertTriangle size={10} /> {t("store.low")}</span>
                      )}
                    </td>
                    <td data-label={t("store.col.status")} className="py-4">
                      {product.active === false ? (
                        <span className="bg-gray-100 text-gray-500 text-xs px-2 py-1 rounded font-bold">{t("store.status.hidden")}</span>
                      ) : available === 0 ? (
                        <span className="bg-red-100 text-red-700 text-xs px-2 py-1 rounded font-bold">{t("store.status.soldOut")}</span>
                      ) : product.isOnOffer ? (
                        <span className="bg-red-100 text-red-700 text-xs px-2 py-1 rounded font-bold">{t("store.status.sale")}</span>
                      ) : (
                        <span className="text-gray-500 text-sm">{t("store.status.live")}</span>
                      )}
                    </td>
                    <td className="py-4">
                      <button onClick={(e) => {
                        e.stopPropagation();
                        setItemToDelete({ id: product.id, type: "product", name: product.name });
                        setDeleteModalOpen(true);
                      }} type="button" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-3 text-red-500 hover:bg-red-50 hover:text-red-700 text-sm font-medium transition">{t("action.delete")}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Gift Card Ledger */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-xl font-bold font-playfair flex items-center gap-2"><Gift size={18} className="text-accent-ink" /> {t("store.gift.title")}</h3>
          <button onClick={() => { setGiftCardError(""); setIssuedGiftCard(null); setGiftCardNotice(""); setIsGiftCardModalOpen(true); }} className="min-h-[44px] bg-rose text-white px-4 py-2 rounded-xl flex items-center gap-2 text-sm font-semibold transition btn-hover">
            <Plus size={16} /> {t("store.gift.issue")}
          </button>
        </div>
        {giftCardNotice && <p role="status" className="mb-4 rounded-xl bg-green-50 px-4 py-3 text-sm font-semibold text-green-700">{giftCardNotice}</p>}
        <div className="overflow-x-auto">
          <table className="table-stack w-full text-left">
            <thead>
              <tr className="text-gray-500 text-sm border-b border-gray-100">
                <th className="pb-3 font-medium">{t("store.gift.col.code")}</th>
                <th className="pb-3 font-medium">{t("store.gift.col.value")}</th>
                <th className="pb-3 font-medium">{t("store.gift.col.balance")}</th>
                <th className="pb-3 font-medium">{t("store.gift.col.assignedTo")}</th>
                <th className="pb-3 font-medium">{t("store.col.status")}</th>
                <th className="pb-3 font-medium">{t("store.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {giftCards.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-gray-500">{t("store.gift.empty")}</td>
                </tr>
              )}
              {giftCards.map((gc) => {
                const client = clients.find((c) => c.id.toString() === gc.assignedToClientId);
                return (
                  <tr key={gc.id} className="border-b border-gray-50">
                    <td className="py-4 font-mono font-bold tracking-widest">{gc.code}</td>
                    <td data-label={t("store.gift.col.value")} className="py-4">{formatMoney(Math.round(gc.initialValue * 100), currency)}</td>
                    <td data-label={t("store.gift.col.balance")} className="py-4 font-bold text-accent-ink">{formatMoney(Math.round(gc.balance * 100), currency)}</td>
                    <td data-label={t("store.gift.col.assignedTo")} className="py-4">{client ? client.name : (gc.recipientName || gc.ownerEmail || <span className="text-gray-500 italic">{t("store.gift.unclaimed")}</span>)}</td>
                    <td data-label={t("store.col.status")} className="py-4">
                      <select
                        value={gc.status || "Active"}
                        onChange={(e) => {
                          const status = e.target.value as GiftCard["status"];
                          // Pausing goes through the same warning as Suspend (L8).
                          if (status !== "Active") { openSuspend(gc); return; }
                          if (user) void setGiftCardStatus(gc, "active").catch((error) => setStoreError(error instanceof Error ? error.message : t("store.error.saveFailed")));
                        }}
                        className={`min-h-[44px] text-sm px-2 py-1 rounded font-semibold ${gc.status === "Active" ? "bg-green-100 text-green-700" : gc.status === "Paused" ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-700"}`}
                      >
                        {GIFT_CARD_STATUS.map(({ value, labelKey }) => (
                          <option key={value} value={value}>{t(labelKey)}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-4 flex flex-wrap gap-2">
                      <button type="button" onClick={() => setGiftCardHistoryCode(gc)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-3 text-accent-ink hover:bg-gray-100 hover:text-black text-sm font-medium transition">{t("store.gift.history")}</button>
                      {gc.status === "Active" && (
                        <button type="button" onClick={() => openSuspend(gc)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-3 text-red-500 hover:bg-red-50 hover:text-red-700 text-sm font-medium transition">{t("store.gift.suspend")}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product Edit Modal */}
      {isProductModalOpen && editingProduct && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-lg">{t(editingProduct.id ? "store.product.edit" : "store.product.new")}</h3>
              <button type="button" onClick={() => setIsProductModalOpen(false)} aria-label={t("action.close")} className="inline-flex h-11 w-11 items-center justify-center rounded-full btn-hover"><X size={20} /></button>
            </div>
            <div className="space-y-4">
              {productError && (
                <div className="bg-red-50 text-red-600 p-3 rounded-xl text-xs font-semibold">{productError}</div>
              )}
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("store.product.name")}</label>
                <input type="text" placeholder={t("store.product.namePlaceholder")} value={editingProduct.name} onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })} className="w-full border border-gray-200 p-2.5 rounded-xl text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("store.product.description")}</label>
                <textarea rows={2} placeholder={t("store.product.descriptionPlaceholder")} value={editingProduct.description || ""} onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })} className="w-full border border-gray-200 p-2.5 rounded-xl text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("store.col.sku")}</label>
                  <input type="text" maxLength={80} placeholder={t("store.product.skuPlaceholder")} value={editingProduct.sku || ""} onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value.toUpperCase() })} className="w-full border border-gray-200 p-2.5 rounded-xl text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("store.product.units")}</label>
                  <input type="number" min={editingProduct.stockReserved ?? 0} max={1000000} step={1} value={editingProduct.quantity ?? 0} onChange={(e) => setEditingProduct({ ...editingProduct, quantity: e.target.value })} className="w-full border border-gray-200 p-2.5 rounded-xl text-sm" />
                </div>
              </div>
              {Number(editingProduct.stockReserved) > 0 && (
                <p className="text-xs text-amber-600 font-semibold">{t("store.product.reservedNote", { count: Number(editingProduct.stockReserved) })}</p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("store.product.price", { symbol: currencySymbol })}</label>
                  <input type="number" min={0} step={0.01} value={editingProduct.price} onChange={(e) => setEditingProduct({ ...editingProduct, price: Number(e.target.value) })} className="w-full border border-gray-200 p-2.5 rounded-xl text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("store.product.offerPrice", { symbol: currencySymbol })}</label>
                  <input type="number" min={0} step={0.01} disabled={!editingProduct.isOnOffer} value={editingProduct.offerPrice} onChange={(e) => setEditingProduct({ ...editingProduct, offerPrice: Number(e.target.value) })} className="w-full border border-gray-200 p-2.5 rounded-xl text-sm disabled:bg-gray-50 disabled:text-gray-400" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={editingProduct.isOnOffer} onChange={(e) => setEditingProduct({ ...editingProduct, isOnOffer: e.target.checked })} />
                {t("store.product.onSale")}
              </label>
              <div>
                {/* M6: photos are uploaded here (our storage), never linked from another site. */}
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1" htmlFor="product-photo">{t("store.product.photo")}</label>
                <div className="flex items-center gap-3">
                  {editingProduct.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={editingProduct.image} alt="" className="h-14 w-14 rounded-lg object-cover" />
                  )}
                  <input
                    id="product-photo"
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file || !user) return;
                      setUploadingPhoto(true);
                      setProductError("");
                      try {
                        const url = await uploadOfferImage(file, user.id);
                        setEditingProduct((current) => (current ? { ...current, image: url } : current));
                      } catch (error) {
                        setProductError(error instanceof Error ? error.message : t("store.product.photoFailed"));
                      } finally {
                        setUploadingPhoto(false);
                        e.target.value = "";
                      }
                    }}
                    className="text-sm"
                  />
                  {editingProduct.image && (
                    <button type="button" onClick={() => setEditingProduct({ ...editingProduct, image: "" })} className="min-h-[44px] text-sm font-semibold text-red-600">{t("store.product.photoRemove")}</button>
                  )}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={editingProduct.active !== false} onChange={(e) => setEditingProduct({ ...editingProduct, active: e.target.checked })} />
                {t("store.product.visible")}
              </label>
              <button onClick={() => void handleSaveProduct()} disabled={savingProduct || uploadingPhoto} className="w-full min-h-[44px] bg-rose text-white py-2.5 rounded-xl font-bold disabled:opacity-50 btn-hover">
                {t(savingProduct ? "action.saving" : "store.product.save")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gift Card Create Modal */}
      {isGiftCardModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="issue-gift-title" className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 id="issue-gift-title" className="font-bold text-lg">{t(issuedGiftCard ? "store.gift.issuedTitle" : "store.gift.issue")}</h3>
              <button type="button" onClick={closeGiftCardModal} aria-label={t("action.close")} className="inline-flex h-11 w-11 items-center justify-center"><X size={20} /></button>
            </div>
            {issuedGiftCard ? (
              <div className="space-y-4">
                <p className="text-sm text-gray-600">{t("store.gift.issuedCodeLabel")}</p>
                <code className="block rounded-xl bg-amber-50 p-4 text-center text-lg font-bold tracking-wider">{issuedGiftCard.code}</code>
                <p role="status" className="text-sm text-gray-700">{issuedGiftCard.emailedTo ? t("store.gift.issuedEmailed", { email: issuedGiftCard.emailedTo }) : t("store.gift.issuedHandOver")}</p>
                <button onClick={closeGiftCardModal} className="w-full min-h-[44px] bg-rose text-white py-2.5 rounded-xl font-bold btn-hover">{t("action.close")}</button>
              </div>
            ) : (
              <div className="space-y-4">
                <label htmlFor="issue-gift-value" className="block text-sm font-semibold text-gray-700 mb-1">{t("store.gift.valuePlaceholder", { symbol: currencySymbol })}</label>
                <input id="issue-gift-value" type="number" inputMode="decimal" min={GIFT_CARD_MIN_MINOR / 100} max={GIFT_CARD_MAX_MINOR / 100} step={0.01} placeholder={t("store.gift.valuePlaceholder", { symbol: currencySymbol })} value={newGiftCardVal.initialValue} onChange={(e) => setNewGiftCardVal({ ...newGiftCardVal, initialValue: e.target.value })} className="w-full border p-2 rounded" />
                <p className="text-xs text-gray-600">{t("store.gift.limits", { min: formatMoney(GIFT_CARD_MIN_MINOR, currency), max: formatMoney(GIFT_CARD_MAX_MINOR, currency) })}</p>
                <label htmlFor="issue-gift-client" className="block text-sm font-semibold text-gray-700 mb-1">{t("store.gift.assignLabel")}</label>
                <select
                  id="issue-gift-client"
                  value={newGiftCardVal.assignedToClientId}
                  onChange={(e) => setNewGiftCardVal({ ...newGiftCardVal, assignedToClientId: e.target.value })}
                  className="w-full border p-2 rounded"
                >
                  <option value="">{t("store.gift.noAccount")}</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id.toString()}>{c.name} ({c.email})</option>
                  ))}
                </select>
                <p role="note" className="text-xs text-gray-600">{t(newGiftCardVal.assignedToClientId ? "store.gift.willEmail" : "store.gift.notAssigned")}</p>
                {giftCardError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-600">{giftCardError}</p>}
                <button onClick={() => void handleCreateGiftCard()} disabled={issuingGiftCard} className="w-full min-h-[44px] bg-rose text-white py-2.5 rounded-xl font-bold disabled:opacity-50 btn-hover">{t(issuingGiftCard ? "action.saving" : "store.gift.generate")}</button>
                <button onClick={() => void handleSellGiftCardInShop()} disabled={issuingGiftCard} className="w-full min-h-[44px] text-sm font-semibold text-accent-ink underline disabled:opacity-50">{t("store.gift.sellInShop")}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Suspend a gift card (L8) */}
      {suspendTarget && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="suspend-gift-title" className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 id="suspend-gift-title" className="font-bold text-lg flex items-center gap-2"><AlertTriangle size={18} className="text-amber-600" /> {t("store.gift.suspendTitle")}</h3>
              <button type="button" onClick={() => setSuspendTarget(null)} aria-label={t("action.close")} className="inline-flex h-11 w-11 items-center justify-center rounded-full btn-hover"><X size={20} /></button>
            </div>
            <p className="text-sm text-gray-700">{t("store.gift.suspendBody")}</p>
            {suspendNeedsConfirmation({ orderId: suspendTarget.paidOrderId ?? null, balanceMinor: Math.round(suspendTarget.balance * 100) }) && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
                <p>{t("store.gift.suspendPaidWarning", { amount: formatMoney(Math.round(suspendTarget.balance * 100), suspendTarget.currency || currency) })}</p>
                <label className="flex items-start gap-2 font-semibold">
                  <input type="checkbox" className="mt-1" checked={suspendPaidConfirmed} onChange={(e) => setSuspendPaidConfirmed(e.target.checked)} />
                  {t("store.gift.suspendPaidConfirm")}
                </label>
              </div>
            )}
            {suspendError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-600">{suspendError}</p>}
            <div className="flex gap-3">
              <button onClick={() => setSuspendTarget(null)} className="flex-1 min-h-[44px] border border-gray-200 rounded-xl font-semibold">{t("action.cancel")}</button>
              <button onClick={() => void confirmSuspend()} className="flex-1 min-h-[44px] bg-red-600 text-white rounded-xl font-bold">{t("store.gift.suspendAction")}</button>
            </div>
          </div>
        </div>
      )}

      {/* Gift Card History Modal */}
      {giftCardHistoryCode && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl p-6">
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 className="font-bold text-xl font-playfair">{t("store.gift.historyTitle", { code: giftCardHistoryCode.code })}</h3>
                <p className="text-sm text-gray-500 mt-1">{t("store.gift.balanceLabel")} <span className="font-bold text-accent-ink">{formatMoney(Math.round(giftCardHistoryCode.balance * 100), currency)}</span></p>
              </div>
              <button type="button" onClick={() => setGiftCardHistoryCode(null)} aria-label={t("action.close")} className="inline-flex h-11 w-11 items-center justify-center rounded-full btn-hover text-gray-500"><X size={20} /></button>
            </div>
            {giftCardHistoryCode.history && giftCardHistoryCode.history.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b text-gray-500">
                      <th className="pb-2">{t("store.gift.col.date")}</th>
                      <th className="pb-2">{t("store.gift.col.description")}</th>
                      <th className="pb-2 text-right">{t("store.gift.col.amount")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {giftCardHistoryCode.history.map((tx) => (
                      <tr key={tx.id} className="border-b border-gray-50">
                        <td className="py-3">{tx.date ? formatShortDate(locale, new Date(tx.date)) : "—"}</td>
                        <td className="py-3">{t(GIFT_TX_KEYS[tx.description] ?? "store.gift.tx.other")}</td>
                        <td className={`py-3 text-right font-bold ${tx.amount > 0 ? "text-green-600" : "text-red-500"}`}>
                          {tx.amount > 0 ? "+" : ""}{formatMoney(Math.round(tx.amount * 100), giftCardHistoryCode.currency || currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-gray-500 text-center py-8">{t("store.gift.noHistory")}</p>
            )}
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={deleteModalOpen}
        itemName={itemToDelete?.name || ""}
        onConfirm={confirmDelete}
        onCancel={() => { setDeleteModalOpen(false); setItemToDelete(null); }}
      />
    </div>
  );
}
