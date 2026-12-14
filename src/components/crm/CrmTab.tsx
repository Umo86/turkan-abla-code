"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Contact, Megaphone, Repeat, Palette, Coins, AlertTriangle, X } from "lucide-react";
import { useLocale, useT } from "@/context/LocaleContext";
import { useBusinessContext, type Client } from "@/context/BusinessContext";
import { crmMessages } from "@/lib/i18n/messages/crm";
import { formatNumber } from "@/lib/i18n/format";
import { fetchSubcollection } from "@/lib/businessData";
import { getSupabaseUser } from "@/lib/supabaseAuth";
import { crmFetch, normaliseCrmOverview, type CrmOverview } from "@/lib/crm/crmClient";
import ClientsManager from "@/components/ClientsManager";
import CrmImportWizard from "./CrmImportWizard";
import CampaignsPanel from "./CampaignsPanel";
import AutomationsPanel from "./AutomationsPanel";
import BrandingEditor from "./BrandingEditor";
import CreditsPanel from "./CreditsPanel";

export type CrmSubTab = "clients" | "campaigns" | "automations" | "branding" | "credits";

const SUB_TABS: { id: CrmSubTab; key: `tab.${CrmSubTab}`; icon: typeof Contact }[] = [
  { id: "clients", key: "tab.clients", icon: Contact },
  { id: "campaigns", key: "tab.campaigns", icon: Megaphone },
  { id: "automations", key: "tab.automations", icon: Repeat },
  { id: "branding", key: "tab.branding", icon: Palette },
  { id: "credits", key: "tab.credits", icon: Coins },
];

const NOTICE_KEYS: Record<string, "notice.creditsExhausted.email" | "notice.creditsExhausted.sms" | "notice.sendingPaused" | "notice.campaignFailed"> = {
  "credits_exhausted:email": "notice.creditsExhausted.email",
  "credits_exhausted:sms": "notice.creditsExhausted.sms",
  sending_paused: "notice.sendingPaused",
  campaign_failed: "notice.campaignFailed",
};

/**
 * The business dashboard's CRM area (the old "Clients" tab, expanded). The
 * dashboard page only renders for the OWNER (role "business"; staff are sent
 * to /staff/dashboard) and every /api/crm route re-checks that.
 */
export default function CrmTab({ onBookNow, initialSubTab, startAdding }: { startAdding?: boolean; onBookNow?: (client: Client, previous?: import("@/lib/bookings").Booking) => void; initialSubTab?: CrmSubTab }) {
  const t = useT(crmMessages);
  const { locale } = useLocale();
  const searchParams = useSearchParams();
  const { clients, setClients, currency, setPublicProfile } = useBusinessContext();
  const fromUrl = searchParams.get("crm") as CrmSubTab | null;
  const [sub, setSub] = useState<CrmSubTab>(initialSubTab ?? (SUB_TABS.some((s) => s.id === fromUrl) ? (fromUrl as CrmSubTab) : "clients"));
  const [overview, setOverview] = useState<CrmOverview | null>(null);
  const [loadError, setLoadError] = useState("");
  const [importing, setImporting] = useState(false);
  const checkoutParam = searchParams.get("credits");
  const checkoutState = checkoutParam === "purchased" || checkoutParam === "cancelled" ? checkoutParam : null;

  const load = useCallback(async () => {
    setLoadError("");
    try {
      setOverview(normaliseCrmOverview(await crmFetch<unknown>("/api/crm/overview")));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : t("shell.loadFailed"));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const tags = useMemo(() => [...new Set(clients.flatMap((c) => (Array.isArray(c.tags) ? c.tags : [])))].sort((a, b) => a.localeCompare(b)), [clients]);
  const n = (v: number) => formatNumber(locale, v);

  const dismiss = async (id: string) => {
    setOverview((o) => (o ? { ...o, notices: o.notices.filter((x) => x.id !== id) } : o));
    await crmFetch("/api/crm/notices", { body: { id } }).catch(() => undefined);
  };

  const refreshClients = async () => {
    const user = await getSupabaseUser();
    if (user?.id) setClients(await fetchSubcollection<Client>(user.id, "clients"));
    void load();
  };

  return (
    <div className="min-w-0">
      {/* Sub-navigation: scrolls sideways on a phone, never wraps into overflow. */}
      <nav aria-label={t("shell.subnav")} className="no-scrollbar -mx-4 mb-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:px-0">
        {SUB_TABS.map(({ id, key, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={sub === id ? "page" : undefined}
            onClick={() => setSub(id)}
            className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded px-4 text-sm font-semibold transition ${sub === id ? "bg-black text-[#F2BE71]" : "bg-white text-gray-700 hover:bg-gray-100"}`}
          >
            <Icon size={16} aria-hidden /> {t(key)}
          </button>
        ))}
      </nav>

      {overview && (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-gray-100 bg-white px-4 py-3 text-sm">
          <span className="font-semibold">{t("strip.emailCredits", { count: overview.balances.emailCredits, n: n(overview.balances.emailCredits) })}</span>
          <span className="font-semibold">{t("strip.smsCredits", { count: overview.balances.smsCredits, n: n(overview.balances.smsCredits) })}</span>
          {overview.balances.emailAllowance > 0 && (
            <span className="text-gray-600">{t("strip.allowance", { left: n(overview.balances.emailAllowanceLeft), total: n(overview.balances.emailAllowance) })}</span>
          )}
          {sub !== "credits" && (
            <button type="button" onClick={() => setSub("credits")} className="ml-auto min-h-[44px] rounded-lg px-2 font-semibold underline">
              {t("strip.buy")}
            </button>
          )}
        </div>
      )}

      {overview?.notices.map((notice) => {
        const key = NOTICE_KEYS[`${notice.kind}:${notice.channel}`] ?? NOTICE_KEYS[notice.kind];
        if (!key) return null;
        return (
          <div key={notice.id} role="alert" className="mb-3 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
            <p className="flex-1">{t(key)}</p>
            <button type="button" onClick={() => void dismiss(notice.id)} aria-label={t("notice.dismiss")} className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full btn-hover">
              <X size={16} />
            </button>
          </div>
        );
      })}

      {overview && sub !== "clients" && sub !== "credits" && (
        <div className="mb-4 space-y-2">
          {overview.business.paused && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{t("warn.paused")}</p>}
          {!overview.config.emailConfigured && <p className="rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-700">{t("warn.emailNotConfigured")}</p>}
          {overview.config.smsTestMode ? (
            <p className="rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-700">{t("warn.smsTestMode")}</p>
          ) : !overview.config.smsConfigured ? (
            <p className="rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-700">{t("warn.smsNotConfigured")}</p>
          ) : null}
        </div>
      )}

      {loadError && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {loadError}
          <button type="button" onClick={() => void load()} className="min-h-[44px] rounded-lg bg-white px-3 font-semibold btn-hover">{t("shell.retry")}</button>
        </div>
      )}

      {sub === "clients" && (
        <ClientsManager
          startAdding={startAdding} onBookNow={onBookNow}
          marketing={overview?.clients}
          onImport={() => setImporting(true)}
          onMarketingChange={(clientId, channel, consent) =>
            setOverview((o) => {
              if (!o) return o;
              const current = o.clients[clientId] ?? { consent: {}, emailSuppressed: false, smsSuppressed: false, smsReachable: true, stats: { visits: 0, lastVisitMs: null, totalSpendMinor: 0, birthday: null, tags: [], services: [] } };
              return { ...o, clients: { ...o.clients, [clientId]: { ...current, consent: { ...current.consent, [channel]: consent } } } };
            })
          }
        />
      )}
      {!overview && !loadError && sub !== "clients" && <p className="text-sm text-gray-500">{t("shell.loading")}</p>}
      {overview && sub === "campaigns" && <CampaignsPanel overview={overview} currency={currency} tags={tags} onGoToCredits={() => setSub("credits")} onChanged={() => void load()} />}
      {overview && sub === "automations" && <AutomationsPanel businessName={overview.business.name} />}
      {overview && sub === "branding" && (
        <BrandingEditor
          overview={overview}
          onSaved={(branding) => setOverview((o) => (o ? { ...o, branding } : o))}
          onLogoChanged={(logo) => setPublicProfile((p) => ({ ...p, logo }))}
        />
      )}
      {overview && sub === "credits" && <CreditsPanel overview={overview} checkoutState={checkoutState} />}

      {importing && (
        <CrmImportWizard
          existing={clients.map((c) => ({ id: String(c.id), email: c.email || "", phone: c.phone || "" }))}
          country={overview?.business.country || "GB"}
          onClose={() => setImporting(false)}
          onImported={() => void refreshClients()}
        />
      )}
    </div>
  );
}
