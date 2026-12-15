"use client";

import { useCallback, useEffect, useState } from "react";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import AdminModal from "./AdminModal";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { adminHeaders, AdminGiftCard } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

/** Stored enum - the value goes to the API, only the label is translated. */
const STATUSES: { value: string; labelKey: keyof typeof adminMessages.en }[] = [
  { value: "active", labelKey: "giftCardStatus.active" },
  { value: "suspended", labelKey: "giftCardStatus.suspended" },
  { value: "redeemed", labelKey: "giftCardStatus.redeemed" },
];

interface IssueForm {
  businessId: string;
  amount: string;
  recipientName: string;
  recipientEmail: string;
  message: string;
  expiresAt: string;
}

const emptyIssueForm: IssueForm = { businessId: "", amount: "", recipientName: "", recipientEmail: "", message: "", expiresAt: "" };

export default function GiftCardsTab({ idToken, scope = "" }: { idToken: string; scope?: string }) {
  const t = useT(messages);
  const [businessId, setBusinessId] = useState(scope);
  const [giftCards, setGiftCards] = useState<AdminGiftCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<AdminGiftCard | null>(null);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueForm, setIssueForm] = useState<IssueForm>(emptyIssueForm);
  const [issueError, setIssueError] = useState("");
  const [issuedCode, setIssuedCode] = useState<{ code: string; maskedCode: string } | null>(null);
  const [editing, setEditing] = useState<AdminGiftCard | null>(null);
  const [editForm, setEditForm] = useState({ balance: "", expiresAt: "", recipientName: "", recipientEmail: "", message: "" });
  const [editError, setEditError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (businessId.trim()) params.set("businessId", businessId.trim());
      params.set("limit", "200");
      const response = await fetch(`/api/admin/gift-cards?${params.toString()}`, { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("giftCards.loadFailed"));
      setGiftCards(result.giftCards || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("giftCards.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken, businessId]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateStatus = async (id: string, status: string) => {
    setError("");
    try {
      const response = await fetch("/api/admin/gift-cards", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ id, updates: { status } }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("giftCards.updateFailed"));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("giftCards.updateFailed"));
    }
  };

  const openIssue = () => {
    setIssueForm({ ...emptyIssueForm, businessId: businessId.trim() });
    setIssueError("");
    setIssuedCode(null);
    setIssueOpen(true);
  };

  const submitIssue = async () => {
    setIssueError("");
    const amountMinor = Math.round(Number(issueForm.amount) * 100);
    if (!issueForm.businessId.trim() || !amountMinor || amountMinor <= 0) {
      setIssueError(t("giftCards.amountRequired"));
      return;
    }
    try {
      const response = await fetch("/api/admin/gift-cards", {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          businessId: issueForm.businessId.trim(),
          amountMinor,
          recipientName: issueForm.recipientName.trim() || undefined,
          recipientEmail: issueForm.recipientEmail.trim() || undefined,
          message: issueForm.message.trim() || undefined,
          expiresAt: issueForm.expiresAt ? new Date(issueForm.expiresAt).getTime() : undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("giftCards.issueFailed"));
      setIssuedCode({ code: result.code, maskedCode: result.maskedCode });
      await load();
    } catch (err) {
      setIssueError(err instanceof Error ? err.message : t("giftCards.issueFailed"));
    }
  };

  const openEdit = (card: AdminGiftCard) => {
    setEditing(card);
    setEditForm({
      balance: (card.balanceMinor / 100).toFixed(2),
      expiresAt: card.expiresAt ? new Date(Number(card.expiresAt)).toISOString().slice(0, 10) : "",
      recipientName: card.recipientName || "",
      recipientEmail: card.recipientEmail || "",
      message: "",
    });
    setEditError("");
  };

  const submitEdit = async () => {
    if (!editing) return;
    if (!/^\d+(?:[.]\d{1,2})?$/.test(editForm.balance) || Math.round(Number(editForm.balance) * 100) > editing.initialBalanceMinor) {
      setEditError(t("giftCards.edit.range"));
      return;
    }
    setEditError("");
    try {
      const response = await fetch("/api/admin/gift-cards", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          id: editing.id,
          expectedBalanceMinor: editing.balanceMinor,
          updates: {
            balanceMinor: Math.round(Number(editForm.balance) * 100),
            expiresAt: editForm.expiresAt ? new Date(editForm.expiresAt).getTime() : null,
            recipientName: editForm.recipientName,
            recipientEmail: editForm.recipientEmail,
            message: editForm.message || undefined,
          },
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("giftCards.updateFailed"));
      setEditing(null);
      await load();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : t("giftCards.updateFailed"));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setError("");
    try {
      const response = await fetch("/api/admin/gift-cards", {
        method: "DELETE",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ id: deleting.id, confirm: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("giftCards.deleteFailed"));
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("giftCards.deleteFailed"));
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{t("giftCards.title")}</h1>
        <button onClick={openIssue} className="px-4 py-2 bg-accent text-black rounded-xl text-sm font-semibold btn-hover-gold">{t("giftCards.issue")}</button>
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
              <th className="p-4">{t("table.code")}</th>
              {!scope && <th className="p-4">{t("table.business")}</th>}
              <th className="p-4">{t("giftCards.col.balance")}</th>
              <th className="p-4">{t("table.status")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={5}>{t("state.loading")}</td></tr>
            ) : giftCards.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={5}>{t("giftCards.empty")}</td></tr>
            ) : (
              giftCards.map((card) => (
                <tr key={card.id} className="border-b border-gray-50">
                  <td className="p-4">{card.maskedCode}</td>
                  {!scope && <td className="p-4">{card.businessId}</td>}
                  <td className="p-4">{(card.balanceMinor / 100).toFixed(2)} {card.currency}</td>
                  <td className="p-4">
                    <select value={card.status} onChange={(e) => updateStatus(card.id, e.target.value)} className="px-2 py-1 border border-gray-300 rounded-lg">
                      {STATUSES.map((s) => <option key={s.value} value={s.value}>{t(s.labelKey)}</option>)}
                    </select>
                  </td>
                  <td className="p-4 space-x-3">
                    <button onClick={() => openEdit(card)} className="text-gray-700 font-semibold">{t("action.edit")}</button>
                    <button onClick={() => setDeleting(card)} className="text-red-600 font-semibold">{t("action.delete")}</button>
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
        itemName={deleting?.maskedCode || t("giftCards.fallbackName")}
      />

      <AdminModal isOpen={issueOpen} title={t("giftCards.issue.title")} onClose={() => setIssueOpen(false)}>
        {issueError && <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{issueError}</div>}
        {issuedCode ? (
          <div className="space-y-3">
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700 mb-1">{t("giftCards.issue.saveCode")}</p>
              <p className="text-lg font-mono font-bold text-gray-900">{issuedCode.code}</p>
              <button
                onClick={() => navigator.clipboard.writeText(issuedCode.code)}
                className="mt-2 px-3 py-1.5 bg-black text-white rounded-lg text-xs font-semibold btn-hover"
              >
                {t("giftCards.issue.copyCode")}
              </button>
            </div>
            <button onClick={() => setIssueOpen(false)} className="w-full px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm font-semibold btn-hover">{t("action.done")}</button>
          </div>
        ) : (
          <div className="space-y-3">
            <input hidden={!!scope} value={issueForm.businessId} onChange={(e) => setIssueForm({ ...issueForm, businessId: e.target.value })} placeholder={t("field.businessId")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <input value={issueForm.amount} onChange={(e) => setIssueForm({ ...issueForm, amount: e.target.value })} placeholder={t("giftCards.issue.amount")} type="number" className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <input value={issueForm.recipientName} onChange={(e) => setIssueForm({ ...issueForm, recipientName: e.target.value })} placeholder={t("giftCards.issue.recipientName")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <input value={issueForm.recipientEmail} onChange={(e) => setIssueForm({ ...issueForm, recipientEmail: e.target.value })} placeholder={t("giftCards.issue.recipientEmail")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <textarea value={issueForm.message} onChange={(e) => setIssueForm({ ...issueForm, message: e.target.value })} placeholder={t("giftCards.issue.message")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <input value={issueForm.expiresAt} onChange={(e) => setIssueForm({ ...issueForm, expiresAt: e.target.value })} type="date" className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <button onClick={submitIssue} className="w-full px-4 py-2 bg-accent text-black rounded-lg text-sm font-semibold btn-hover-gold">{t("giftCards.issue.submit")}</button>
          </div>
        )}
      </AdminModal>

      <AdminModal isOpen={!!editing} title={t("giftCards.edit.title")} onClose={() => setEditing(null)}>
        {editError && <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{editError}</div>}
        <div className="space-y-3">
          <label className="block text-sm">{t("giftCards.edit.balance")} ({editing?.currency})
          <input min="0" step="0.01" max={(editing?.initialBalanceMinor ?? 0) / 100} value={editForm.balance} onChange={(e) => setEditForm({ ...editForm, balance: e.target.value })} placeholder={t("giftCards.edit.balance")} type="number" className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          </label>
          <input value={editForm.expiresAt} onChange={(e) => setEditForm({ ...editForm, expiresAt: e.target.value })} type="date" className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <input value={editForm.recipientName} onChange={(e) => setEditForm({ ...editForm, recipientName: e.target.value })} placeholder={t("giftCards.edit.recipientName")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <input value={editForm.recipientEmail} onChange={(e) => setEditForm({ ...editForm, recipientEmail: e.target.value })} placeholder={t("giftCards.edit.recipientEmail")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <textarea value={editForm.message} onChange={(e) => setEditForm({ ...editForm, message: e.target.value })} placeholder={t("giftCards.edit.message")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <button onClick={submitEdit} className="w-full px-4 py-2 bg-accent text-black rounded-lg text-sm font-semibold btn-hover-gold">{t("action.saveChanges")}</button>
        </div>
      </AdminModal>
    </div>
  );
}
