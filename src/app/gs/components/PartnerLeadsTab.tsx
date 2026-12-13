"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { formatDateTime } from "@/lib/i18n/format";
import { adminHeaders } from "../adminClient";

const messages = mergeMessages(commonMessages, adminMessages);

interface PartnerLead {
  id: string;
  createdAt: string | null;
  businessName: string;
  contactName: string;
  email: string;
  phone: string;
  category: string | null;
  ref: string | null;
  marketingConsent: boolean;
  status: string;
}

/**
 * The email is public form input. Only a bare address becomes a mailto: link -
 * "a@b.co?cc=x%40evil.com&body=..." passes the sign-up check but would
 * pre-fill recipients and text in the admin's mail client.
 */
function isPlainEmail(value: string): boolean {
  return /^[^\s@?&#%/:]+@[^\s@?&#%/:]+\.[^\s@?&#%/:]{2,}$/.test(value);
}

/** Read-only list of /partners sign-ups (public.partner_leads). */
export default function PartnerLeadsTab({ idToken }: { idToken: string }) {
  const t = useT(messages);
  const { locale } = useLocale();
  const [leads, setLeads] = useState<PartnerLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/partner-leads", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("leads.loadFailed"));
      setLeads(result.leads || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("leads.loadFailed"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h1 className="text-2xl font-bold text-gray-900">{t("leads.title")}</h1>
        <button onClick={load} className="px-4 py-2 bg-black text-white rounded-xl text-sm font-semibold btn-hover">{t("action.refresh")}</button>
      </div>
      <p className="text-sm text-gray-500 mb-4">
        {t("leads.subtitle")} {!loading && !error && t("leads.count", { count: leads.length })}
      </p>
      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("leads.col.date")}</th>
              <th className="p-4">{t("leads.col.business")}</th>
              <th className="p-4">{t("leads.col.contact")}</th>
              <th className="p-4">{t("leads.col.email")}</th>
              <th className="p-4">{t("leads.col.whatsapp")}</th>
              <th className="p-4">{t("leads.col.category")}</th>
              <th className="p-4">{t("leads.col.ref")}</th>
              <th className="p-4">{t("leads.col.consent")}</th>
              <th className="p-4">{t("leads.col.status")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={9}>{t("state.loading")}</td></tr>
            ) : leads.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={9}>{t("leads.empty")}</td></tr>
            ) : (
              leads.map((lead) => (
                <tr key={lead.id} className="border-b border-gray-50 align-top">
                  <td className="p-4 whitespace-nowrap">{lead.createdAt ? formatDateTime(locale, new Date(lead.createdAt)) : "-"}</td>
                  <td className="p-4 font-medium text-gray-900">{lead.businessName}</td>
                  <td className="p-4">{lead.contactName}</td>
                  <td className="p-4">{isPlainEmail(lead.email) ? <a href={`mailto:${lead.email}`} className="underline">{lead.email}</a> : lead.email}</td>
                  <td className="p-4 whitespace-nowrap">
                    <a href={`https://wa.me/${lead.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="underline">{lead.phone}</a>
                  </td>
                  <td className="p-4">{lead.category || "-"}</td>
                  <td className="p-4">{lead.ref ? `@${lead.ref}` : "-"}</td>
                  <td className="p-4">{lead.marketingConsent ? t("leads.yes") : t("leads.no")}</td>
                  <td className="p-4">{lead.status}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
