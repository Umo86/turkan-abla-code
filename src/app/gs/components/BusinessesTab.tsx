"use client";

import { useCallback, useEffect, useState } from "react";
import BusinessWorkspace from "./BusinessWorkspace";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { adminMessages } from "@/lib/i18n/messages/admin";
import { adminHeaders, AdminUserRow } from "../adminClient";
import AdminModal from "./AdminModal";
import { BUSINESS_COUNTRY_CODES, businessCountryName } from "@/lib/markets";

const messages = mergeMessages(commonMessages, adminMessages);

type LabelKey = keyof typeof adminMessages.en;

/** Stored enums - the value is data, the label is display only. */
const LISTING_LABELS: Record<string, LabelKey> = {
  draft: "listing.draft",
  published: "listing.published",
  suspended: "listing.suspended",
};
const TRUST_LABELS: Record<string, LabelKey> = {
  contact_pending: "trust.contact_pending",
  evidence_pending: "trust.evidence_pending",
  verified: "trust.verified",
  rejected: "trust.rejected",
  suspended: "trust.suspended",
};
const PLAN_NAME_LABELS: Record<string, LabelKey> = {
  free: "planName.free",
  small: "planName.small",
  big: "planName.big",
};

/** Paid rows from GET /api/admin/plan list mode; absence means Free. */
interface PlanListRow {
  businessId: string;
  planId: string;
  planInterval: string | null;
  planExpiresAt: string | null;
  status: string;
  stripeSubscriptionId: string | null;
  /** The tier the row grants RIGHT NOW (server-computed, expiry/status aware). */
  entitled: string;
  /** Retired Turkey membership still on the row: null when there is none. */
  trMembership?: "active" | "inactive" | null;
}

/** Rows from GET /api/admin/sms list mode; absence means no SMS activity. */
interface SmsListRow {
  businessId: string;
  allowance: number;
  allowanceUsed: number;
  creditBalance: number;
}

interface PlanEditState {
  businessId: string;
  businessName: string;
  planId: "free" | "small" | "big";
  planInterval: "monthly" | "annual";
  /** YYYY-MM-DD for the date input, or "" for open-ended. */
  planExpiresAt: string;
  force: boolean;
  /** True after a 409: reveals the force checkbox. */
  conflict: boolean;
  /** Why the server asked for `force`: a live Stripe row, or a market with no plans (Turkey). */
  conflictKind?: "live_stripe_subscription";
  saving: boolean;
  error: string;
}

export default function BusinessesTab({ idToken }: { idToken: string }) {
  const {locale} = useLocale();
  const [diary,setDiary] = useState<AdminUserRow | null>(null);
  const t = useT(messages);
  const [businesses, setBusinesses] = useState<AdminUserRow[]>([]);
  const [plans, setPlans] = useState<Record<string, PlanListRow>>({});
  const [sms, setSms] = useState<Record<string, SmsListRow>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [planEdit, setPlanEdit] = useState<PlanEditState | null>(null);
  // Sign-up v2: the country is locked for owners; only an admin changes it.
  const [countryEdit, setCountryEdit] = useState<{ business: AdminUserRow; country: string; force: boolean; conflict: string; saving: boolean } | null>(null);

  const review = async (body: Record<string, unknown>) => {
    const response = await fetch("/api/admin/business-review", { method: "POST", headers: await adminHeaders(idToken), body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, result };
  };

  const setLicenceReviewed = async (business: AdminUserRow, reviewed: boolean) => {
    if (reviewed && !window.confirm(t("businesses.licence.confirm", { name: business.businessName || business.email }))) return;
    setBanner(null);
    const { ok, result } = await review({ businessId: business.uid, action: "licence", reviewed });
    setBanner(ok ? { tone: "success", text: t("businesses.licence.updated") } : { tone: "error", text: result.error || t("businesses.updateFailed") });
    if (ok) await load();
  };

  const saveCountry = async () => {
    if (!countryEdit || countryEdit.saving) return;
    setCountryEdit({ ...countryEdit, saving: true });
    const { ok, status, result } = await review({ businessId: countryEdit.business.uid, action: "country", country: countryEdit.country, force: countryEdit.force });
    if (status === 409) { setCountryEdit({ ...countryEdit, saving: false, conflict: String(result.error || "") }); return; }
    setCountryEdit(null);
    setBanner(ok ? { tone: "success", text: t("businesses.country.saved") } : { tone: "error", text: result.error || t("businesses.updateFailed") });
    if (ok) await load();
  };

  const labelFor = (map: Record<string, LabelKey>, value: string | null | undefined) => {
    if (!value) return "-";
    const key = map[value];
    return key ? t(key) : value;
  };

  /** Secondary columns; a failure here must not blank the whole tab. */
  const loadPlanAndSms = useCallback(async () => {
    try {
      const [planRes, smsRes] = await Promise.all([
        fetch("/api/admin/plan", { headers: await adminHeaders(idToken) }),
        fetch("/api/admin/sms", { headers: await adminHeaders(idToken) }),
      ]);
      if (planRes.ok) {
        const result = await planRes.json();
        const map: Record<string, PlanListRow> = {};
        for (const row of (result.plans ?? []) as PlanListRow[]) map[row.businessId] = row;
        setPlans(map);
      }
      if (smsRes.ok) {
        const result = await smsRes.json();
        const map: Record<string, SmsListRow> = {};
        for (const row of (result.rows ?? []) as SmsListRow[]) map[row.businessId] = row;
        setSms(map);
      }
    } catch (err) {
      console.warn("businesses tab: plan/sms columns failed to load:", err);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/users?role=business&limit=200", { headers: await adminHeaders(idToken) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("businesses.loadFailed"));
      setBusinesses(result.users || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("businesses.loadFailed"));
    } finally {
      setLoading(false);
    }
    void loadPlanAndSms();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idToken, loadPlanAndSms]);

  useEffect(() => {
    load();
  }, [load]);

  const setTrustState = async (business: AdminUserRow, trustState: "verified" | "suspended" | "rejected") => {
    const businessId = business.uid;
    // Each of these changes what customers can see (and bookings) at once.
    const confirmKey =
      trustState === "verified" ? "businesses.confirmVerify" : trustState === "suspended" ? "businesses.confirmSuspend" : "businesses.confirmReject";
    if (!window.confirm(t(confirmKey, { name: business.businessName || business.email }))) return;
    setBanner(null);
    try {
      const response = await fetch("/api/admin/business-verification", {
        method: "POST",
        headers: await adminHeaders(idToken),
        // trustState is the STORED value and stays English.
        body: JSON.stringify({ businessId, trustState }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("businesses.updateFailed"));
      setBanner({ tone: "success", text: t("businesses.trustUpdated", { state: t(TRUST_LABELS[trustState]) }) });
      await load();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : t("businesses.updateFailed") });
    }
  };

  const planLabelFor = (uid: string, market?: string): string => {
    const row = plans[uid];
    // The same plans in every country. A retired Turkey membership that is
    // still billing is named next to the plan it grants (Gold, migration 0064).
    if (market === "TR" && row?.trMembership === "active") {
      return `${labelFor(PLAN_NAME_LABELS, row.entitled || "free")} · ${t("businesses.trMember", { state: t("businesses.trMember.active") })}`;
    }
    // No paid row means Free - the list endpoint only returns paid rows. A row
    // that exists but no longer entitles (expired, dead status) also reads
    // Free: the column shows what the gates actually grant, while the edit
    // modal still prefills from the stored row.
    return labelFor(PLAN_NAME_LABELS, row ? row.entitled || "free" : "free");
  };

  const smsRemainingFor = (uid: string): string => {
    const row = sms[uid];
    if (!row) return "-";
    const remaining = Math.max(0, row.allowance - row.allowanceUsed) + row.creditBalance;
    return String(remaining);
  };

  const openPlanEdit = (business: AdminUserRow) => {
    const row = plans[business.uid];
    setPlanEdit({
      businessId: business.uid,
      businessName: business.businessName || business.email,
      planId: row && (row.planId === "small" || row.planId === "big") ? row.planId : "free",
      planInterval: row?.planInterval === "annual" ? "annual" : "monthly",
      planExpiresAt: row?.planExpiresAt ? String(row.planExpiresAt).slice(0, 10) : "",
      force: false,
      conflict: false,
      saving: false,
      error: "",
    });
  };

  const savePlan = async () => {
    if (!planEdit || planEdit.saving) return;
    setPlanEdit({ ...planEdit, saving: true, error: "" });
    try {
      const response = await fetch("/api/admin/plan", {
        method: "PATCH",
        headers: await adminHeaders(idToken),
        body: JSON.stringify({
          businessId: planEdit.businessId,
          planId: planEdit.planId,
          ...(planEdit.planId === "free" ? {} : { planInterval: planEdit.planInterval }),
          planExpiresAt: planEdit.planId === "free" || !planEdit.planExpiresAt ? null : planEdit.planExpiresAt,
          force: planEdit.force,
        }),
      });
      const result = await response.json();
      if (response.status === 409) {
        // A live Stripe subscription owns the row - surface the conflict and
        // let the admin explicitly force past it.
        setPlanEdit({
          ...planEdit,
          saving: false,
          conflict: true,
          conflictKind: "live_stripe_subscription",
          error: "",
        });
        return;
      }
      if (!response.ok) throw new Error(result.error || t("planAssign.saveFailed"));
      setPlanEdit(null);
      setBanner({ tone: "success", text: t("planAssign.saved") });
      await loadPlanAndSms();
    } catch (err) {
      setPlanEdit({
        ...planEdit,
        saving: false,
        error: err instanceof Error ? err.message : t("planAssign.saveFailed"),
      });
    }
  };

  if(diary)return <BusinessWorkspace changed={()=>void load()} key={diary.uid} business={diary} idToken={idToken} back={()=>setDiary(null)}/>;
  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-6">{t("businesses.title")}</h1>
      {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{error}</div>}
      {banner && (
        <div className={`mb-4 p-4 rounded-xl text-sm border ${banner.tone === "error" ? "bg-red-50 border-red-200 text-red-700" : "bg-green-50 border-green-200 text-green-700"}`}>
          {banner.text}
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-gray-500">
              <th className="p-4">{t("table.business")}</th>
              <th className="p-4">{t("table.email")}</th>
              <th className="p-4">{t("businesses.col.market")}</th>
              <th className="p-4">{t("businesses.col.plan")}</th>
              <th className="p-4">{t("businesses.col.smsRemaining")}</th>
              <th className="p-4">{t("users.col.listing")}</th>
              <th className="p-4">{t("users.col.trust")}</th>
              <th className="p-4">{t("table.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-4 text-gray-500" colSpan={8}>{t("state.loading")}</td></tr>
            ) : businesses.length === 0 ? (
              <tr><td className="p-4 text-gray-500" colSpan={8}>{t("businesses.empty")}</td></tr>
            ) : (
              businesses.map((business) => (
                <tr key={business.uid} className="border-b border-gray-50">
                  <td className="p-4"><button className="font-semibold underline" onClick={()=>setDiary(business)}>{business.businessName || business.email}</button></td>
                  <td className="p-4">{business.email}</td>
                  <td className="p-4">{business.market ? `${business.market} (${business.country})` : "-"}</td>
                  <td className="p-4">{planLabelFor(business.uid, business.market)}</td>
                  <td className="p-4">{smsRemainingFor(business.uid)}</td>
                  <td className="p-4">{labelFor(LISTING_LABELS, business.listingStatus)}</td>
                  <td className="p-4">
                    {labelFor(TRUST_LABELS, business.trustState)}
                    {(business.regulatedCategories?.length ?? 0) > 0 && (
                      <span className="mt-1 block text-xs text-gray-600">
                        {t(business.licenceReviewedAt ? "businesses.licence.reviewed" : business.licenceSubmitted ? "businesses.licence.toReview" : "businesses.licence.none")}
                        {" · "}{business.regulatedCategories?.join(", ")}
                      </span>
                    )}
                  </td>
                  <td className="p-4 whitespace-nowrap space-x-3">
                    <button className="font-semibold underline" onClick={()=>setDiary(business)}>{locale==="tr"?"İşletmeyi yönet":"Manage business"}</button>
                    <button onClick={() => openPlanEdit(business)} className="text-accent-ink font-semibold">{t("businesses.managePlan")}</button>
                    <button onClick={() => setTrustState(business, "verified")} className="text-green-600 font-semibold">{t("businesses.verify")}</button>
                    <button onClick={() => setTrustState(business, "suspended")} className="text-amber-600 font-semibold">{t("businesses.suspend")}</button>
                    <button onClick={() => setTrustState(business, "rejected")} className="text-red-600 font-semibold">{t("businesses.reject")}</button>
                    {business.licenceSubmitted && (
                      <button onClick={() => void setLicenceReviewed(business, !business.licenceReviewedAt)} className="text-gray-800 font-semibold underline">
                        {t(business.licenceReviewedAt ? "businesses.licence.undo" : "businesses.licence.markReviewed")}
                      </button>
                    )}
                    <button onClick={() => setCountryEdit({ business, country: business.country || "GB", force: false, conflict: "", saving: false })} className="text-gray-800 font-semibold underline">{t("businesses.country.change")}</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>


      <AdminModal isOpen={!!countryEdit} title={t("businesses.country.title")} onClose={() => setCountryEdit(null)}>
        {countryEdit && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">{countryEdit.business.businessName || countryEdit.business.email}</p>
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs">{t("businesses.country.note")}</div>
            <label className="block text-sm">
              <span className="text-gray-600">{t("businesses.country.label")}</span>
              <select value={countryEdit.country} onChange={(e) => setCountryEdit({ ...countryEdit, country: e.target.value, conflict: "", force: false })} className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl">
                {BUSINESS_COUNTRY_CODES.map((code) => <option key={code} value={code}>{code} - {businessCountryName(code, "en")}</option>)}
              </select>
            </label>
            {countryEdit.conflict && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl space-y-2">
                <p className="text-sm text-red-700">{countryEdit.conflict}</p>
                <label className="flex items-center gap-2 text-sm text-red-700">
                  <input type="checkbox" checked={countryEdit.force} onChange={(e) => setCountryEdit({ ...countryEdit, force: e.target.checked })} />
                  {t("businesses.country.force")}
                </label>
              </div>
            )}
            <div className="flex gap-3 pt-2">
              <button onClick={() => setCountryEdit(null)} className="flex-1 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl btn-hover">{t("action.cancel")}</button>
              <button onClick={() => void saveCountry()} disabled={countryEdit.saving || (Boolean(countryEdit.conflict) && !countryEdit.force)} className="flex-1 py-2 bg-black text-white font-semibold rounded-xl disabled:opacity-50 btn-hover">{countryEdit.saving ? t("action.saving") : t("action.save")}</button>
            </div>
          </div>
        )}
      </AdminModal>

      <AdminModal isOpen={!!planEdit} title={t("planAssign.title")} onClose={() => setPlanEdit(null)}>
        {planEdit && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">{planEdit.businessName}</p>
            <p className="text-sm text-gray-600">
              {t("planAssign.current", { plan: planLabelFor(planEdit.businessId) })}
            </p>
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs">
              {t("planAssign.stopgapNotice")}
            </div>

            {planEdit.error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm">{planEdit.error}</div>
            )}

            <label className="block text-sm">
              <span className="text-gray-600">{t("planAssign.plan")}</span>
              <select
                value={planEdit.planId}
                onChange={(e) => setPlanEdit({ ...planEdit, planId: e.target.value as PlanEditState["planId"] })}
                className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl"
              >
                {/* PlanId is the STORED value and stays English. */}
                <option value="free">{t("planName.free")}</option>
                <option value="small">{t("planName.small")}</option>
                <option value="big">{t("planName.big")}</option>
              </select>
            </label>

            {planEdit.planId === "free" ? (
              <p className="text-xs text-gray-500">{t("planAssign.downgradeNote")}</p>
            ) : (
              <>
                <label className="block text-sm">
                  <span className="text-gray-600">{t("planAssign.interval")}</span>
                  <select
                    value={planEdit.planInterval}
                    onChange={(e) => setPlanEdit({ ...planEdit, planInterval: e.target.value as PlanEditState["planInterval"] })}
                    className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl"
                  >
                    <option value="monthly">{t("planAssign.interval.monthly")}</option>
                    <option value="annual">{t("planAssign.interval.annual")}</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-gray-600">{t("planAssign.expiry")}</span>
                  <input
                    type="date"
                    value={planEdit.planExpiresAt}
                    onChange={(e) => setPlanEdit({ ...planEdit, planExpiresAt: e.target.value })}
                    className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-xl"
                  />
                  <span className="block mt-1 text-xs text-gray-500">{t("planAssign.expiryHint")}</span>
                </label>
              </>
            )}

            {planEdit.conflict && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl space-y-2">
                <p className="text-sm text-red-700">{t("planAssign.stripeConflict")}</p>
                <label className="flex items-center gap-2 text-sm text-red-700">
                  <input
                    type="checkbox"
                    checked={planEdit.force}
                    onChange={(e) => setPlanEdit({ ...planEdit, force: e.target.checked })}
                  />
                  {t("planAssign.force")}
                </label>
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button onClick={() => setPlanEdit(null)} className="flex-1 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl btn-hover">
                {t("action.cancel")}
              </button>
              <button
                onClick={savePlan}
                disabled={planEdit.saving || (planEdit.conflict && !planEdit.force)}
                className="flex-1 py-2 bg-black text-white font-semibold rounded-xl disabled:opacity-50 btn-hover"
              >
                {planEdit.saving ? t("action.saving") : t("action.save")}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
