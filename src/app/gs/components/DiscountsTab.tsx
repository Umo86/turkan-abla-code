"use client";

import { useCallback, useEffect, useState } from "react";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import AdminModal from "./AdminModal";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { adminHeaders, AdminPromotion } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

type LabelKey = keyof typeof adminMessages.en;

/** Stored enums - the value goes to the API, only the label is translated. */
const STATUSES: { value: string; labelKey: LabelKey }[] = [
  { value: "active", labelKey: "promotionStatus.active" },
  { value: "paused", labelKey: "promotionStatus.paused" },
  { value: "expired", labelKey: "promotionStatus.expired" },
];
const TYPE_LABELS: Record<string, LabelKey> = {
  percentage: "discountType.percentage",
  fixed: "discountType.fixed",
};

interface DiscountForm {
  businessId: string;
  code: string;
  type: "percentage" | "fixed";
  value: string;
  minimumSpend: string;
  expiresAt: string;
  maximumUses: string;
  perCustomerLimit: string;
}

const emptyForm: DiscountForm = { businessId: "", code: "", type: "percentage", value: "", minimumSpend: "", expiresAt: "", maximumUses: "", perCustomerLimit: "" };

export default function DiscountsTab({ idToken, scope = "" }: { idToken: string; scope?: string }) {
  const t = useT(messages);
  const [businessId, setBusinessId] = useState(scope);
  const [promotions, setPromotions] = useState<AdminPromotion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<AdminPromotion | null>(null);
  const [loadedAll, setLoadedAll] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminPromotion | null>(null);
  const [form, setForm] = useState<DiscountForm>(emptyForm);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const query = businessId.trim() ? `?businessId=${encodeURIComponent(businessId.trim())}` : "";
      const response = await fetch(`/api/admin/promotions${query}`, { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("discounts.loadFailed"));
      setPromotions(result.promotions || []);
      setLoadedAll(!businessId.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("discounts.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [idToken, businessId, t]);
  useEffect(() => { if (scope) void load(); }, [scope, load]);

  const updateStatus = async (promotion: AdminPromotion, status: string) => {
    setError("");
    try {
      const response = await fetch("/api/admin/promotions", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ businessId: promotion.businessId, id: promotion.id, updates: { status } }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("discounts.updateFailed"));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("discounts.updateFailed"));
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm, businessId: businessId.trim() });
    setFormError("");
    setModalOpen(true);
  };

  const openEdit = (promotion: AdminPromotion) => {
    setEditing(promotion);
    setForm({
      businessId: promotion.businessId,
      code: promotion.code,
      type: (promotion.type as "percentage" | "fixed") || "percentage",
      value: String(promotion.value ?? ""),
      minimumSpend: promotion.minimumSpendMinor ? String(promotion.minimumSpendMinor / 100) : "",
      expiresAt: promotion.expiresAt ? new Date(Number(promotion.expiresAt)).toISOString().slice(0, 10) : "",
      maximumUses: promotion.maximumUses ? String(promotion.maximumUses) : "",
      perCustomerLimit: promotion.perCustomerLimit ? String(promotion.perCustomerLimit) : "",
    });
    setFormError("");
    setModalOpen(true);
  };

  const submitForm = async () => {
    setFormError("");
    if (!form.businessId.trim() || !form.code.trim() || !form.value.trim()) {
      setFormError(t("discounts.required"));
      return;
    }
    const payload = {
      businessId: form.businessId.trim(),
      code: form.code.trim(),
      type: form.type,
      value: Number(form.value),
      minimumSpendMinor: form.minimumSpend ? Math.round(Number(form.minimumSpend) * 100) : undefined,
      expiresAt: form.expiresAt ? new Date(form.expiresAt).getTime() : undefined,
      maximumUses: form.maximumUses ? Number(form.maximumUses) : undefined,
      perCustomerLimit: form.perCustomerLimit ? Number(form.perCustomerLimit) : undefined,
    };
    try {
      const response = editing
        ? await fetch("/api/admin/promotions", {
            method: "PATCH",
            headers: await adminHeaders(idToken),
            body: JSON.stringify({ businessId: form.businessId.trim(), id: editing.id, updates: payload }),
          })
        : await fetch("/api/admin/promotions", {
            method: "POST",
            headers: await adminHeaders(idToken),
            body: JSON.stringify(payload),
          });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("discounts.saveFailed"));
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("discounts.saveFailed"));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setError("");
    try {
      const response = await fetch("/api/admin/promotions", {
        method: "DELETE",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ businessId: deleting.businessId, id: deleting.id, confirm: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("discounts.deleteFailed"));
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("discounts.deleteFailed"));
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("discounts.title")}</h1>
        <button onClick={openCreate} className="px-4 py-2 bg-accent text-black rounded-xl text-sm font-semibold btn-hover-gold">{t("discounts.new")}</button>
      </div>
      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}

      <div className="flex flex-wrap gap-3 mb-4">
        <input hidden={!!scope}
          value={businessId}
          onChange={(e) => setBusinessId(e.target.value)}
          placeholder={t("discounts.filterPlaceholder")}
          className="px-4 py-2 border border-gray-300 rounded-xl text-sm flex-1 min-w-[260px]"
        />
        <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">
          {businessId.trim() ? t("action.load") : t("discounts.loadAll")}
        </button>
      </div>

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("table.code")}</th>
              {loadedAll && <th className="p-4">{t("table.business")}</th>}
              <th className="p-4">{t("discounts.col.type")}</th>
              <th className="p-4">{t("discounts.col.value")}</th>
              <th className="p-4">{t("table.status")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={loadedAll ? 6 : 5}>{t("state.loading")}</td></tr>
            ) : promotions.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={loadedAll ? 6 : 5}>{t("discounts.empty")}</td></tr>
            ) : (
              promotions.map((promotion) => (
                <tr key={promotion.id} className="border-b border-gray-50">
                  <td className="p-4">{promotion.code}</td>
                  {loadedAll && <td className="p-4 text-xs text-gray-500">{promotion.businessId}</td>}
                  <td className="p-4">{TYPE_LABELS[promotion.type] ? t(TYPE_LABELS[promotion.type]) : promotion.type}</td>
                  <td className="p-4">{promotion.value}</td>
                  <td className="p-4">
                    <select value={promotion.status} onChange={(e) => updateStatus(promotion, e.target.value)} className="px-2 py-1 border border-gray-300 rounded-lg">
                      {STATUSES.map((s) => <option key={s.value} value={s.value}>{t(s.labelKey)}</option>)}
                    </select>
                  </td>
                  <td className="p-4 space-x-3">
                    <button onClick={() => openEdit(promotion)} className="text-gray-700 font-semibold">{t("action.edit")}</button>
                    <button onClick={() => setDeleting(promotion)} className="text-red-600 font-semibold">{t("action.delete")}</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <DeleteConfirmationModal
        isOpen={!!deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
        itemName={deleting?.code || t("discounts.fallbackName")}
      />

      <AdminModal isOpen={modalOpen} title={editing ? t("discounts.form.editTitle") : t("discounts.form.newTitle")} onClose={() => setModalOpen(false)}>
        {formError && <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{formError}</div>}
        <div className="space-y-3">
          <input hidden={!!scope} disabled={!!editing || !!scope} value={form.businessId} onChange={(e) => setForm({ ...form, businessId: e.target.value })} placeholder={t("field.businessId")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-gray-100" />
          <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder={t("discounts.form.code")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <div className="flex gap-3">
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as "percentage" | "fixed" })} className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm">
              <option value="percentage">{t("discountType.percentage")}</option>
              <option value="fixed">{t("discountType.fixed")}</option>
            </select>
            <input value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder={t("discounts.form.value")} type="number" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          </div>
          <input value={form.minimumSpend} onChange={(e) => setForm({ ...form, minimumSpend: e.target.value })} placeholder={t("discounts.form.minimumSpend")} type="number" className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <input value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} type="date" className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <div className="flex gap-3">
            <input value={form.maximumUses} onChange={(e) => setForm({ ...form, maximumUses: e.target.value })} placeholder={t("discounts.form.maximumUses")} type="number" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <input value={form.perCustomerLimit} onChange={(e) => setForm({ ...form, perCustomerLimit: e.target.value })} placeholder={t("discounts.form.perCustomerLimit")} type="number" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          </div>
          <button onClick={submitForm} className="w-full px-4 py-2 bg-accent text-black rounded-lg text-sm font-semibold btn-hover-gold">{editing ? t("action.saveChanges") : t("discounts.form.create")}</button>
        </div>
      </AdminModal>
    </div>
  );
}
