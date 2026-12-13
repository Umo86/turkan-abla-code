"use client";

import { formatMoney } from "@/lib/i18n/format";
import { useEffect, useMemo, useState } from "react";
import { Loader2, Search, ShoppingBag } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { customerMessages } from "@/lib/i18n/messages/customer";
import { formatDateTime } from "@/lib/i18n/format";

// The order-status labels are the customer namespace's - the same six stored
// values are shown to the customer in My Purchases, so there is one set of
// wording, not two.
const messages = mergeMessages(customerMessages, catalogueMessages);

/**
 * The owner's order desk. /api/orders already returned everything a shop
 * needs (lines with SKUs and unit prices, the trusted quote, payment status,
 * shipping address, gift recipient) plus - since the CRM/e-commerce upgrade -
 * the paying customer's name/email/phone resolved server-side; this view
 * finally renders it. Cancelling is confirmed and terminal: the server
 * releases reserved stock (unpaid) or restocks fulfilled lines (paid).
 */

type OrderLine = { productId: string; kind: string; name: string; sku: string; unitPriceMinor: number; quantity: number; totalMinor: number };
type OrderView = Record<string, unknown> & {
  id: string;
  lines: OrderLine[];
  quote: { currency?: string; subtotalMinor?: number; benefitMinor?: number; shippingMinor?: number; totalMinor?: number };
  paymentStatus: string;
  orderStatus: string;
  createdAt: number;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  fulfillment?: { method?: string; shippingAddress?: Record<string, string>; recipient?: { name?: string; email?: string; message?: string } };
};

// `id` is UI state (and, for three of them, the stored orderStatus value);
// `labelKey` is the dictionary entry. The three that name a real status reuse
// the customer namespace's order-status labels.
const STATUS_FILTERS = [
  { id: "all", labelKey: "orders.filter.all" },
  { id: "needs_action", labelKey: "orders.filter.needsAction" },
  { id: "shipped", labelKey: "orderStatus.shipped" },
  { id: "completed", labelKey: "orderStatus.completed" },
  { id: "cancelled", labelKey: "orderStatus.cancelled" },
] as const;

// The stored orderStatus values an owner may move an order to, in order.
const STATUS_OPTIONS = [
  { value: "processing", labelKey: "orderStatus.processing" },
  { value: "ready", labelKey: "orderStatus.ready" },
  { value: "shipped", labelKey: "orderStatus.shipped" },
  { value: "completed", labelKey: "orderStatus.completed" },
  { value: "cancelled", labelKey: "orders.cancelAction" },
] as const;

const PAYMENT_BADGE: Record<string, string> = {
  paid: "bg-green-100 text-green-700",
  pending: "bg-amber-100 text-amber-700",
  failed: "bg-red-100 text-red-700",
  expired: "bg-red-100 text-red-700",
  not_required: "bg-gray-100 text-gray-600",
};

/**
 * Stored paymentStatus value -> label key. The badge used to render the raw
 * enum with its underscore swapped for a space ("NOT REQUIRED"), which never
 * translated and read like a database column.
 */
const PAYMENT_STATUS_LABELS: Record<string, "paymentStatus.pending" | "paymentStatus.paid" | "paymentStatus.failed" | "paymentStatus.expired" | "paymentStatus.not_required"> = {
  pending: "paymentStatus.pending",
  paid: "paymentStatus.paid",
  failed: "paymentStatus.failed",
  expired: "paymentStatus.expired",
  not_required: "paymentStatus.not_required",
};

/** Stored fulfilment method -> label key. */
const FULFILMENT_LABELS: Record<string, "fulfilment.collection" | "fulfilment.shipping" | "fulfilment.digital"> = {
  collection: "fulfilment.collection",
  shipping: "fulfilment.shipping",
  digital: "fulfilment.digital",
};

export default function BusinessOrders() {
  const t = useT(messages);
  const { locale } = useLocale();
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<(typeof STATUS_FILTERS)[number]["id"]>("all");
  const [search, setSearch] = useState("");
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  const load = async () => {
    const token = await getSupabaseAccessToken();
    if (!token) return;
    const response = await fetch("/api/orders", { headers: { Authorization: `Bearer ${token}` } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setOrders(result.orders || []);
  };

  useEffect(() => {
    void load()
      .catch((caught) => setError(caught instanceof Error ? caught.message : t("orders.loadFailed")))
      .finally(() => setLoading(false));
  }, []);

  // Cancelling asks through the styled ConfirmDialog instead of
  // window.confirm(), which embedded webviews suppress (the select would
  // silently snap back with no explanation).
  const updateStatus = async (id: string, orderStatus: string) => {
    if (orderStatus === "cancelled") {
      setCancelOrderId(id);
      return;
    }
    await applyStatus(id, orderStatus);
  };

  const applyStatus = async (id: string, orderStatus: string) => {
    setError("");
    setNotice("");
    const token = await getSupabaseAccessToken();
    if (!token) return;
    const response = await fetch("/api/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
      body: JSON.stringify({ id, orderStatus }),
    });
    const result = await response.json();
    if (!response.ok) { setError(result.error || t("orders.updateFailed")); return; }
    if (result.note) setNotice(result.note);
    setOrders((current) => current.map((order) => (order.id === id ? { ...order, orderStatus } : order)));
  };

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (filter === "needs_action" && !["pending", "processing", "ready"].includes(order.orderStatus)) return false;
      if (filter === "shipped" && order.orderStatus !== "shipped") return false;
      if (filter === "completed" && order.orderStatus !== "completed") return false;
      if (filter === "cancelled" && order.orderStatus !== "cancelled") return false;
      if (!term) return true;
      const haystack = [order.customerName, order.customerEmail, order.id, ...(order.lines || []).map((line) => `${line.name} ${line.sku}`)].join(" ").toLowerCase();
      return haystack.includes(term);
    });
  }, [orders, filter, search]);

  // Locale-correct for the order's currency ("₺1.500,00", "£45.00"). The
  // second argument is kept so call sites read the same; it is the order.
  const money = (minor: number | undefined, order: OrderView) => formatMoney(Number(minor || 0), order.quote?.currency);
  const fulfilmentLabel = (method: string | undefined) => {
    const key = method ? FULFILMENT_LABELS[method] : undefined;
    return key ? t(key) : method || "—";
  };

  return (
    <section className="rounded-3xl bg-white p-6 shadow-sm md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-playfair text-2xl font-bold">{t("orders.title")}</h2>
          <p className="mt-1 text-sm text-gray-500">{t("orders.intro")}</p>
        </div>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("orders.searchPlaceholder")}
            className="rounded-xl border border-gray-200 py-2 pl-9 pr-3 text-sm focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {STATUS_FILTERS.map(({ id, labelKey }) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className={`inline-flex min-h-[44px] items-center rounded px-4 text-xs font-bold transition ${filter === id ? "bg-black text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mt-4 rounded-xl bg-green-50 p-3 text-sm text-green-700">{notice}</p>}

      {loading ? (
        <div className="mt-10 flex justify-center text-gray-500"><Loader2 size={24} className="animate-spin" /></div>
      ) : visible.length === 0 ? (
        <div className="mt-10 text-center text-gray-500">
          <ShoppingBag size={28} className="mx-auto mb-2" />
          <p>{t(orders.length === 0 ? "orders.empty" : "orders.emptyFiltered")}</p>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {visible.map((order) => {
            const address = order.fulfillment?.shippingAddress;
            const recipient = order.fulfillment?.recipient;
            const terminal = order.orderStatus === "cancelled";
            return (
              <article key={order.id} className="rounded-2xl border border-gray-100 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs uppercase tracking-wider text-gray-500">#{order.id.slice(0, 8)} · {formatDateTime(locale, new Date(order.createdAt))}</p>
                    <p className="mt-1 font-bold">{order.customerName || t("orders.customerFallback")}</p>
                    <p className="text-sm text-gray-500">
                      {[order.customerEmail, order.customerPhone].filter(Boolean).join(" · ") || t("orders.noContact")}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`rounded px-3 py-1 text-xs font-bold uppercase ${PAYMENT_BADGE[order.paymentStatus] || "bg-gray-100 text-gray-600"}`}>
                      {PAYMENT_STATUS_LABELS[order.paymentStatus] ? t(PAYMENT_STATUS_LABELS[order.paymentStatus]) : order.paymentStatus}
                    </span>
                    {terminal ? (
                      <span className="rounded bg-gray-800 px-3 py-1 text-xs font-bold uppercase text-white">{t("orderStatus.cancelled")}</span>
                    ) : (
                      <label className="text-sm font-semibold">
                        <select
                          aria-label={t("orders.statusAria", { id: order.id })}
                          value={order.orderStatus}
                          onChange={(event) => void updateStatus(order.id, event.target.value)}
                          className="rounded-lg border px-3 py-2"
                        >
                          {STATUS_OPTIONS.map(({ value, labelKey }) => (
                            <option key={value} value={value}>{t(labelKey)}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500">
                        <th className="pb-2 font-medium">{t("orders.col.item")}</th>
                        <th className="pb-2 font-medium">{t("orders.col.sku")}</th>
                        <th className="pb-2 font-medium text-right">{t("orders.col.unit")}</th>
                        <th className="pb-2 font-medium text-right">{t("orders.col.qty")}</th>
                        <th className="pb-2 font-medium text-right">{t("orders.col.total")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(order.lines || []).map((line, index) => (
                        <tr key={index} className="border-b border-gray-50">
                          <td className="py-2 font-medium">{line.name}</td>
                          <td className="py-2 font-mono text-xs text-gray-500">{line.sku || "—"}</td>
                          <td className="py-2 text-right">{money(line.unitPriceMinor, order)}</td>
                          <td className="py-2 text-right">{line.quantity}</td>
                          <td className="py-2 text-right font-semibold">{money(line.totalMinor, order)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
                  <div className="text-sm text-gray-500">
                    {/* No `capitalize` here: the label is now a translated
                        sentence-case phrase, and text-transform would title-case
                        it ("Collection Point", "İş Yerinden Teslim"). */}
                    <p className="font-semibold text-gray-700">{fulfilmentLabel(order.fulfillment?.method)}</p>
                    {address && (
                      <p>{[address.name, address.line1, address.line2, address.city, address.postcode, address.country].filter(Boolean).join(", ")}</p>
                    )}
                    {recipient?.email && (
                      <p>
                        {t("orders.giftFor", { name: recipient.name || t("orders.recipientFallback"), email: recipient.email })}
                        {recipient.message ? ` ${t("orders.giftMessage", { message: recipient.message })}` : ""}
                      </p>
                    )}
                  </div>
                  <div className="text-right text-sm">
                    <p className="text-gray-500">{t("orders.subtotal", { amount: money(order.quote?.subtotalMinor, order) })}</p>
                    {Number(order.quote?.benefitMinor || 0) > 0 && <p className="text-green-600">{t("orders.discount", { amount: money(order.quote?.benefitMinor, order) })}</p>}
                    {Number(order.quote?.shippingMinor || 0) > 0 && <p className="text-gray-500">{t("orders.shipping", { amount: money(order.quote?.shippingMinor, order) })}</p>}
                    <p className="mt-1 text-lg font-bold">{money(order.quote?.totalMinor, order)}</p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={cancelOrderId !== null}
        title={t("orders.cancel.title")}
        message={t("orders.cancel.message")}
        confirmLabel={t("orders.cancel.confirm")}
        cancelLabel={t("orders.cancel.keep")}
        busy={cancelBusy}
        onConfirm={() => {
          if (!cancelOrderId) return;
          setCancelBusy(true);
          void applyStatus(cancelOrderId, "cancelled").finally(() => {
            setCancelBusy(false);
            setCancelOrderId(null);
          });
        }}
        onCancel={() => setCancelOrderId(null)}
      />
    </section>
  );
}
