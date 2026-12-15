"use client";

import { useCallback, useEffect, useState } from "react";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import AdminModal from "./AdminModal";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { formatDateTime } from "@/lib/i18n/format";
import { adminHeaders, AdminOffer } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

interface OfferForm {
  businessId: string;
  title: string;
  description: string;
  originalPrice: string;
  discountedPrice: string;
  quantity: string;
  expiresAt: string;
  isFlashSale: boolean;
}

const emptyOfferForm: OfferForm = { businessId: "", title: "", description: "", originalPrice: "", discountedPrice: "", quantity: "", expiresAt: "", isFlashSale: false };

export default function OffersTab({ idToken, scope = "" }: { idToken: string; scope?: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [businessId, setBusinessId] = useState(scope);
  const [offers, setOffers] = useState<AdminOffer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<AdminOffer | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminOffer | null>(null);
  const [form, setForm] = useState<OfferForm>(emptyOfferForm);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (businessId.trim()) params.set("businessId", businessId.trim());
      params.set("limit", "200");
      const response = await fetch(`/api/admin/offers?${params.toString()}`, { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("offers.loadFailed"));
      setOffers(result.offers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("offers.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken, businessId]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirmDelete = async () => {
    if (!deleting) return;
    setError("");
    try {
      const response = await fetch("/api/admin/offers", {
        method: "DELETE",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ id: deleting.id, confirm: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("offers.deleteFailed"));
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("offers.deleteFailed"));
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyOfferForm, businessId: businessId.trim() });
    setFormError("");
    setModalOpen(true);
  };

  const openEdit = (offer: AdminOffer) => {
    setEditing(offer);
    setForm({
      businessId: offer.businessId,
      title: offer.title,
      description: offer.description || "",
      originalPrice: offer.originalPrice != null ? String(offer.originalPrice) : "",
      discountedPrice: String(offer.discountedPrice),
      quantity: offer.quantity != null ? String(offer.quantity) : "",
      expiresAt: offer.expiresAt ? new Date(Number(offer.expiresAt)).toISOString().slice(0, 10) : "",
      isFlashSale: false,
    });
    setFormError("");
    setModalOpen(true);
  };

  const submitForm = async () => {
    setFormError("");
    if (!form.title.trim() || !form.originalPrice || !form.discountedPrice) {
      setFormError(t("offers.required"));
      return;
    }
    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || undefined,
      originalPrice: Number(form.originalPrice),
      discountedPrice: Number(form.discountedPrice),
      quantity: form.quantity ? Number(form.quantity) : undefined,
      expiresAt: form.expiresAt ? new Date(form.expiresAt).getTime() : undefined,
      isFlashSale: form.isFlashSale,
    };
    try {
      const response = editing
        ? await fetch("/api/admin/offers", {
            method: "PATCH",
            headers: await adminHeaders(idToken),
            body: JSON.stringify({ id: editing.id, updates: payload }),
          })
        : await fetch("/api/admin/offers", {
            method: "POST",
            headers: await adminHeaders(idToken),
            body: JSON.stringify({ ...payload, businessId: form.businessId.trim() }),
          });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("offers.saveFailed"));
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("offers.saveFailed"));
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("offers.title")}</h1>
        <button onClick={openCreate} className="px-4 py-2 bg-accent text-black rounded-xl text-sm font-semibold btn-hover-gold">{t("offers.new")}</button>
      </div>
      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}

      <div className="flex flex-wrap gap-3 mb-4">
        <input hidden={!!scope}
          value={businessId}
          onChange={(e) => setBusinessId(e.target.value)}
          placeholder={t("filter.businessIdOptional")}
          className="px-4 py-2 border border-gray-300 rounded-xl text-sm flex-1 min-w-[260px]"
        />
        <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.load")}</button>
      </div>

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("table.title")}</th>
              {!scope && <th className="p-4">{t("table.business")}</th>}
              <th className="p-4">{t("table.price")}</th>
              <th className="p-4">{t("offers.col.expires")}</th>
              <th className="p-4">{t("offers.col.sold")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("state.loading")}</td></tr>
            ) : offers.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("offers.empty")}</td></tr>
            ) : (
              offers.map((offer) => (
                <tr key={offer.id} className="border-b border-gray-50">
                  <td className="p-4">{offer.title}</td>
                  {!scope && <td className="p-4">{offer.businessName || offer.businessId}</td>}
                  <td className="p-4">{offer.discountedPrice}</td>
                  <td className="p-4">{offer.expiresAt ? formatDateTime(locale, new Date(offer.expiresAt)) : "-"}</td>
                  <td className="p-4">{offer.sold ?? 0}</td>
                  <td className="p-4 space-x-3">
                    <button onClick={() => openEdit(offer)} className="text-gray-700 font-semibold">{t("action.edit")}</button>
                    <button onClick={() => setDeleting(offer)} className="text-red-600 font-semibold">{t("action.delete")}</button>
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
        itemName={deleting?.title || t("offers.fallbackName")}
      />

      <AdminModal isOpen={modalOpen} title={editing ? t("offers.form.editTitle") : t("offers.form.newTitle")} onClose={() => setModalOpen(false)}>
        {formError && <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{formError}</div>}
        <div className="space-y-3">
          <input hidden={!!scope} disabled={!!editing || !!scope} value={form.businessId} onChange={(e) => setForm({ ...form, businessId: e.target.value })} placeholder={t("field.businessId")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-gray-100" />
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t("offers.form.title")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={t("offers.form.description")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <div className="flex gap-3">
            <input value={form.originalPrice} onChange={(e) => setForm({ ...form, originalPrice: e.target.value })} placeholder={t("offers.form.originalPrice")} type="number" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <input value={form.discountedPrice} onChange={(e) => setForm({ ...form, discountedPrice: e.target.value })} placeholder={t("offers.form.discountedPrice")} type="number" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          </div>
          <input value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder={t("offers.form.quantity")} type="number" className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <input value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} type="date" className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={form.isFlashSale} onChange={(e) => setForm({ ...form, isFlashSale: e.target.checked })} />
            {t("offers.form.flashSale")}
          </label>
          <button onClick={submitForm} className="w-full px-4 py-2 bg-accent text-black rounded-lg text-sm font-semibold btn-hover-gold">{editing ? t("action.saveChanges") : t("offers.form.create")}</button>
        </div>
      </AdminModal>
    </div>
  );
}
