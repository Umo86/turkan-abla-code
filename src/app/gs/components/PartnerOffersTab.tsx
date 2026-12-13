"use client";

import { useCallback, useEffect, useState } from "react";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import AdminModal from "./AdminModal";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { adminHeaders, AdminPartnerOffer } from "../adminClient";

/**
 * Manages the "Business Services" catalogue: partner services (printing, SEO,
 * web design...) sold to business users through affiliate links. Click counts
 * are the commission signal - the affiliate network does the attribution.
 */

const messages = mergeMessages(commonMessages, adminMessages);

interface PartnerOfferForm {
  title: string;
  description: string;
  category: string;
  url: string;
  imageUrl: string;
  priceLabel: string;
  sortOrder: string;
  isActive: boolean;
}

const emptyForm: PartnerOfferForm = {
  title: "", description: "", category: "", url: "", imageUrl: "", priceLabel: "", sortOrder: "0", isActive: true,
};

export default function PartnerOffersTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const [offers, setOffers] = useState<AdminPartnerOffer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<AdminPartnerOffer | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminPartnerOffer | null>(null);
  const [form, setForm] = useState<PartnerOfferForm>(emptyForm);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/partner-offers", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("partners.loadFailed"));
      setOffers(result.offers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("partners.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const confirmDelete = async () => {
    if (!deleting) return;
    setError("");
    try {
      const response = await fetch("/api/admin/partner-offers", {
        method: "DELETE",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ id: deleting.id, confirm: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("partners.deleteFailed"));
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("partners.deleteFailed"));
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormError("");
    setModalOpen(true);
  };

  const openEdit = (offer: AdminPartnerOffer) => {
    setEditing(offer);
    setForm({
      title: offer.title,
      description: offer.description,
      category: offer.category,
      url: offer.url,
      imageUrl: offer.imageUrl,
      priceLabel: offer.priceLabel,
      sortOrder: String(offer.sortOrder),
      isActive: offer.isActive,
    });
    setFormError("");
    setModalOpen(true);
  };

  const submitForm = async () => {
    setFormError("");
    if (!form.title.trim() || !form.url.trim()) {
      setFormError(t("partners.required"));
      return;
    }
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      category: form.category.trim(),
      url: form.url.trim(),
      imageUrl: form.imageUrl.trim(),
      priceLabel: form.priceLabel.trim(),
      sortOrder: Number(form.sortOrder) || 0,
      isActive: form.isActive,
    };
    try {
      const response = editing
        ? await fetch("/api/admin/partner-offers", {
            method: "PATCH",
            headers: await adminHeaders(idToken),
            body: JSON.stringify({ id: editing.id, updates: payload }),
          })
        : await fetch("/api/admin/partner-offers", {
            method: "POST",
            headers: await adminHeaders(idToken),
            body: JSON.stringify(payload),
          });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("partners.saveFailed"));
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("partners.saveFailed"));
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("partners.title")}</h1>
          <p className="text-sm text-gray-500 mt-1">{t("partners.subtitle")}</p>
        </div>
        <button onClick={openCreate} className="px-4 py-2 bg-accent text-black rounded-xl text-sm font-semibold btn-hover-gold">{t("partners.new")}</button>
      </div>
      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("table.title")}</th>
              <th className="p-4">{t("partners.col.category")}</th>
              <th className="p-4">{t("partners.col.priceLabel")}</th>
              <th className="p-4">{t("partners.col.clicks")}</th>
              <th className="p-4">{t("table.status")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("state.loading")}</td></tr>
            ) : offers.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("partners.empty")}</td></tr>
            ) : (
              offers.map((offer) => (
                <tr key={offer.id} className="border-b border-gray-50">
                  <td className="p-4">
                    <p className="font-semibold text-gray-900">{offer.title}</p>
                    <a href={offer.url} target="_blank" rel="noopener noreferrer" className="text-xs text-gray-500 hover:underline break-all">{offer.url}</a>
                  </td>
                  <td className="p-4">{offer.category || "-"}</td>
                  <td className="p-4">{offer.priceLabel || "-"}</td>
                  <td className="p-4 font-semibold">{offer.clickCount}</td>
                  <td className="p-4">
                    <span className={`px-2 py-1 rounded text-xs font-semibold ${offer.isActive ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                      {offer.isActive ? t("partners.live") : t("partners.hidden")}
                    </span>
                  </td>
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
        itemName={deleting?.title || t("partners.fallbackName")}
      />

      <AdminModal isOpen={modalOpen} title={editing ? t("partners.form.editTitle") : t("partners.form.newTitle")} onClose={() => setModalOpen(false)}>
        {formError && <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{formError}</div>}
        <div className="space-y-3">
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t("partners.form.title")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={t("partners.form.description")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <div className="flex gap-3">
            <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder={t("partners.form.category")} className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <input value={form.priceLabel} onChange={(e) => setForm({ ...form, priceLabel: e.target.value })} placeholder={t("partners.form.priceLabel")} className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          </div>
          <input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder={t("partners.form.url")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <input value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder={t("partners.form.imageUrl")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <div className="flex items-center gap-4">
            <input value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} type="number" placeholder={t("partners.form.sortOrder")} className="w-32 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              {t("partners.form.isActive")}
            </label>
          </div>
          <button onClick={submitForm} className="w-full px-4 py-2 bg-accent text-black rounded-lg text-sm font-semibold btn-hover-gold">{editing ? t("action.saveChanges") : t("partners.form.create")}</button>
        </div>
      </AdminModal>
    </div>
  );
}
