"use client";

import { useCallback, useEffect, useState } from "react";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import ConfirmDialog from "@/components/ConfirmDialog";
import AdminModal from "./AdminModal";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { bookingMessages } from "@/lib/i18n/messages/booking";
import { formatDateTime, formatMoney } from "@/lib/i18n/format";
import { adminHeaders, AdminBooking } from "../adminClient";

const messages = mergeMessages(mergeMessages(commonMessages, adminMessages), bookingMessages);

/**
 * The STORED status stays byte-identical English - the PATCH body and the
 * server-side comparison both use it. Only the label is translated, and the
 * labels are the shared `status.*` keys the booking flow and the business
 * diary already use.
 */
const STATUSES: { value: string; labelKey: keyof typeof bookingMessages.en }[] = [
  { value: "booked", labelKey: "status.booked" },
  { value: "confirmed", labelKey: "status.confirmed" },
  { value: "completed", labelKey: "status.completed" },
  { value: "cancelled", labelKey: "status.cancelled" },
  { value: "no_show", labelKey: "status.no_show" },
];

interface EditForm {
  dateStr: string;
  time: string;
  staffId: string;
  staffName: string;
  price: string;
  status: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  force: boolean;
}

export default function BookingsTab({ idToken, scope = "" }: { idToken: string; scope?: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [businessId, setBusinessId] = useState(scope);
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState<AdminBooking | null>(null);
  const [editing, setEditing] = useState<AdminBooking | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [editError, setEditError] = useState("");
  // The in-app "are you sure?" for a cancel / no-show and for a refund. These
  // were window.confirm(), which embedded webviews suppress (the action then
  // silently did nothing) and which shows English browser chrome.
  const [pendingConfirm, setPendingConfirm] = useState<{ kind: "status"; id: string; status: string } | { kind: "refund"; booking: AdminBooking } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (businessId.trim()) params.set("businessId", businessId.trim());
      params.set("limit", "200");
      const response = await fetch(`/api/admin/bookings?${params.toString()}`, { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("bookings.loadFailed"));
      setBookings(result.bookings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bookings.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [idToken, businessId, t]);
  useEffect(() => { if (scope) void load(); }, [scope, load]);

  const statusLabel = (status: string) => t(STATUSES.find((s) => s.value === status)?.labelKey ?? "status.cancelled");

  const updateStatus = async (id: string, status: string, confirmed = false) => {
    setError("");
    if ((status === "cancelled" || status === "no_show") && !confirmed) {
      // Asked first; re-render so the dropdown shows the stored status until
      // the change is confirmed.
      setBookings((current) => [...current]);
      setPendingConfirm({ kind: "status", id, status });
      return;
    }
    try {
      const response = await fetch("/api/admin/bookings", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ id, updates: { status } }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("bookings.updateFailed"));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bookings.updateFailed"));
    }
  };

  const [staffList, setStaffList] = useState<{id:string;display_name:string}[]>([]);
  useEffect(()=>{
    if(!editing)return;
    const controller=new AbortController();
    async function loadTeam(id:string) {
      const response=await fetch("/api/admin/diary?businessId="+encodeURIComponent(id),{headers:await adminHeaders(idToken),signal:controller.signal});
      if(!response.ok)throw new Error();
      const data=await response.json();
      if(!controller.signal.aborted)setStaffList(data.team);
    }
    loadTeam(editing.businessId).catch(()=>{if(!controller.signal.aborted)setEditError(locale==="tr"?"Ekip yüklenemedi.":"Could not load team members.")});
    return ()=>controller.abort();
  },[editing,idToken,locale]);
  const openEdit = (booking: AdminBooking) => {
    setStaffList([]);
    setEditing(booking);
    setEditForm({
      dateStr: booking.dateStr || (booking.start ? new Date(booking.start).toISOString().slice(0, 10) : ""),
      time: booking.time || (booking.start ? new Date(booking.start).toISOString().slice(11, 16) : ""),
      staffId: booking.staffId || "",
      staffName: booking.staffName || "",
      price: booking.priceMinor != null ? (booking.priceMinor / 100).toFixed(2) : String(booking.price ?? ""),
      status: booking.status,
      customerName: booking.customerName || "",
      customerEmail: booking.customerEmail || "",
      customerPhone: booking.customerPhone || "",
      force: false,
    });
    setEditError("");
  };

  const submitEdit = async () => {
    if (!editing || !editForm) return;
    setEditError("");
    try {
      const response = await fetch("/api/admin/bookings", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          id: editing.id,
          force: editForm.force,
          updates: {
            dateStr: editForm.dateStr,
            time: editForm.time,
            staffId: editForm.staffId,

            priceMinor: Math.round(Number(editForm.price) * 100),
            status: editForm.status,
            customerName: editForm.customerName,
            customerEmail: editForm.customerEmail,
            customerPhone: editForm.customerPhone,
          },
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) throw new Error(t("bookings.slotConflict"));
        throw new Error(result.error || t("bookings.updateFailed"));
      }
      setEditing(null);
      await load();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : t("bookings.updateFailed"));
    }
  };

  const refund = async (booking: AdminBooking, confirmed = false) => {
    const payment = booking.payment;
    if (!payment) return;
    const remaining = payment.grossMinor - payment.refundedMinor;
    if (remaining <= 0) return;
    if (!confirmed) {
      setPendingConfirm({ kind: "refund", booking });
      return;
    }
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/payments/refund", {
        method: "POST",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ paymentId: payment.paymentId, refundRequestId: crypto.randomUUID(), reason: "admin_refund" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("bookings.refund.failed"));
      setNotice(t("bookings.refund.done"));
      // The ledger is updated by the Stripe webhook; reload after a short wait.
      setTimeout(() => void load(), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bookings.refund.failed"));
    }
  };

  const paymentLabel = (booking: AdminBooking): string => {
    const payment = booking.payment;
    if (!payment) return t("bookings.payment.none");
    const gross = formatMoney(payment.grossMinor, payment.currency);
    if (payment.status === "refunded") return t("bookings.payment.refunded", { amount: formatMoney(payment.refundedMinor, payment.currency) });
    if (payment.refundedMinor > 0) return t("bookings.payment.partial", { amount: gross, refunded: formatMoney(payment.refundedMinor, payment.currency) });
    return t("bookings.payment.paid", { amount: gross });
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setError("");
    try {
      const response = await fetch("/api/admin/bookings", {
        method: "DELETE",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ id: deleting.id, confirm: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("bookings.deleteFailed"));
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bookings.deleteFailed"));
    }
  };

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-6">{t("bookings.title")}</h1>
      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}
      {notice && <div className="mb-4 p-4 bg-green-50 border border-green-200 text-green-700 rounded-xl text-sm">{notice}</div>}

      <div className="flex flex-wrap gap-3 mb-4">
        <input hidden={!!scope}
          value={businessId}
          onChange={(e) => setBusinessId(e.target.value)}
          placeholder={t("bookings.businessIdPlaceholder")}
          className="px-4 py-2 border border-gray-300 rounded-xl text-sm flex-1 min-w-0 sm:min-w-[260px]"
        />
        <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.load")}</button>
      </div>

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("bookings.col.date")}</th>
              <th className="p-4">{t("bookings.col.customer")}</th>
              <th className="p-4">{t("bookings.col.service")}</th>
              <th className="p-4">{t("bookings.col.staff")}</th>
              <th className="p-4">{t("table.price")}</th>
              <th className="p-4">{t("bookings.col.payment")}</th>
              <th className="p-4">{t("table.status")}</th>
              <th className="p-4">{t("bookings.col.channel")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={9}>{t("state.loading")}</td></tr>
            ) : bookings.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={9}>{t("bookings.empty")}</td></tr>
            ) : (
              bookings.map((booking) => (
                <tr key={booking.id} className="border-b border-gray-50">
                  <td className="p-4">{booking.start ? formatDateTime(locale, new Date(booking.start)) : "-"}</td>
                  <td className="p-4">{booking.customerName || "-"}</td>
                  <td className="p-4">{booking.serviceName || "-"}</td>
                  <td className="p-4">{booking.staffName || "-"}</td>
                  <td className="p-4 whitespace-nowrap">
                    {booking.priceMinor ? formatMoney(booking.priceMinor, booking.currency || "GBP") : booking.price ?? "-"}
                  </td>
                  <td className="p-4">{paymentLabel(booking)}</td>
                  <td className="p-4">
                    <select value={booking.status} onChange={(e) => updateStatus(booking.id, e.target.value)} className="px-2 py-1 border border-gray-300 rounded-lg">
                      {STATUSES.map((s) => <option key={s.value} value={s.value}>{t(s.labelKey)}</option>)}
                    </select>
                  </td>
                  <td className="p-4">{booking.channel || "-"}</td>
                  <td className="p-4 space-x-3">
                    <button onClick={() => openEdit(booking)} className="text-gray-700 font-semibold">{t("action.edit")}</button>
                    {booking.payment && booking.payment.status !== "refunded" && booking.payment.grossMinor > booking.payment.refundedMinor && (
                      <button onClick={() => refund(booking)} className="text-amber-700 font-semibold">{t("bookings.refund")}</button>
                    )}
                    <button onClick={() => setDeleting(booking)} className="text-red-600 font-semibold">{t("action.delete")}</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={pendingConfirm?.kind === "refund" ? t("bookings.refund") : pendingConfirm ? statusLabel(pendingConfirm.status) : ""}
        message={
          pendingConfirm?.kind === "refund" && pendingConfirm.booking.payment
            ? t("bookings.refund.confirm", { amount: formatMoney(pendingConfirm.booking.payment.grossMinor - pendingConfirm.booking.payment.refundedMinor, pendingConfirm.booking.payment.currency) })
            : pendingConfirm?.kind === "status"
              ? t("bookings.cancelConfirm", { status: statusLabel(pendingConfirm.status) })
              : ""
        }
        onConfirm={() => {
          const pending = pendingConfirm;
          setPendingConfirm(null);
          if (pending?.kind === "refund") void refund(pending.booking, true);
          else if (pending?.kind === "status") void updateStatus(pending.id, pending.status, true);
        }}
        onCancel={() => setPendingConfirm(null)}
      />

      <DeleteConfirmationModal
        isOpen={!!deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
        itemName={deleting?.serviceName || t("bookings.fallbackName")}
      />

      <AdminModal isOpen={!!editing && !!editForm} title={t("bookings.edit.title")} onClose={() => setEditing(null)}>
        {editForm && (
          <>
            {editError && <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{editError}</div>}
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <input value={editForm.dateStr} onChange={(e) => setEditForm({ ...editForm, dateStr: e.target.value })} type="date" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
                <input value={editForm.time} onChange={(e) => setEditForm({ ...editForm, time: e.target.value })} type="time" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              </div>
              <label className="block text-sm">{locale==="tr"?"Ekip üyesi":"Team member"}
                <select value={editForm.staffId} onChange={e=>setEditForm({...editForm,staffId:e.target.value})} className="w-full rounded-lg border p-2">
                  <option value={editing?.businessId}>{locale==="tr"?"İşletme sahibi":"Owner"}</option>
                  {editing?.staffId!==editing?.businessId && !staffList.some(member=>member.id===editing?.staffId) && <option value={editing?.staffId}>{editing?.staffName}</option>}
                  {staffList.map(member=><option value={member.id} key={member.id}>{member.display_name}</option>)}
                </select>
              </label>
              <div className="flex gap-3">
                <input value={editForm.price} onChange={(e) => setEditForm({ ...editForm, price: e.target.value })} placeholder={t("bookings.edit.price")} type="number" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
                <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })} className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm">
                  {STATUSES.map((s) => <option key={s.value} value={s.value}>{t(s.labelKey)}</option>)}
                </select>
              </div>
              <input value={editForm.customerName} onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })} placeholder={t("bookings.edit.customerName")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <input value={editForm.customerEmail} onChange={(e) => setEditForm({ ...editForm, customerEmail: e.target.value })} placeholder={t("bookings.edit.customerEmail")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <input value={editForm.customerPhone} onChange={(e) => setEditForm({ ...editForm, customerPhone: e.target.value })} placeholder={t("bookings.edit.customerPhone")} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={editForm.force} onChange={(e) => setEditForm({ ...editForm, force: e.target.checked })} />
                {t("bookings.edit.force")}
              </label>
              <button onClick={submitEdit} className="w-full px-4 py-2 bg-accent text-black rounded-lg text-sm font-semibold btn-hover-gold">{t("action.saveChanges")}</button>
            </div>
          </>
        )}
      </AdminModal>
    </div>
  );
}
