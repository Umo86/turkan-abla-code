"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, KeyRound, Loader2, PhoneCall } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useLocale, useT } from "@/context/LocaleContext";
import { ownStripeKeysMessages } from "@/lib/i18n/messages/ownStripeKeys";
import { formatLongDate } from "@/lib/i18n/format";
import ConfirmDialog from "@/components/ConfirmDialog";
import { ownKeysChargesLabelKey } from "@/lib/ownKeysChargesLabel";

/**
 * r58: the business's OWN Stripe keys - the main way to take card payments
 * (Stripe Connect stays below as the other option). Also the £9 "We set up
 * Stripe for you" banner.
 *
 * The secret key is only ever typed here and sent once to the server; the
 * field is cleared after every attempt and is never filled from the server
 * (which never returns it). Only last 4, mode, account and status come back.
 */

type Mode = "live" | "test";

interface Status {
  connected: boolean;
  featureOn: boolean;
  mode: Mode | null;
  keyKind: "secret" | "restricted" | null;
  last4: string | null;
  accountId: string | null;
  accountName: string | null;
  chargesEnabled: boolean;
  webhookOk: boolean;
  modeMismatch: boolean;
  /** The saved key cannot be read on this server: the owner pastes the keys again. */
  needsReentry?: boolean;
  /** Saved keys really take card payments here right now. */
  usable?: boolean;
  /** Migration 0069 is in; false = "available soon". */
  available?: boolean;
  siteMode: Mode;
}

/** Tells the Connect card below (PayoutsTab) when own keys start or stop being used. */
export const OWN_KEYS_CHANGED_EVENT = "own-stripe-keys-changed";

interface Permission {
  resource: string;
  access: "Read" | "Write";
}

interface SetupService {
  offer: boolean;
  requestedAt: string | null;
}

const BTN_PRIMARY =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[4px] bg-black px-5 py-3 text-sm font-bold text-white transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2BE71] focus-visible:ring-offset-2 disabled:opacity-60";
const BTN_SECONDARY =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[4px] border border-black bg-white px-5 py-3 text-sm font-bold text-black transition hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2BE71] focus-visible:ring-offset-2 disabled:opacity-60";
const BTN_GOLD =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[4px] bg-[#F2BE71] px-5 py-3 text-sm font-bold text-black transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 disabled:opacity-60";

async function headers(): Promise<Record<string, string>> {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error("auth");
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) };
}

type T = ReturnType<typeof useT<typeof ownStripeKeysMessages.en>>;

function errorText(t: T, code: unknown, permission: unknown, siteMode: Mode = "live"): string {
  const base = `ownKeys.error.${String(code || "failed")}`;
  // A test site names the test prefixes (rk_test_ / pk_test_), like its hints.
  const testKey = `${base}.test` as keyof typeof ownStripeKeysMessages.en;
  if (siteMode === "test" && testKey in ownStripeKeysMessages.en) return t(testKey as never);
  const key = base as keyof typeof ownStripeKeysMessages.en;
  if (!(key in ownStripeKeysMessages.en)) return t("ownKeys.error.failed");
  if (key === "ownKeys.error.missing_permission") return t(key, { permission: typeof permission === "string" && permission ? permission : "?" });
  return t(key as never);
}

function SetupServiceBanner({ t, service, onStart, starting, error }: { t: T; service: SetupService; onStart: () => void; starting: boolean; error: string }) {
  const { locale } = useLocale();
  if (service.requestedAt) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-[8px] border border-[#F2BE71] bg-[#FFF8EC] p-4 text-sm text-black">
        <PhoneCall size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>{t("setupService.requested", { date: formatLongDate(locale, new Date(service.requestedAt)) })}</p>
      </div>
    );
  }
  if (!service.offer) return null;
  return (
    <div className="flex flex-col gap-3 rounded-[8px] border border-[#F2BE71] bg-[#FFF8EC] p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-playfair text-lg font-bold text-black">{t("setupService.title")}</p>
        <p className="mt-1 text-sm text-neutral-700">{t("setupService.body")}</p>
        <p className="mt-1 text-xs text-neutral-600">{t("setupService.note")}</p>
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      </div>
      <button type="button" onClick={onStart} disabled={starting} className={`${BTN_GOLD} w-full shrink-0 sm:w-auto`}>
        {starting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <PhoneCall size={16} aria-hidden="true" />}
        {starting ? t("setupService.starting") : t("setupService.cta")}
      </button>
    </div>
  );
}

export default function OwnStripeKeys() {
  const t = useT(ownStripeKeysMessages);
  const [status, setStatus] = useState<Status | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [service, setService] = useState<SetupService>({ offer: false, requestedAt: null });
  const [loadError, setLoadError] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [publishableKey, setPublishableKey] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [serviceError, setServiceError] = useState("");
  const handledReturn = useRef(false);

  const apply = useCallback((data: Record<string, unknown>) => {
    if (data.status && typeof data.status === "object") {
      const next = data.status as Status;
      setStatus(next);
      window.dispatchEvent(new CustomEvent(OWN_KEYS_CHANGED_EVENT, { detail: { usable: next.usable === true } }));
    }
    if (Array.isArray(data.permissions)) setPermissions(data.permissions as Permission[]);
    if (data.setupService && typeof data.setupService === "object") {
      const s = data.setupService as Record<string, unknown>;
      setService({ offer: s.offer === true, requestedAt: typeof s.requestedAt === "string" ? s.requestedAt : null });
    }
  }, []);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const res = await fetch("/api/stripe/own-keys", { headers: await headers() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error("load");
      apply(data);
    } catch {
      setLoadError(t("ownKeys.loadFailed"));
    }
  }, [apply, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // Back from the £9 Checkout: ?setup=paid / ?setup=cancelled.
  useEffect(() => {
    if (handledReturn.current) return;
    handledReturn.current = true;
    const url = new URL(window.location.href);
    const setup = url.searchParams.get("setup");
    if (!setup) return;
    url.searchParams.delete("setup");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    if (setup === "paid") setNotice(t("setupService.paid"));
    if (setup === "cancelled") setNotice(t("setupService.cancelled"));
  }, [t]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError("");
    setNotice("");
    setSaving(true);
    try {
      const res = await fetch("/api/stripe/own-keys", {
        method: "POST",
        headers: await headers(),
        body: JSON.stringify({ secretKey: secretKey.trim(), publishableKey: publishableKey.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(errorText(t, data.code, data.permission, status?.siteMode));
        return;
      }
      apply(data);
      setReplacing(false);
      setPublishableKey("");
      setNotice(t("ownKeys.saved"));
    } catch (error) {
      setFormError(error instanceof Error && error.message === "auth" ? t("ownKeys.error.auth") : t("ownKeys.error.stripe_unreachable"));
    } finally {
      // Never kept in the page after an attempt, success or not.
      setSecretKey("");
      setShowSecret(false);
      setSaving(false);
    }
  };

  const remove = async () => {
    setRemoving(true);
    setNotice("");
    try {
      const res = await fetch("/api/stripe/own-keys", { method: "DELETE", headers: await headers() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.code === "too_many_requests" || data.code === "forbidden" ? errorText(t, data.code, null) : "remove");
      apply(data);
      setNotice(t("ownKeys.removed"));
    } catch (error) {
      setFormError(error instanceof Error && error.message !== "remove" && error.message !== "auth" ? error.message : t("ownKeys.removeFailed"));
    } finally {
      setRemoving(false);
      setConfirmRemove(false);
    }
  };

  const startSetup = async () => {
    setServiceError("");
    setStarting(true);
    try {
      const res = await fetch("/api/stripe/setup-service", { method: "POST", headers: await headers(), body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.url !== "string") {
        const key = `setupService.error.${String(data.code || "")}` as keyof typeof ownStripeKeysMessages.en;
        throw new Error(key in ownStripeKeysMessages.en ? t(key as never) : t("setupService.error"));
      }
      window.location.href = data.url;
    } catch (error) {
      setServiceError(error instanceof Error && error.message ? error.message : t("setupService.error"));
      setStarting(false);
    }
  };

  if (loadError) return <p role="alert" className="rounded-[8px] border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</p>;
  if (!status) return <p role="status" className="text-sm text-neutral-600">{t("ownKeys.loading")}</p>;

  const test = status.siteMode === "test";
  const available = status.available !== false;
  // Keys this server cannot read are asked for again straight away.
  const showForm = available && status.featureOn && (!status.connected || replacing || status.needsReentry === true);

  return (
    <section aria-labelledby="own-keys-title" className="rounded-[8px] border border-neutral-200 bg-white p-5 shadow-sm md:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-[#F2BE71]">
          <KeyRound size={20} aria-hidden="true" />
        </span>
        <h2 id="own-keys-title" className="font-playfair text-xl font-bold text-black">{t("ownKeys.title")}</h2>
        <span className="rounded-[4px] bg-[#F2BE71] px-2 py-0.5 text-xs font-bold text-black">{t("ownKeys.badge")}</span>
      </div>
      <p className="mt-2 text-sm text-neutral-700">{t("ownKeys.subtitle")}</p>

      {notice && <p role="status" className="mt-4 rounded-[8px] border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</p>}

      {!available && <p role="status" className="mt-4 rounded-[8px] bg-neutral-50 p-3 text-sm text-neutral-700">{t("ownKeys.availableSoon")}</p>}

      {available && !status.featureOn && <p className="mt-4 rounded-[8px] bg-neutral-50 p-3 text-sm text-neutral-700">{t("ownKeys.featureOff")}</p>}

      {available && status.featureOn && !status.connected && (
        <div className="mt-4">
          <SetupServiceBanner t={t} service={service} onStart={() => void startSetup()} starting={starting} error={serviceError} />
        </div>
      )}

      {available && status.connected && (
        <div className="mt-4 rounded-[8px] border border-neutral-200 p-4">
          <p className="flex items-center gap-2 font-bold text-black">
            <CheckCircle2 size={18} className="text-green-700" aria-hidden="true" /> {t("ownKeys.status.title")}
          </p>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div><dt className="text-neutral-500">{t("ownKeys.status.account")}</dt><dd className="font-medium">{status.accountName || status.accountId || "-"}</dd></div>
            <div><dt className="text-neutral-500">{t("ownKeys.status.mode")}</dt><dd className="font-medium">{status.mode === "live" ? t("ownKeys.status.live") : t("ownKeys.status.test")}</dd></div>
            <div>
              <dt className="text-neutral-500">{t("ownKeys.status.key")}</dt>
              <dd className="font-medium">{t("ownKeys.status.keyEnding", { kind: status.keyKind === "secret" ? t("ownKeys.status.secret") : t("ownKeys.status.restricted"), last4: status.last4 || "????" })}</dd>
            </div>
            <div><dt className="text-neutral-500">{t("ownKeys.status.webhook")}</dt><dd className="font-medium">{status.webhookOk ? t("ownKeys.status.webhookOk") : t("ownKeys.status.webhookMissing")}</dd></div>
            <div className="sm:col-span-2"><dt className="text-neutral-500">{t("ownKeys.status.charges")}</dt><dd className="font-medium">{t(ownKeysChargesLabelKey(status))}</dd></div>
          </dl>
          {status.needsReentry && <p role="alert" className="mt-3 rounded-[4px] border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{t("ownKeys.status.needsReentry")}</p>}
          {status.modeMismatch && <p className="mt-3 text-sm text-amber-800">{t("ownKeys.status.modeMismatch")}</p>}
          {/* Round 6 (H4): only keys that really take payments here replace Stripe Connect. */}
          {status.usable === true && <p className="mt-3 text-xs text-neutral-600">{t("ownKeys.status.precedence")}</p>}
          {/* The key check relies on Stripe answering a probe; a real payment is the only full proof. */}
          <p className="mt-2 rounded-[4px] border border-[#F2BE71] bg-[#FFF8EC] p-3 text-xs text-black">{t("ownKeys.status.testTip")}</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            {status.featureOn && !status.needsReentry && (
              <button type="button" className={BTN_SECONDARY} onClick={() => { setReplacing((value) => !value); setFormError(""); }}>
                {replacing ? t("ownKeys.cancelReplace") : t("ownKeys.replace")}
              </button>
            )}
            <button type="button" className={BTN_SECONDARY} onClick={() => setConfirmRemove(true)}>{t("ownKeys.remove")}</button>
          </div>
        </div>
      )}

      {showForm && (
        <form onSubmit={(event) => void save(event)} className="mt-5 space-y-5" autoComplete="off">
          <p className="sr-only">{t("ownKeys.stepsLabel")}</p>
          <div>
            <p className="font-bold text-black">{t("ownKeys.step1.title")}</p>
            <p className="mt-1 text-sm text-neutral-700">{t("ownKeys.step1.body")}</p>
            <ul className="mt-2 grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
              {permissions.map((permission) => (
                <li key={permission.resource} className="flex justify-between gap-3 rounded-[4px] bg-neutral-50 px-3 py-2">
                  <span className="font-medium">{permission.resource}</span>
                  <span className="text-neutral-600">{permission.access === "Write" ? t("ownKeys.perm.write") : t("ownKeys.perm.read")}</span>
                </li>
              ))}
            </ul>
            <a
              href={test ? "https://dashboard.stripe.com/test/apikeys" : "https://dashboard.stripe.com/apikeys"}
              target="_blank"
              rel="noopener noreferrer"
              className={`${BTN_SECONDARY} mt-3 w-full sm:w-auto`}
            >
              {t("ownKeys.step1.link")} <ExternalLink size={16} aria-hidden="true" />
            </a>
          </div>

          <div>
            <p className="font-bold text-black">{t("ownKeys.step2.title")}</p>
            <label htmlFor="own-secret-key" className="mt-3 block text-sm font-medium text-black">{t("ownKeys.secret.label")}</label>
            <div className="mt-1 flex gap-2">
              <input
                id="own-secret-key"
                name="own-secret-key"
                type={showSecret ? "text" : "password"}
                value={secretKey}
                onChange={(event) => setSecretKey(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                inputMode="text"
                placeholder={test ? "rk_test_…" : "rk_live_…"}
                className="min-h-[44px] w-full rounded-[4px] border border-neutral-300 px-3 font-mono text-sm focus:border-black focus:outline-none focus:ring-2 focus:ring-[#F2BE71]"
                aria-describedby="own-secret-key-hint"
              />
              <button type="button" className={`${BTN_SECONDARY} shrink-0 px-3`} onClick={() => setShowSecret((value) => !value)} aria-controls="own-secret-key">
                {showSecret ? t("ownKeys.hide") : t("ownKeys.show")}
              </button>
            </div>
            <p id="own-secret-key-hint" className="mt-1 text-xs text-neutral-600">{test ? t("ownKeys.secret.hintTest") : t("ownKeys.secret.hint")}</p>

            <label htmlFor="own-publishable-key" className="mt-4 block text-sm font-medium text-black">{t("ownKeys.publishable.label")}</label>
            <input
              id="own-publishable-key"
              name="own-publishable-key"
              type="text"
              value={publishableKey}
              onChange={(event) => setPublishableKey(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              placeholder={test ? "pk_test_…" : "pk_live_…"}
              className="mt-1 min-h-[44px] w-full rounded-[4px] border border-neutral-300 px-3 font-mono text-sm focus:border-black focus:outline-none focus:ring-2 focus:ring-[#F2BE71]"
              aria-describedby="own-publishable-key-hint"
            />
            <p id="own-publishable-key-hint" className="mt-1 text-xs text-neutral-600">{test ? t("ownKeys.publishable.hintTest") : t("ownKeys.publishable.hint")}</p>
          </div>

          <div>
            <p className="font-bold text-black">{t("ownKeys.step3.title")}</p>
            {formError && <p role="alert" className="mt-2 rounded-[8px] border border-red-200 bg-red-50 p-3 text-sm text-red-700">{formError}</p>}
            <button type="submit" disabled={saving || !secretKey.trim() || !publishableKey.trim()} className={`${BTN_PRIMARY} mt-3 w-full sm:w-auto`}>
              {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {saving ? t("ownKeys.saving") : t("ownKeys.save")}
            </button>
          </div>

          {/* Keys refused: the £9 help is offered again right where it is needed. */}
          {formError && !status.connected && (
            <SetupServiceBanner t={t} service={service} onStart={() => void startSetup()} starting={starting} error={serviceError} />
          )}
        </form>
      )}

      <ConfirmDialog
        open={confirmRemove}
        title={t("ownKeys.remove.title")}
        message={t("ownKeys.remove.message")}
        confirmLabel={t("ownKeys.remove.confirm")}
        cancelLabel={t("ownKeys.remove.cancel")}
        busy={removing}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmRemove(false)}
      />
    </section>
  );
}
