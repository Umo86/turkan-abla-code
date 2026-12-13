// Presentational pieces of the Payouts tab. No fetching, no auth - every value
// arrives as a prop, so they render the same in the dashboard and in a test
// harness. The stateful shell is src/components/PayoutsTab.tsx.

import { AlertCircle, ArrowRight, Banknote, Building2, Check, CheckCircle2, ExternalLink, IdCard, Loader2, Lock, RefreshCw, Store, Undo2 } from "lucide-react";
import type { TFunction } from "@/lib/i18n/t";
import { PaymentsHelp } from "@/components/payments/PaymentMethodsChooser";
import type { Locale } from "@/lib/i18n/config";
import type { payoutsMessages } from "@/lib/i18n/messages/payouts";
import { formatMoney, formatShortDate } from "@/lib/i18n/format";
import {
  currentSetupStep,
  payoutsBlockedByRequirements,
  type ConnectState,
  type PaymentDisplayStatus,
  type RequirementCategory,
} from "@/lib/payouts";

export type PayoutsT = TFunction<typeof payoutsMessages.en>;

const card = "rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-6 md:p-8";
const primaryBtn =
  "inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-black px-5 py-3 text-sm font-bold text-white transition btn-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 sm:w-auto";
const secondaryBtn =
  "inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-5 py-3 text-sm font-bold text-gray-800 transition btn-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 sm:w-auto";

const STATE_TONE: Record<ConnectState, string> = {
  not_started: "border-gray-200 bg-gray-50 text-gray-800",
  details_pending: "border-amber-200 bg-amber-50 text-amber-900",
  verifying: "border-amber-200 bg-amber-50 text-amber-900",
  restricted: "border-red-200 bg-red-50 text-red-800",
  charges_enabled: "border-green-200 bg-green-50 text-green-800",
  payouts_enabled: "border-green-200 bg-green-50 text-green-800",
};

const STEP_KEYS = [
  { title: "payoutsTab.step1.title", body: "payoutsTab.step1.body" },
  { title: "payoutsTab.step2.title", body: "payoutsTab.step2.body" },
  { title: "payoutsTab.step3.title", body: "payoutsTab.step3.body" },
] as const;

const DUE_KEYS: Record<RequirementCategory, `payoutsTab.due.${RequirementCategory}`> = {
  identity: "payoutsTab.due.identity",
  bank: "payoutsTab.due.bank",
  business: "payoutsTab.due.business",
  other: "payoutsTab.due.other",
};

export function SetupStatusCard({
  t,
  state,
  due,
  error,
  connecting,
  refreshing,
  opening,
  canOpenDashboard,
  onConnect,
  onRefresh,
  onOpenDashboard,
  ownKeysInUse = false,
}: {
  t: PayoutsT;
  state: ConnectState;
  due: RequirementCategory[];
  error?: string;
  connecting?: boolean;
  refreshing?: boolean;
  opening?: boolean;
  canOpenDashboard: boolean;
  onConnect: () => void;
  onRefresh: () => void;
  onOpenDashboard: () => void;
  /** r58 (G8): own Stripe keys take card payments, so Connect is not needed. */
  ownKeysInUse?: boolean;
}) {
  // Own keys in use and no Connect account: say so, not "Not set up yet".
  if (ownKeysInUse && state === "not_started") {
    return (
      <section className={card} aria-labelledby="payouts-setup-title">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-accent">
            <Banknote size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="payouts-setup-title" className="font-playfair text-xl font-bold">{t("payoutsTab.setup.title")}</h2>
          </div>
        </div>
        <div role="status" className="mt-5 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-green-900">
          <p className="flex items-center gap-2 font-semibold">
            <CheckCircle2 size={18} aria-hidden="true" />
            {t("payoutsTab.ownKeysInUse.title")}
          </p>
          <p className="mt-1 text-sm">{t("payoutsTab.ownKeysInUse.body")}</p>
        </div>
      </section>
    );
  }
  const step = currentSetupStep(state);
  // Payments on but payouts held back by something the owner must give Stripe.
  const payoutsBlocked = payoutsBlockedByRequirements(state, due);
  const primaryLabel =
    state === "not_started"
      ? t("payoutsTab.cta.connect")
      : state === "restricted" || payoutsBlocked
        ? t("payoutsTab.cta.fix")
        : t("payoutsTab.cta.continue");
  const showPrimary = state === "not_started" || state === "details_pending" || state === "restricted" || payoutsBlocked;
  const showRefresh = state !== "not_started" && state !== "payouts_enabled";

  return (
    <section className={card} aria-labelledby="payouts-setup-title">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black text-accent">
          <Banknote size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="payouts-setup-title" className="font-playfair text-xl font-bold">{t("payoutsTab.setup.title")}</h2>
          <p className="mt-1 text-sm text-gray-600">{t("payoutsTab.setup.subtitle")}</p>
        </div>
      </div>

      <ol aria-label={t("payoutsTab.setup.stepsLabel")} className="mt-6 grid gap-3 md:grid-cols-3">
        {STEP_KEYS.map((keys, index) => {
          const number = index + 1;
          const done = step > number;
          const current = step === number;
          return (
            <li
              key={keys.title}
              aria-current={current ? "step" : undefined}
              className={`flex gap-3 rounded-xl border p-4 ${current ? "border-accent bg-accent/10" : done ? "border-gray-100 bg-white" : "border-gray-100 bg-gray-50"}`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? "bg-black text-accent" : current ? "bg-accent text-black" : "bg-white text-gray-600 border border-gray-200"}`}
                aria-hidden="true"
              >
                {done ? <Check size={16} /> : number}
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-gray-900">{t(keys.title)}</p>
                <p className="mt-0.5 text-sm text-gray-600">{t(keys.body)}</p>
                {(done || current) && (
                  <span className={`mt-2 inline-block rounded px-2 py-0.5 text-xs font-bold ${done ? "bg-gray-100 text-gray-700" : "bg-black text-accent"}`}>
                    {done ? t("payoutsTab.step.done") : t("payoutsTab.step.current")}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <div role="status" className={`mt-5 rounded-xl border px-4 py-3 ${STATE_TONE[state]}`}>
        <p className="flex items-center gap-2 font-semibold">
          {state === "payouts_enabled" || state === "charges_enabled" ? <CheckCircle2 size={18} aria-hidden="true" /> : <AlertCircle size={18} aria-hidden="true" />}
          {t(`payoutsTab.state.${state}.title`)}
        </p>
        <p className="mt-1 text-sm">{payoutsBlocked ? t("payoutsTab.state.charges_enabled.dueBody") : t(`payoutsTab.state.${state}.body`)}</p>
        {(state === "restricted" || payoutsBlocked) && due.length > 0 && (
          <div className="mt-3">
            <p className="text-sm font-semibold">{t("payoutsTab.due.title")}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
              {due.map((category) => <li key={category}>{t(DUE_KEYS[category])}</li>)}
            </ul>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {showPrimary && (
          <button type="button" onClick={onConnect} disabled={connecting} className={primaryBtn}>
            {connecting ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
            {primaryLabel}
          </button>
        )}
        {canOpenDashboard && (
          <button
            type="button"
            onClick={onOpenDashboard}
            disabled={opening}
            className={showPrimary ? secondaryBtn : primaryBtn}
            aria-describedby="payouts-dashboard-hint"
          >
            {opening ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <ExternalLink size={18} aria-hidden="true" />}
            {opening ? t("payoutsTab.cta.opening") : t("payoutsTab.cta.dashboard")}
          </button>
        )}
        {showRefresh && (
          <button type="button" onClick={onRefresh} disabled={refreshing} className={secondaryBtn}>
            {refreshing ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
            {t("payoutsTab.cta.refresh")}
          </button>
        )}
      </div>
      {canOpenDashboard && (
        <p id="payouts-dashboard-hint" className="mt-2 text-xs text-gray-600">{t("payoutsTab.cta.dashboardHint")}</p>
      )}

      {state !== "payouts_enabled" && (
        <div className="mt-6 border-t border-gray-100 pt-5">
          <h3 className="font-semibold text-gray-900">{t("payoutsTab.ask.title")}</h3>
          <ul className="mt-3 space-y-2 text-sm text-gray-700">
            <li className="flex gap-2"><IdCard size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />{t("payoutsTab.ask.id")}</li>
            <li className="flex gap-2"><Banknote size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />{t("payoutsTab.ask.bank")}</li>
            <li className="flex gap-2"><Building2 size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />{t("payoutsTab.ask.business")}</li>
          </ul>
          <p className="mt-3 flex gap-2 rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-700">
            <Lock size={18} className="shrink-0 text-gray-700" aria-hidden="true" />
            {t("payoutsTab.ask.private")}
          </p>
        </div>
      )}
    </section>
  );
}

/** How card payments reach the business. No commission, so no rates to show. */
export function HowYouGetPaid({ t }: { t: PayoutsT }) {
  const steps = [t("payoutsTab.how.step1"), t("payoutsTab.how.step2"), t("payoutsTab.how.step3"), t("payoutsTab.how.step4")];

  return (
    <section className={card} aria-labelledby="payouts-how-title">
      <h2 id="payouts-how-title" className="font-playfair text-xl font-bold">{t("payoutsTab.how.title")}</h2>
      <ol className="mt-4 space-y-3">
        {steps.map((text, index) => (
          <li key={index} className="flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black text-xs font-bold text-accent" aria-hidden="true">{index + 1}</span>
            <p className="pt-0.5 text-sm text-gray-800">{text}</p>
          </li>
        ))}
      </ol>
      <ul className="mt-5 space-y-2 border-t border-gray-100 pt-4 text-sm text-gray-700">
        <li className="flex gap-2"><Check size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />{t("payoutsTab.how.ownLink")}</li>
        <li className="flex gap-2"><Store size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />{t("payoutsTab.how.salon")}</li>
        <li className="flex gap-2"><Undo2 size={18} className="shrink-0 text-accent-ink" aria-hidden="true" />{t("payoutsTab.how.refunds")}</li>
      </ul>
    </section>
  );
}

export interface PayoutPaymentRow {
  id: string;
  createdAt: string | null;
  currency: string;
  kind: string;
  serviceName: string;
  customerFirstName: string;
  status: PaymentDisplayStatus;
  grossMinor: number;
  commissionMinor: number;
  youReceiveMinor: number;
  refundedMinor: number;
  /** Round 5 (G4): a refund the site could not make (own keys gone) - the owner owes it. */
  manualRefundDueMinor?: number;
}

const STATUS_TONE: Record<PaymentDisplayStatus, string> = {
  paid: "bg-green-50 text-green-800 border-green-200",
  refunded: "bg-gray-100 text-gray-800 border-gray-200",
  partially_refunded: "bg-amber-50 text-amber-900 border-amber-200",
  failed: "bg-red-50 text-red-800 border-red-200",
  pending: "bg-gray-50 text-gray-700 border-gray-200",
};

function StatusPill({ t, status }: { t: PayoutsT; status: PaymentDisplayStatus }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded border px-2.5 py-0.5 text-xs font-bold ${STATUS_TONE[status]}`}>
      {t(`payoutsTab.status.${status}`)}
    </span>
  );
}

function bookingLabel(t: PayoutsT, row: PayoutPaymentRow): string {
  const parts = [row.serviceName, row.customerFirstName].filter(Boolean);
  const base = parts.length > 0 ? parts.join(" · ") : t("payoutsTab.list.unknownBooking");
  if (row.kind === "deposit") return `${base} (${t("payoutsTab.list.deposit")})`;
  if (row.kind === "no_show_fee") return `${base} (${t("payoutsTab.list.noShow")})`;
  return base;
}

/** Round 5 (G4): "Mark as refunded" under a "Refund owed" note (owner only - the tab is owner only). */
function MarkRefundedButton({ t, row, onMarkRefunded, busy }: { t: PayoutsT; row: PayoutPaymentRow; onMarkRefunded?: (row: PayoutPaymentRow) => void; busy: boolean }) {
  if (!onMarkRefunded) return null;
  return (
    <button
      type="button"
      onClick={() => onMarkRefunded(row)}
      disabled={busy}
      className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-amber-400 bg-white px-3 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
    >
      {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
      {busy ? t("payoutsTab.list.markRefundedBusy") : t("payoutsTab.list.markRefunded")}
    </button>
  );
}

export function PaymentsList({
  t,
  locale,
  payments,
  loading,
  error,
  onMarkRefunded,
  markingId = null,
}: {
  t: PayoutsT;
  locale: Locale;
  payments: PayoutPaymentRow[];
  loading?: boolean;
  error?: string;
  /** Round 5 (G4): the owner clears a "Refund owed" note after refunding in their Stripe Dashboard. */
  onMarkRefunded?: (row: PayoutPaymentRow) => void;
  /** The payment being marked right now (its button shows "Saving…"). */
  markingId?: string | null;
}) {
  const money = (minor: number, currency: string) => formatMoney(minor, currency);
  const dateOf = (iso: string | null) => (iso ? formatShortDate(locale, new Date(iso)) : "");
  const showCommission = payments.some((row) => row.commissionMinor > 0);

  return (
    <section className={card} aria-labelledby="payouts-list-title">
      <h2 id="payouts-list-title" className="font-playfair text-xl font-bold">{t("payoutsTab.list.title")}</h2>
      <p className="mt-1 text-sm text-gray-600">{t("payoutsTab.list.subtitle")}</p>

      {error ? (
        <div role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      ) : loading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-600"><Loader2 size={16} className="animate-spin" aria-hidden="true" />{t("payoutsTab.list.loading")}</p>
      ) : payments.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-gray-200 bg-gray-50 px-4 py-6 text-center text-sm text-gray-600">{t("payoutsTab.list.empty")}</p>
      ) : (
        <>
          {/* Phones: stacked cards, no horizontal scrolling. The commission
              column only appears for payments taken before 5 Dec 2026 that
              carried one - there is no commission on anything since. */}
          <ul className="mt-4 space-y-3 md:hidden">
            {payments.map((row) => (
              <li key={row.id} className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-gray-900">{bookingLabel(t, row)}</p>
                    <p className="text-xs text-gray-600">{dateOf(row.createdAt)}</p>
                  </div>
                  <StatusPill t={t} status={row.status} />
                </div>
                <dl className={`mt-3 grid gap-2 text-sm ${showCommission ? "grid-cols-3" : "grid-cols-2"}`}>
                  <div>
                    <dt className="text-xs text-gray-600">{t("payoutsTab.list.col.amount")}</dt>
                    <dd className="font-semibold tabular-nums">{money(row.grossMinor, row.currency)}</dd>
                  </div>
                  {showCommission && (
                    <div>
                      <dt className="text-xs text-gray-600">{t("payoutsTab.list.col.commission")}</dt>
                      <dd className="tabular-nums">{money(row.commissionMinor, row.currency)}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-xs text-gray-600">{t("payoutsTab.list.col.receive")}</dt>
                    <dd className="font-bold tabular-nums">{money(row.youReceiveMinor, row.currency)}</dd>
                  </div>
                </dl>
                {row.refundedMinor > 0 && (
                  <p className="mt-2 text-xs text-gray-700">{t("payoutsTab.list.refunded", { amount: money(row.refundedMinor, row.currency) })}</p>
                )}
                {(row.manualRefundDueMinor ?? 0) > 0 && (
                  <div role="note" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                    <p>{t("payoutsTab.list.manualRefundDue", { amount: money(row.manualRefundDueMinor ?? 0, row.currency) })}</p>
                    <MarkRefundedButton t={t} row={row} onMarkRefunded={onMarkRefunded} busy={markingId === row.id} />
                  </div>
                )}
              </li>
            ))}
          </ul>

          {/* Tablet and up: a table. */}
          <div className="mt-4 hidden md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-xs uppercase tracking-wide text-gray-600">
                  <th scope="col" className="py-2 pr-3 font-semibold">{t("payoutsTab.list.col.date")}</th>
                  <th scope="col" className="py-2 pr-3 font-semibold">{t("payoutsTab.list.col.booking")}</th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("payoutsTab.list.col.amount")}</th>
                  {showCommission && <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("payoutsTab.list.col.commission")}</th>}
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("payoutsTab.list.col.receive")}</th>
                  <th scope="col" className="py-2 font-semibold">{t("payoutsTab.list.col.status")}</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((row) => (
                  <tr key={row.id} className="border-b border-gray-50 align-top last:border-0">
                    <td className="whitespace-nowrap py-3 pr-3 text-gray-700">{dateOf(row.createdAt)}</td>
                    <td className="py-3 pr-3 text-gray-900">
                      {bookingLabel(t, row)}
                      {row.refundedMinor > 0 && (
                        <span className="block text-xs text-gray-600">{t("payoutsTab.list.refunded", { amount: money(row.refundedMinor, row.currency) })}</span>
                      )}
                      {(row.manualRefundDueMinor ?? 0) > 0 && (
                        <span role="note" className="mt-1 block rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">
                          {t("payoutsTab.list.manualRefundDue", { amount: money(row.manualRefundDueMinor ?? 0, row.currency) })}
                          <MarkRefundedButton t={t} row={row} onMarkRefunded={onMarkRefunded} busy={markingId === row.id} />
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-3 text-right tabular-nums">{money(row.grossMinor, row.currency)}</td>
                    {showCommission && <td className="whitespace-nowrap py-3 pr-3 text-right tabular-nums text-gray-700">{money(row.commissionMinor, row.currency)}</td>}
                    <td className="whitespace-nowrap py-3 pr-3 text-right font-bold tabular-nums">{money(row.youReceiveMinor, row.currency)}</td>
                    <td className="py-3"><StatusPill t={t} status={row.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * A business outside the Stripe Connect countries (src/lib/markets.ts): its
 * customers pay at the business, so there is nothing to set up here. One
 * short explanation and the "help me set this up" links (WhatsApp / email).
 */
export function CountryPaymentsNotice({ t }: { t: PayoutsT }) {
  return (
    <div className="space-y-4">
      <section className={card} aria-labelledby="payouts-no-card-title" role="note">
        <h2 id="payouts-no-card-title" className="font-playfair text-xl font-bold">{t("payoutsTab.noCard.title")}</h2>
        <p className="mt-2 text-sm text-gray-700">{t("payoutsTab.noCard.body")}</p>
      </section>
      <PaymentsHelp cardAvailable={false} />
    </div>
  );
}

export function PayoutsMovedCard({ t, onOpen }: { t: PayoutsT; onOpen: () => void }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="min-w-0">
        <h3 className="font-playfair text-lg font-bold">{t("payoutsTab.moved.title")}</h3>
        <p className="mt-1 text-sm text-gray-600">{t("payoutsTab.moved.body")}</p>
      </div>
      <button type="button" onClick={onOpen} className={`${primaryBtn} shrink-0`}>
        {t("payoutsTab.moved.cta")} <ArrowRight size={16} aria-hidden="true" />
      </button>
    </section>
  );
}
