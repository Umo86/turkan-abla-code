"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useLocale, useT } from "@/context/LocaleContext";
import { payoutsMessages } from "@/lib/i18n/messages/payouts";
import { takesOnlinePayments } from "@/lib/markets";
import type { PlanId } from "@/lib/plans";
import {
  canOpenExpressDashboard,
  connectStateOf,
  requirementCategories,
  type ConnectStatusInput,
} from "@/lib/payouts";
import {
  HowYouGetPaid,
  PaymentsList,
  SetupStatusCard,
  CountryPaymentsNotice,
  type PayoutPaymentRow,
} from "@/components/PayoutsPieces";
import OwnStripeKeys, { OWN_KEYS_CHANGED_EVENT } from "@/components/OwnStripeKeys";
import { ownStripeKeysMessages } from "@/lib/i18n/messages/ownStripeKeys";
import ConfirmDialog from "@/components/ConfirmDialog";
import { formatMoney } from "@/lib/i18n/format";

/** Where Stripe sends the owner back to: this tab, never Settings. */
const RETURN_PATH = "/dashboard?tab=payouts&connect=return";
const REFRESH_PATH = "/dashboard?tab=payouts&connect=refresh";

async function authedHeaders(): Promise<Record<string, string>> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("auth");
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
    ...(await getAppCheckHeader().catch(() => ({}))),
  };
}

/** Reads the stored Connect state, then asks Stripe for the live one (and what is due). */
export function useConnectStatus(enabled: boolean) {
  const [status, setStatus] = useState<ConnectStatusInput | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  // r58 (G8): own Stripe keys connected and usable here.
  const [ownKeysInUse, setOwnKeysInUse] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setFailed(false);
    try {
      const res = await fetch("/api/stripe/connect-status", { method: "POST", headers: await authedHeaders(), body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(String(data.error || ""));
      setStatus((prev) => ({
        ...(prev ?? {}),
        chargesEnabled: data.chargesEnabled === true,
        payoutsEnabled: data.payoutsEnabled === true,
        detailsSubmitted: data.detailsSubmitted === true,
        requirementsDue: Array.isArray(data.requirementsDue) ? data.requirementsDue.map(String) : [],
        disabledReason: typeof data.disabledReason === "string" ? data.disabledReason : null,
      }));
      return true;
    } catch {
      setFailed(true);
      return false;
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/stripe/connect-status", { headers: await authedHeaders() });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setStatus({ accountId: null });
          return;
        }
        const stored: ConnectStatusInput = {
          accountId: (data.accountId as string | null) || null,
          chargesEnabled: data.chargesEnabled === true,
          payoutsEnabled: data.payoutsEnabled === true,
          detailsSubmitted: data.detailsSubmitted === true,
        };
        setStatus(stored);
        const ownKeys = (data.ownKeys ?? {}) as Record<string, unknown>;
        setOwnKeysInUse(ownKeys.usable === true);
        // The stored row cannot say WHAT is due; Stripe can. Only worth the
        // call while setup is unfinished.
        if (stored.accountId && !(stored.chargesEnabled && stored.payoutsEnabled)) await refresh();
      } catch {
        if (!cancelled) setStatus({ accountId: null });
      }
    })();
    return () => { cancelled = true; };
  }, [enabled, refresh]);

  // Saved, replaced or removed in the own-keys card above: follow it live.
  useEffect(() => {
    const onChange = (event: Event) => setOwnKeysInUse((event as CustomEvent<{ usable?: boolean }>).detail?.usable === true);
    window.addEventListener(OWN_KEYS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(OWN_KEYS_CHANGED_EVENT, onChange);
  }, []);

  return { status, refresh, refreshing, failed, ownKeysInUse };
}

export default function PayoutsTab({ country }: { plan?: PlanId; country: string | null }) {
  const t = useT(payoutsMessages);
  const tOwn = useT(ownStripeKeysMessages);
  const { locale } = useLocale();
  const online = country !== null && takesOnlinePayments(country);
  const { status, refresh, refreshing, failed, ownKeysInUse } = useConnectStatus(online);
  const [connecting, setConnecting] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [payments, setPayments] = useState<PayoutPaymentRow[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [paymentsError, setPaymentsError] = useState("");
  // Round 5 (G4): "Mark as refunded" on a "Refund owed" row.
  const [markTarget, setMarkTarget] = useState<PayoutPaymentRow | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markError, setMarkError] = useState("");
  const handledReturn = useRef(false);

  const markRefunded = useCallback(async (row: PayoutPaymentRow) => {
    setMarkError("");
    setMarkingId(row.id);
    try {
      const res = await fetch("/api/payouts/manual-refund", {
        method: "POST",
        headers: await authedHeaders(),
        body: JSON.stringify({ paymentId: row.id, action: "mark_refunded" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "");
      setPayments((rows) => rows.map((item) => (item.id === row.id ? { ...item, manualRefundDueMinor: 0 } : item)));
      setMarkTarget(null);
    } catch (err) {
      setMarkError(err instanceof Error && err.message && err.message !== "auth" ? err.message : t("payoutsTab.list.markRefundedFailed"));
      setMarkTarget(null);
    } finally {
      setMarkingId(null);
    }
  }, [t]);

  const connect = useCallback(async () => {
    setError("");
    setConnecting(true);
    try {
      const res = await fetch("/api/stripe/create-connect-account", {
        method: "POST",
        headers: await authedHeaders(),
        body: JSON.stringify({ returnPath: RETURN_PATH, refreshPath: REFRESH_PATH }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.url !== "string") throw new Error(typeof data.error === "string" ? data.error : "");
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error && err.message && err.message !== "auth" ? err.message : t("payoutsTab.error.start"));
      setConnecting(false);
    }
  }, [t]);

  const openDashboard = async () => {
    setError("");
    setOpening(true);
    // Opened synchronously, inside the click, so a popup blocker allows it;
    // pointed at Stripe once the one-time link arrives.
    const tab = window.open("", "_blank");
    try {
      const res = await fetch("/api/stripe/express-dashboard-link", { method: "POST", headers: await authedHeaders(), body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.url !== "string") throw new Error(typeof data.error === "string" ? data.error : "");
      if (tab) {
        tab.opener = null;
        tab.location.href = data.url;
      } else {
        window.location.href = data.url;
      }
    } catch (err) {
      tab?.close();
      setError(err instanceof Error && err.message && err.message !== "auth" ? err.message : t("payoutsTab.error.dashboard"));
    } finally {
      setOpening(false);
    }
  };

  const onRefresh = async () => {
    setError("");
    const ok = await refresh();
    if (!ok) setError(t("payoutsTab.error.status"));
  };

  // Back from Stripe: ?connect=refresh means the link expired, so mint a new
  // one at once; ?connect=return is handled by the live refresh on load.
  useEffect(() => {
    if (!online || handledReturn.current) return;
    handledReturn.current = true;
    const url = new URL(window.location.href);
    const connectParam = url.searchParams.get("connect");
    // Drop ?connect= from the address bar: the dashboard keeps the URL when
    // switching tabs, so leaving it would re-run this (and re-open Stripe)
    // every time the owner came back to Payouts, or on reload.
    if (connectParam) {
      url.searchParams.delete("connect");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
    if (connectParam === "refresh") void connect();
  }, [online, connect]);

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/payouts/payments", { headers: await authedHeaders() });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "");
        setPayments(Array.isArray(data.payments) ? (data.payments as PayoutPaymentRow[]) : []);
      } catch (err) {
        if (!cancelled) setPaymentsError(err instanceof Error && err.message && err.message !== "auth" ? err.message : t("payoutsTab.error.list"));
      } finally {
        if (!cancelled) setPaymentsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [online, t]);

  if (country === null) return null;
  // Outside the Stripe Connect countries: cash only, said once, with help.
  if (!online) return <CountryPaymentsNotice t={t} />;

  return (
    <div className="space-y-6 md:space-y-8">
      {/* r58: the business's own Stripe keys are the main option; Connect stays as the other. */}
      <OwnStripeKeys />
      <div>
        <h2 className="font-playfair text-lg font-bold text-black">{tOwn("ownKeys.connect.title")}</h2>
        <p className="mt-1 text-sm text-neutral-600">{tOwn("ownKeys.connect.body")}</p>
      </div>
      {status === null ? (
        <p role="status" className="text-sm text-gray-600">{t("payoutsTab.loading")}</p>
      ) : (
        <SetupStatusCard
          t={t}
          state={connectStateOf(status)}
          due={requirementCategories(status.requirementsDue)}
          error={error || (failed && !refreshing && status.accountId ? t("payoutsTab.error.status") : "")}
          connecting={connecting}
          refreshing={refreshing}
          opening={opening}
          canOpenDashboard={canOpenExpressDashboard(status)}
          onConnect={() => void connect()}
          onRefresh={() => void onRefresh()}
          onOpenDashboard={() => void openDashboard()}
          ownKeysInUse={ownKeysInUse}
        />
      )}
      <HowYouGetPaid t={t} />
      {markError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{markError}</p>}
      <PaymentsList
        t={t}
        locale={locale}
        payments={payments}
        loading={paymentsLoading}
        error={paymentsError}
        onMarkRefunded={(row) => setMarkTarget(row)}
        markingId={markingId}
      />
      <ConfirmDialog
        open={markTarget !== null}
        title={t("payoutsTab.list.markRefunded")}
        message={markTarget ? t("payoutsTab.list.markRefundedConfirm", { amount: formatMoney(markTarget.manualRefundDueMinor ?? 0, markTarget.currency) }) : ""}
        confirmLabel={t("payoutsTab.list.markRefunded")}
        busy={markingId !== null}
        onConfirm={() => { if (markTarget) void markRefunded(markTarget); }}
        onCancel={() => setMarkTarget(null)}
      />
    </div>
  );
}
