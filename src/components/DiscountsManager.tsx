"use client";

import { formatMoney, formatShortDate } from "@/lib/i18n/format";
import { useState } from "react";
import { Plus, Tag, X } from "lucide-react";
import { useBusinessContext, DiscountCode } from "@/context/BusinessContext";
import DeleteConfirmationModal from "./DeleteConfirmationModal";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";

const messages = mergeMessages(commonMessages, catalogueMessages);

/** Stored status and type values -> label keys. The values stay English. */
const STATUS_OPTIONS = [
  { value: "Active", labelKey: "discountStatus.active" },
  { value: "Paused", labelKey: "discountStatus.paused" },
  { value: "Cancelled", labelKey: "discountStatus.cancelled" },
] as const;

const TYPE_OPTIONS = [
  { value: "percentage", labelKey: "discountType.percentage" },
  { value: "fixed", labelKey: "discountType.fixed" },
] as const;

const STATUS_LABELS: Record<string, "discountStatus.active" | "discountStatus.paused" | "discountStatus.cancelled"> = {
  Active: "discountStatus.active",
  Paused: "discountStatus.paused",
  Cancelled: "discountStatus.cancelled",
};

/**
 * Discount codes, in their own dashboard tab (they used to be a card buried in
 * the E-Commerce Store tab). Written for non-technical owners:
 *
 *   "Works on"                       - everything, or picked services/products
 *   "Staff who don't accept this"    - exclude list; everyone else accepts it
 *
 * Money rule: the API stores fixed amounts in MINOR units. This component
 * displays and edits POUNDS, converting exactly once in each direction -
 * the old double conversion rendered a £5 code as £500 and re-saving it
 * multiplied by 100 again.
 */

const emptyDraft = (): DiscountCode => ({
  id: "",
  code: "",
  type: "percentage",
  value: 0,
  status: "Active",
  minimumSpend: 0,
  expiresAt: null,
  maximumUses: null,
  perCustomerLimit: null,
  eligibleProductIds: [],
  eligibleServiceIds: [],
  excludedStaffIds: [],
});

/** DiscountCode (UI units) -> API payload (minor units). The ONE conversion. */
function toApiPayload(draft: DiscountCode) {
  return {
    code: draft.code,
    type: draft.type,
    value: draft.type === "fixed" ? Math.round(draft.value * 100) : draft.value,
    minimumSpendMinor: Math.round((draft.minimumSpend || 0) * 100),
    expiresAt: draft.expiresAt || null,
    maximumUses: draft.maximumUses || null,
    perCustomerLimit: draft.perCustomerLimit || null,
    eligibleProductIds: draft.eligibleProductIds || [],
    eligibleServiceIds: draft.eligibleServiceIds || [],
    excludedStaffIds: draft.excludedStaffIds || [],
    status: draft.status === "Paused" ? "paused" : draft.status === "Cancelled" ? "expired" : "active",
  };
}

function toggle(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

export default function DiscountsManager() {
  const { discountCodes, setDiscountCodes, services, products, staff, currencySymbol, currency } = useBusinessContext();
  const t = useT(messages);
  const { locale } = useLocale();
  const [draft, setDraft] = useState<DiscountCode | null>(null);
  // On-screen errors (native alerts are suppressed by in-app browsers).
  const [formError, setFormError] = useState("");
  const [listError, setListError] = useState("");
  const [nowMs] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [scopeMode, setScopeMode] = useState<"everything" | "selected">("everything");
  const [deleting, setDeleting] = useState<DiscountCode | null>(null);

  const request = async (path: string, method: string, body?: Record<string, unknown>) => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("error.signInAgain"));
    const response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("error.changeNotSaved"));
    return result;
  };

  const openEditor = (code: DiscountCode | null) => {
    const next = code ? { ...emptyDraft(), ...code } : emptyDraft();
    setDraft(next);
    setScopeMode((next.eligibleProductIds?.length || 0) + (next.eligibleServiceIds?.length || 0) > 0 ? "selected" : "everything");
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.code.trim() || draft.value <= 0 || (draft.type === "percentage" && draft.value > 100)) {
      setFormError(t("discount.error.invalid"));
      return;
    }
    // An expiry in the past would create a code that can never be used (QA M6).
    const original = discountCodes.find((code) => code.id === draft.id);
    if (draft.expiresAt && draft.expiresAt <= Date.now() && draft.expiresAt !== original?.expiresAt) {
      setFormError(t("discount.error.pastExpiry"));
      return;
    }
    setFormError("");
    setSaving(true);
    try {
      const payload = toApiPayload({
        ...draft,
        // "Works on everything" clears any selections left over in the form.
        eligibleProductIds: scopeMode === "selected" ? draft.eligibleProductIds || [] : [],
        eligibleServiceIds: scopeMode === "selected" ? draft.eligibleServiceIds || [] : [],
      });
      const isExisting = discountCodes.some((code) => code.id === draft.id);
      const result = isExisting
        ? await request("/api/promotions", "PATCH", { id: String(draft.id), ...payload })
        : await request("/api/promotions", "POST", payload);
      const saved: DiscountCode = {
        ...draft,
        id: String(result.promotion.id),
        eligibleProductIds: payload.eligibleProductIds,
        eligibleServiceIds: payload.eligibleServiceIds,
      };
      setDiscountCodes(isExisting
        ? discountCodes.map((code) => (code.id === draft.id ? saved : code))
        : [saved, ...discountCodes]);
      setDraft(null);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : t("discount.error.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await request(`/api/promotions?id=${encodeURIComponent(String(deleting.id))}`, "DELETE");
      setDiscountCodes(discountCodes.map((code) => (code.id === deleting.id ? { ...code, status: "Cancelled" } : code)));
    } catch (error) {
      setListError(error instanceof Error ? error.message : t("discount.error.deactivateFailed"));
    }
    setDeleting(null);
  };

  const scopeSummary = (code: DiscountCode) => {
    const parts: string[] = [];
    const serviceCount = code.eligibleServiceIds?.length || 0;
    const productCount = code.eligibleProductIds?.length || 0;
    if (serviceCount || productCount) {
      if (serviceCount) parts.push(t("discount.scope.services", { count: serviceCount }));
      if (productCount) parts.push(t("discount.scope.products", { count: productCount }));
    } else {
      parts.push(t("discount.scope.everything"));
    }
    const excluded = code.excludedStaffIds?.length || 0;
    if (excluded) parts.push(t("discount.scope.optedOut", { count: excluded }));
    return parts.join(" · ");
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold font-playfair mb-2">{t("discount.title")}</h2>
          <p className="text-gray-500">{t("discount.intro")}</p>
        </div>
        <button
          onClick={() => openEditor(null)}
          className="min-h-[44px] bg-rose text-white px-4 py-2.5 rounded-xl flex items-center gap-2 text-sm font-semibold transition btn-hover"
        >
          <Plus size={16} /> {t("discount.create")}
        </button>
      </div>

      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
        {listError && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{listError}</p>}
        {discountCodes.length === 0 ? (
          <div className="py-10 text-center">
            <Tag size={26} className="mx-auto text-gray-300" />
            <p className="mt-3 font-bold text-gray-700">{t("discount.empty.title")}</p>
            <p className="mt-1 text-sm text-gray-500">{t("discount.empty.body")}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-stack w-full text-left">
              <thead>
                <tr className="text-gray-500 text-sm border-b border-gray-100">
                  <th className="pb-3 font-medium">{t("discount.col.code")}</th>
                  <th className="pb-3 font-medium">{t("discount.col.discount")}</th>
                  <th className="pb-3 font-medium">{t("discount.col.worksOn")}</th>
                  <th className="pb-3 font-medium">{t("discount.col.used")}</th>
                  <th className="pb-3 font-medium">{t("discount.col.status")}</th>
                  <th className="pb-3 font-medium">{t("discount.col.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {discountCodes.map((code) => (
                  <tr
                    key={code.id}
                    className="border-b border-gray-50 hover:bg-gray-50 transition cursor-pointer"
                    onClick={() => openEditor(code)}
                  >
                    <td className="py-4 font-mono font-bold text-accent-ink">{code.code}</td>
                    <td data-label={t("discount.col.discount")} className="py-4">{code.type === "percentage" ? t("discount.percentOff", { value: code.value }) : t("discount.amountOff", { amount: formatMoney(Math.round(code.value * 100), currency) })}</td>
                    <td data-label={t("discount.col.worksOn")} className="py-4 text-sm text-gray-600">{scopeSummary(code)}</td>
                    <td data-label={t("discount.col.used")} className="py-4 text-sm text-gray-600">
                      {code.usedCount || 0}{code.maximumUses ? ` / ${code.maximumUses}` : ""}
                    </td>
                    <td data-label={t("discount.col.status")} className="py-4">
                      {/* An expired code says so, whatever its stored status (QA M6). */}
                      {code.expiresAt && code.expiresAt <= nowMs ? (
                        <span className="px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider bg-gray-100 text-gray-500">{t("discountStatus.expired")}</span>
                      ) : (
                      <span className={`px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider ${
                        code.status === "Active" ? "bg-green-50 text-green-700" : code.status === "Paused" ? "bg-amber-50 text-amber-700" : "bg-gray-100 text-gray-500"
                      }`}>
                        {t(STATUS_LABELS[code.status || "Active"] || "discountStatus.active")}
                      </span>
                      )}
                      {code.expiresAt ? <span className="mt-1 block text-xs text-gray-500">{t("discount.expiresOn", { date: formatShortDate(locale, new Date(code.expiresAt)) })}</span> : null}
                    </td>
                    <td className="py-4">
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          setDeleting(code);
                        }}
                        className="inline-flex min-h-11 items-center px-2 text-red-500 hover:text-red-700 text-sm font-medium transition"
                      >
                        {t("discount.deactivate")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Editor modal */}
      {draft && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-5">
              <h3 className="font-bold text-lg font-playfair">{t(discountCodes.some((code) => code.id === draft.id) ? "discount.modal.edit" : "discount.modal.new")}</h3>
              <button onClick={() => setDraft(null)} aria-label={t("action.close")} className="inline-flex min-h-11 min-w-11 items-center justify-center -m-2 text-gray-500 hover:text-gray-600"><X size={20} /></button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-sm font-semibold text-gray-700">
                  {t("discount.field.code")}
                  <input
                    value={draft.code}
                    onChange={(event) => setDraft({ ...draft, code: event.target.value.toUpperCase() })}
                    // Follows the page language, like the empty-state example above it.
                    placeholder={locale === "tr" ? "HOSGELDIN10" : "WELCOME10"}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 font-mono text-sm focus:outline-none focus:border-accent"
                  />
                </label>
                <label className="text-sm font-semibold text-gray-700">
                  {t("discount.field.status")}
                  <select
                    value={draft.status || "Active"}
                    onChange={(event) => setDraft({ ...draft, status: event.target.value as DiscountCode["status"] })}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm bg-white focus:outline-none focus:border-accent"
                  >
                    {STATUS_OPTIONS.map(({ value, labelKey }) => (
                      <option key={value} value={value}>{t(labelKey)}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-sm font-semibold text-gray-700">
                  {t("discount.field.type")}
                  <select
                    value={draft.type}
                    onChange={(event) => setDraft({ ...draft, type: event.target.value as DiscountCode["type"] })}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm bg-white focus:outline-none focus:border-accent"
                  >
                    {TYPE_OPTIONS.map(({ value, labelKey }) => (
                      <option key={value} value={value}>{t(labelKey)}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-semibold text-gray-700">
                  {draft.type === "percentage" ? t("discount.field.percentOff") : t("discount.field.amountOff", { symbol: currencySymbol })}
                  <input
                    type="number"
                    min="0"
                    step={draft.type === "percentage" ? "1" : "0.01"}
                    value={draft.value || ""}
                    onChange={(event) => setDraft({ ...draft, value: Number(event.target.value) || 0 })}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-accent"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-sm font-semibold text-gray-700">
                  {t("discount.field.minimumSpend", { symbol: currencySymbol })}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft.minimumSpend || ""}
                    onChange={(event) => setDraft({ ...draft, minimumSpend: Number(event.target.value) || 0 })}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-accent"
                  />
                </label>
                <label className="text-sm font-semibold text-gray-700">
                  {t("discount.field.expires")}
                  <input
                    type="date"
                    value={draft.expiresAt ? new Date(draft.expiresAt).toISOString().slice(0, 10) : ""}
                    onChange={(event) => setDraft({ ...draft, expiresAt: event.target.value ? new Date(`${event.target.value}T23:59:59`).getTime() : null })}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-accent"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-sm font-semibold text-gray-700">
                  {t("discount.field.totalUses")}
                  <input
                    type="number"
                    min="1"
                    value={draft.maximumUses || ""}
                    onChange={(event) => setDraft({ ...draft, maximumUses: Number(event.target.value) || null })}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-accent"
                  />
                </label>
                <label className="text-sm font-semibold text-gray-700">
                  {t("discount.field.perCustomer")}
                  <input
                    type="number"
                    min="1"
                    value={draft.perCustomerLimit || ""}
                    onChange={(event) => setDraft({ ...draft, perCustomerLimit: Number(event.target.value) || null })}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-accent"
                  />
                </label>
              </div>

              {/* Scoping */}
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                <p className="text-sm font-bold text-gray-800">{t("discount.worksOn")}</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setScopeMode("everything")}
                    className={`min-h-11 rounded px-3.5 py-1.5 text-xs font-bold transition ${scopeMode === "everything" ? "bg-black text-white" : "bg-white text-gray-600 border border-gray-200"}`}
                  >
                    {t("discount.scope.everything")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeMode("selected")}
                    className={`min-h-11 rounded px-3.5 py-1.5 text-xs font-bold transition ${scopeMode === "selected" ? "bg-black text-white" : "bg-white text-gray-600 border border-gray-200"}`}
                  >
                    {t("discount.scope.onlyPicked")}
                  </button>
                </div>

                {scopeMode === "selected" && (
                  <div className="mt-3 space-y-3">
                    {services.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">{t("discount.services")}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {services.map((service) => (
                            <button
                              key={service.id}
                              type="button"
                              onClick={() => setDraft({ ...draft, eligibleServiceIds: toggle(draft.eligibleServiceIds || [], service.id) })}
                              className={`min-h-11 rounded px-3 py-1 text-xs font-medium transition ${
                                draft.eligibleServiceIds?.includes(service.id) ? "bg-rose text-white" : "bg-white text-gray-600 border border-gray-200"
                              }`}
                            >
                              {service.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {products.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">{t("discount.products")}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {products.map((product) => (
                            <button
                              key={product.id}
                              type="button"
                              onClick={() => setDraft({ ...draft, eligibleProductIds: toggle(draft.eligibleProductIds || [], String(product.id)) })}
                              className={`min-h-11 rounded px-3 py-1 text-xs font-medium transition ${
                                draft.eligibleProductIds?.includes(String(product.id)) ? "bg-rose text-white" : "bg-white text-gray-600 border border-gray-200"
                              }`}
                            >
                              {product.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {services.length === 0 && products.length === 0 && (
                      <p className="text-xs text-gray-500">{t("discount.scope.addFirst")}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Staff exclude list */}
              {staff.length > 0 && (
                <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                  <p className="text-sm font-bold text-gray-800">{t("discount.staff.title")}</p>
                  <p className="mt-0.5 text-xs text-gray-500">{t("discount.staff.hint")}</p>
                  <div className="mt-2 space-y-1.5">
                    {staff.map((member) => (
                      <label key={member.id} className="flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="checkbox"
                          checked={draft.excludedStaffIds?.includes(String(member.id)) === true}
                          onChange={() => setDraft({ ...draft, excludedStaffIds: toggle(draft.excludedStaffIds || [], String(member.id)) })}
                          className="rounded border-gray-300"
                        />
                        {member.name}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {formError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{formError}</p>}
              <button
                onClick={() => void save()}
                disabled={saving}
                className="w-full rounded-xl bg-black px-4 py-3 text-sm font-bold text-white transition disabled:opacity-50 btn-hover"
              >
                {t(saving ? "action.saving" : "discount.save")}
              </button>
            </div>
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={!!deleting}
        itemName={deleting ? t("discount.itemName", { code: deleting.code }) : ""}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
