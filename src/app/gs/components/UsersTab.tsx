"use client";

import { useCallback, useEffect, useState } from "react";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { adminHeaders, AdminUserRow } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

type LabelKey = keyof typeof adminMessages.en;

/**
 * Every list below is a STORED ENUM. The value is submitted to
 * /api/admin/users and compared server-side, so it stays byte-identical
 * English - only the label beside it is translated.
 */
const ROLES: { value: string; labelKey: LabelKey }[] = [
  { value: "customer", labelKey: "role.customer" },
  { value: "business", labelKey: "role.business" },
  { value: "staff", labelKey: "role.staff" },
];
// The old free/solo/business/multi plan dropdown is gone: it wrote a stale
// enum to profiles.plan, which nothing reads. Real tiers are managed from the
// Businesses tab via /api/admin/plan.
const LISTING_STATES: { value: string; labelKey: LabelKey }[] = [
  { value: "draft", labelKey: "listing.draft" },
  { value: "published", labelKey: "listing.published" },
  { value: "suspended", labelKey: "listing.suspended" },
];
const TRUST_STATES: { value: string; labelKey: LabelKey }[] = [
  { value: "contact_pending", labelKey: "trust.contact_pending" },
  { value: "evidence_pending", labelKey: "trust.evidence_pending" },
  { value: "verified", labelKey: "trust.verified" },
  { value: "rejected", labelKey: "trust.rejected" },
  { value: "suspended", labelKey: "trust.suspended" },
];

/** Label for a stored value, falling back to the raw value if it is unknown. */
function labelFor(
  list: { value: string; labelKey: LabelKey }[],
  value: string | null | undefined,
  t: (key: LabelKey) => string
): string {
  if (!value) return "-";
  const match = list.find((entry) => entry.value === value);
  return match ? t(match.labelKey) : value;
}

interface EditState {
  uid: string;
  role: string;
  listingStatus: string;
  trustState: string;
  adminNotes: string;
  isBanned: boolean;
}

export default function UsersTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [editing, setEditing] = useState<EditState | null>(null);
  const [deleting, setDeleting] = useState<AdminUserRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (role) params.set("role", role);
      const response = await fetch(`/api/admin/users?${params.toString()}`, { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("users.loadFailed"));
      setUsers(result.users || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("users.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken, search, role]);

  useEffect(() => {
    load();
  }, [load]);

  const openEdit = (user: AdminUserRow) => {
    setEditing({
      uid: user.uid,
      role: user.role || "customer",
      listingStatus: user.listingStatus || "draft",
      trustState: user.trustState || "contact_pending",
      adminNotes: "",
      isBanned: user.isBanned,
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    setError("");
    try {
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          uid: editing.uid,
          updates: {
            role: editing.role,
            listingStatus: editing.listingStatus,
            trustState: editing.trustState,
            adminNotes: editing.adminNotes,
            isBanned: editing.isBanned,
          },
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("users.updateFailed"));
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("users.updateFailed"));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setError("");
    try {
      const response = await fetch("/api/admin/users", {
        method: "DELETE",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({ uid: deleting.uid, confirm: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("users.deleteFailed"));
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("users.deleteFailed"));
    }
  };

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-6">{t("users.title")}</h1>
      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}

      <div className="flex flex-wrap gap-3 mb-4">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && load()}
          placeholder={t("users.searchPlaceholder")}
          className="px-4 py-2 border border-gray-300 rounded-xl text-sm flex-1 min-w-[200px]"
        />
        <select value={role} onChange={(e) => setRole(e.target.value)} className="px-4 py-2 border border-gray-300 rounded-xl text-sm">
          <option value="">{t("users.allRoles")}</option>
          {ROLES.map((r) => (
            <option key={r.value} value={r.value}>{t(r.labelKey)}</option>
          ))}
        </select>
        <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.search")}</button>
      </div>

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("table.email")}</th>
              <th className="p-4">{t("users.col.nameOrBusiness")}</th>
              <th className="p-4">{t("users.col.role")}</th>
              <th className="p-4">{t("users.col.listing")}</th>
              <th className="p-4">{t("users.col.trust")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("state.loading")}</td></tr>
            ) : users.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={6}>{t("users.empty")}</td></tr>
            ) : (
              users.map((user) => (
                <tr key={user.uid} className="border-b border-gray-50">
                  <td className="p-4">{user.email}{user.isAdmin && <span className="ml-2 text-xs text-accent-ink font-semibold">{t("users.adminBadge")}</span>}</td>
                  <td className="p-4">{user.businessName || user.displayName || "-"}</td>
                  <td className="p-4">{labelFor(ROLES, user.role, t)}</td>
                  <td className="p-4">{labelFor(LISTING_STATES, user.listingStatus, t)}</td>
                  <td className="p-4">{labelFor(TRUST_STATES, user.trustState, t)}</td>
                  <td className="p-4 whitespace-nowrap">
                    <button onClick={() => openEdit(user)} className="text-accent-ink font-semibold mr-3">{t("action.edit")}</button>
                    <button onClick={() => setDeleting(user)} className="text-red-600 font-semibold">{t("action.delete")}</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-gray-900">{t("users.edit.title")}</h3>
            <label className="block text-sm">
              <span className="text-gray-600">{t("users.edit.role")}</span>
              <select value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl">
                {ROLES.map((r) => <option key={r.value} value={r.value}>{t(r.labelKey)}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-gray-600">{t("users.edit.listingStatus")}</span>
              <select value={editing.listingStatus} onChange={(e) => setEditing({ ...editing, listingStatus: e.target.value })} className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl">
                {LISTING_STATES.map((s) => <option key={s.value} value={s.value}>{t(s.labelKey)}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-gray-600">{t("users.edit.trustState")}</span>
              <select value={editing.trustState} onChange={(e) => setEditing({ ...editing, trustState: e.target.value })} className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl">
                {TRUST_STATES.map((s) => <option key={s.value} value={s.value}>{t(s.labelKey)}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-gray-600">{t("users.edit.adminNotes")}</span>
              <textarea
                value={editing.adminNotes}
                onChange={(e) => setEditing({ ...editing, adminNotes: e.target.value.slice(0, 2000) })}
                className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl"
                rows={3}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={editing.isBanned} onChange={(e) => setEditing({ ...editing, isBanned: e.target.checked })} />
              <span className="text-gray-600">{t("users.edit.banned")}</span>
            </label>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setEditing(null)} className="flex-1 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl btn-hover">{t("action.cancel")}</button>
              <button onClick={saveEdit} className="flex-1 py-2 bg-black text-white font-semibold rounded-xl btn-hover">{t("action.save")}</button>
            </div>
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={!!deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
        itemName={deleting?.email || t("users.fallbackName")}
      />
    </div>
  );
}
