"use client";

import { isBlankRequiredText } from "@/lib/businessFields";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import FieldError from "@/components/FieldError";
import { SERVICE_MAX_MINUTES, SERVICE_MIN_MINUTES, minorToPriceInput, priceInputToMinor, serviceDurationProblem, servicePriceProblem } from "@/lib/serviceValidation";
import { ArrowRight, Users } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { serviceCategories } from "@/lib/constants";
import type { DeliveryMode } from "@/lib/commerceTypes";
import { NO_DEPOSIT, depositMinorFor, type DepositType } from "@/lib/deposits";
import { canTakeCashBalance } from "@/lib/plans";
import { useBusinessContext, CatalogueService } from "@/context/BusinessContext";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { catalogueMessages } from "@/lib/i18n/messages/catalogue";
import { takesOnlinePayments, type SupportedCurrency } from "@/lib/markets";
import { formatMoney } from "@/lib/i18n/format";
import { useCategoryLabel } from "@/hooks/useCategoryLabel";

const messages = mergeMessages(commonMessages, catalogueMessages);

const blank = (currency: SupportedCurrency): CatalogueService => ({ id: "", category: "", name: "", durationMinutes: 60, priceMinor: 0, currency, deliveryModes: ["physical"], leadTimeHours: 2, active: true, staffIds: [], deposit: { ...NO_DEPOSIT } });

// `id` is the STORED delivery mode - never translated. `labelKey` is the
// dictionary entry, worded from the owner's point of view (the customer-facing
// short labels live in home.ts).
const deliveryModeOptions: { id: DeliveryMode; labelKey: "service.delivery.physical" | "service.delivery.mobile" | "service.delivery.online" }[] = [
  { id: "physical", labelKey: "service.delivery.physical" },
  { id: "mobile", labelKey: "service.delivery.mobile" },
  { id: "online", labelKey: "service.delivery.online" },
];

export default function ServiceCatalogue({ plan = "free", onGoToStaff }: { plan?: string; onGoToStaff?: () => void }) {
  const { staff, services, setServices, currency, currencySymbol, country, listingLive } = useBusinessContext();
  const cashBalanceAllowed = canTakeCashBalance(plan);
  // Turkey: customers pay at the salon, so there is no online deposit to take.
  const onlinePayments = takesOnlinePayments(country);
  // A deposit is a CARD payment: a cash-only business is shown a short note
  // with the way to turn cards on, instead of a deposit choice it cannot use.
  // null until known (the choice stays visible meanwhile, as before).
  const [cardsAccepted, setCardsAccepted] = useState<boolean | null>(null);
  useEffect(() => {
    if (!onlinePayments) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const res = await fetch("/api/stripe/connect-status", { headers: { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) } });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && typeof data.paymentMethods === "string") setCardsAccepted(data.paymentMethods === "card" || data.paymentMethods === "both");
      } catch {
        /* keep the choice visible */
      }
    })();
    return () => { cancelled = true; };
  }, [onlinePayments]);
  const t = useT(messages);
  const categoryLabel = useCategoryLabel();
  const formRef = useRef<HTMLDivElement>(null);
  const money = (minor: number, code: unknown) => formatMoney(minor, code);
  const startEdit = (service: CatalogueService) => {
    setDraft(service);
    setPriceText(service.priceMinor > 0 ? minorToPriceInput(service.priceMinor) : service.free ? "0" : "");
    setFieldErrors({});
    setSavedNote("");
    setError("");
    // On a phone the form is far above the card: bring it into view.
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("svc-name")?.focus({ preventScroll: true });
    });
  };
  const [draft, setDraft] = useState<CatalogueService>(() => blank(currency));
  // The price as typed, so "" or "-5" is shown back and refused rather than
  // silently turned into 0 (QA H5).
  const [priceText, setPriceText] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ price?: string; duration?: string; name?: string; category?: string }>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // The form clears itself on save and the new card lands below the fold, so
  // without this note a successful add looks like nothing happened.
  const [savedNote, setSavedNote] = useState("");

  const request = async (method: string, body?: CatalogueService) => {
    // Supabase, not Firebase. `auth.currentUser` is always null on this branch,
    // so the old getIdToken() call threw on mount and made the whole Services
    // tab unusable - the same fix already applied to StaffManager/OffersManager.
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error(t("error.signInAgain"));
    const response = await fetch("/api/services", {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok) {
      // Field errors from the server land under their fields.
      if (result.code === "service_invalid" && result.fields && typeof result.fields === "object") setFieldErrors(result.fields);
      // r28: a blank name or category refused by the server (`fields`: key -> "required").
      if (result.code === "invalid_fields" && result.fields && typeof result.fields === "object") {
        const keys = Object.keys(result.fields as Record<string, string>);
        setFieldErrors({ ...(keys.includes("name") ? { name: t("service.error.name") } : {}), ...(keys.includes("category") ? { category: t("service.error.category") } : {}) });
      }
      throw new Error(result.error || t("service.error.saveFailed"));
    }
    return result;
  };

  const toggleDeliveryMode = (mode: DeliveryMode) => setDraft((current) => ({
    ...current,
    deliveryModes: current.deliveryModes.includes(mode)
      ? current.deliveryModes.filter((item) => item !== mode)
      : [...current.deliveryModes, mode],
  }));

  useEffect(() => { void request("GET").then((result) => setServices(result.services || [])).catch((caught) => setError(caught.message)); }, []);

  const save = async () => {
    setError(""); setSavedNote("");
    // Same rules as the server: no silent coercion (QA H5).
    const priceMinor = draft.free ? 0 : priceInputToMinor(priceText);
    const errors: { price?: string; duration?: string; name?: string; category?: string } = {};
    // r28: the name and category are required (the server refuses them blank).
    if (!draft.category.trim()) errors.category = t("service.error.category");
    if (isBlankRequiredText(draft.name, true)) errors.name = t("service.error.name");
    const priceProblem = servicePriceProblem(priceMinor, draft.free === true);
    if (priceProblem === "invalid") errors.price = t("service.error.price");
    if (priceProblem === "zero") errors.price = t("service.error.zeroPrice");
    if (serviceDurationProblem(draft.durationMinutes)) errors.duration = t("service.error.duration", { min: SERVICE_MIN_MINUTES, max: SERVICE_MAX_MINUTES });
    setFieldErrors(errors);
    if (errors.price || errors.duration || errors.name || errors.category) {
      document.getElementById(errors.category ? "svc-category" : errors.name ? "svc-name" : errors.duration ? "svc-duration" : "svc-price")?.focus();
      return;
    }
    setSaving(true);
    try {
      const result = await request(draft.id ? "PATCH" : "POST", { ...draft, priceMinor, free: draft.free === true });
      setServices((current) => draft.id ? current.map((item) => item.id === draft.id ? result.service : item) : [...current, result.service]);
      setSavedNote(t(draft.id ? "service.saved.updated" : listingLive ? "service.saved.added" : "service.saved.addedNotLive", { name: draft.name }));
      setDraft(blank(currency));
      setPriceText("");
      window.setTimeout(() => setSavedNote(""), 5000);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t("service.error.saveFailed")); }
    finally { setSaving(false); }
  };

  const toggleActive = async (service: CatalogueService) => {
    try {
      const result = await request("PATCH", { ...service, active: !service.active });
      setServices((current) => current.map((item) => item.id === service.id ? result.service : item));
    } catch (caught) { setError(caught instanceof Error ? caught.message : t("service.error.updateFailed")); }
  };

  const toggleStaff = (staffId: string) => setDraft((current) => ({ ...current, staffIds: current.staffIds.includes(staffId) ? current.staffIds.filter((id) => id !== staffId) : [...current.staffIds, staffId] }));
  const staffNames = (ids: string[]) => staff.filter((member) => ids.includes(String(member.id))).map((member) => member.name);
  // The stored modes are English enum values; only the label is translated.
  // An unrecognised mode is dropped rather than printed raw.
  const deliveryLabels = (modes: string[]) =>
    modes.map((mode) => deliveryModeOptions.find((option) => option.id === mode)?.labelKey).map((key) => (key ? t(key) : "")).filter(Boolean).join(", ");

  return (
    <section className="space-y-6">
      <div ref={formRef} className="scroll-mt-24 rounded-3xl bg-white p-4 shadow-sm sm:p-6 md:p-8">
        <h2 className="font-playfair text-2xl font-bold">{t("service.title")}</h2>
        <p className="mt-1 text-sm text-gray-500">{t("service.intro")}</p>
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {savedNote && <p role="status" className="mt-4 rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-700">{savedNote}</p>}

        <div className="mt-6 grid items-start gap-4 md:grid-cols-5">
          <div>
            <label htmlFor="svc-category" className="mb-1.5 block text-sm font-semibold text-gray-700">{t("service.field.category")}</label>
            {/* A fixed list, not free text: customers pick their interests from
                this same list, and the matcher compares the two strings exactly.
                A typo'd category would silently exclude the service from every
                recommendation. */}
            <select id="svc-category" aria-required="true" aria-invalid={fieldErrors.category ? true : undefined} value={draft.category} onChange={(event) => { setDraft({ ...draft, category: event.target.value }); setFieldErrors((c) => ({ ...c, category: undefined })); }} className="control">
              <option value="">{t("service.field.categoryPlaceholder")}</option>
              {serviceCategories.map((category) => <option key={category} value={category}>{categoryLabel(category)}</option>)}
            </select>
            <FieldError message={fieldErrors.category} />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="svc-name" className="mb-1.5 block text-sm font-semibold text-gray-700">{t("service.field.name")}</label>
            <input id="svc-name" aria-required="true" aria-invalid={fieldErrors.name ? true : undefined} placeholder={t("service.field.namePlaceholder")} value={draft.name} onChange={(event) => { setDraft({ ...draft, name: event.target.value }); setFieldErrors((c) => ({ ...c, name: undefined })); }} className="control" />
            <FieldError message={fieldErrors.name} />
          </div>
          <div>
            <label htmlFor="svc-duration" className="mb-1.5 block text-sm font-semibold text-gray-700">{t("service.field.duration")}</label>
            <input id="svc-duration" type="number" inputMode="numeric" min={SERVICE_MIN_MINUTES} max={SERVICE_MAX_MINUTES} step="5" value={Number.isFinite(draft.durationMinutes) ? draft.durationMinutes : ""} aria-invalid={fieldErrors.duration ? true : undefined} onChange={(event) => { setDraft({ ...draft, durationMinutes: event.target.value === "" ? Number.NaN : Number(event.target.value) }); setFieldErrors((c) => ({ ...c, duration: undefined })); }} className="control" />
            <FieldError message={fieldErrors.duration} />
          </div>
          <div>
            <label htmlFor="svc-price" className="mb-1.5 block text-sm font-semibold text-gray-700">{t("service.field.price", { symbol: currencySymbol })}</label>
            <input id="svc-price" type="text" inputMode="decimal" placeholder="0.00" disabled={draft.free === true} value={draft.free ? "0" : priceText} aria-invalid={fieldErrors.price ? true : undefined} onChange={(event) => { setPriceText(event.target.value); setFieldErrors((c) => ({ ...c, price: undefined })); }} className="control disabled:bg-gray-100" />
            <label className="mt-2 flex min-h-11 items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={draft.free === true} onChange={(event) => { setDraft({ ...draft, free: event.target.checked }); setFieldErrors((c) => ({ ...c, price: undefined })); }} className="h-5 w-5 rounded text-accent-ink focus:ring-accent" />
              {t("service.field.free")}
            </label>
            <FieldError message={fieldErrors.price} />
          </div>
        </div>

        {/* Onboarding no longer sets these, so the catalogue has to. Without the
            picker every service was silently created as physical/24h, which
            would have made a mobile-only business unbookable at the customer's
            address. */}
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div>
            <p id="svc-delivery-label" className="mb-1.5 block text-sm font-semibold text-gray-700">{t("service.delivery.question")}</p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="svc-delivery-label">
              {deliveryModeOptions.map((mode) => {
                const selected = draft.deliveryModes.includes(mode.id);
                return (
                  <button key={mode.id} type="button" aria-pressed={selected} onClick={() => toggleDeliveryMode(mode.id)} className={`min-h-11 rounded border px-4 py-2 text-sm font-semibold transition ${selected ? "border-black bg-black text-white" : "border-gray-200 text-gray-700 hover:border-gray-400"}`}>
                    {t(mode.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="md:max-w-[14rem]">
            <label htmlFor="svc-lead-time" className="mb-1.5 block text-sm font-semibold text-gray-700">{t("service.field.leadTime")}</label>
            <input id="svc-lead-time" type="number" min="0" max="2160" value={draft.leadTimeHours} onChange={(event) => setDraft({ ...draft, leadTimeHours: Number(event.target.value) })} className="control" />
            <p className="mt-1.5 text-xs text-gray-500">{t("service.field.leadTimeHint")}</p>
          </div>
        </div>

        <div className="mt-5">
          <p id="svc-staff-label" className="mb-1.5 block text-sm font-semibold text-gray-700">{draft.staffIds.length > 0 ? t("service.staff.assignCount", { count: draft.staffIds.length }) : t("service.staff.assign")}</p>
          {staff.length === 0 ? (
            <button
              type="button"
              onClick={onGoToStaff}
              className="flex items-center gap-2 rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm font-semibold text-accent-ink transition btn-hover"
            >
              <Users size={16} /> {t("service.staff.none")} <ArrowRight size={14} />
            </button>
          ) : (
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="svc-staff-label">
              {staff.map((member) => {
                const id = String(member.id);
                const selected = draft.staffIds.includes(id);
                return (
                  <button key={id} type="button" aria-pressed={selected} onClick={() => toggleStaff(id)} className={`min-h-11 rounded border px-4 py-2 text-sm font-semibold transition ${selected ? "border-black bg-black text-white" : "border-gray-200 text-gray-700 hover:border-gray-400"}`}>
                    {member.name}
                  </button>
                );
              })}
            </div>
          )}
          <p className="mt-1.5 text-xs text-gray-500">{t("service.staff.anyHint")}</p>
        </div>

        {/* Deposit: an optional card deposit taken at booking, the balance
            settled in person. Only meaningful for a business that can take
            card payments (Stripe Connect); it is stored regardless and simply
            not offered to customers until payouts are connected. */}
        {onlinePayments && cardsAccepted === false && draft.deposit.type === "none" && (
          <p className="mt-5 rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-600">
            {t("service.deposit.needsCards")}{" "}
            <Link href="/dashboard?tab=payouts" className="font-semibold text-accent-ink underline">{t("service.deposit.needsCardsLink")}</Link>
          </p>
        )}
        {onlinePayments && (cardsAccepted !== false || draft.deposit.type !== "none") && (
        <div className="mt-5 rounded-2xl border border-gray-200 bg-gray-50 p-4">
          <label htmlFor="svc-deposit" className="mb-1.5 block text-sm font-semibold text-gray-700">{t("service.deposit.label")}</label>
          <div className="flex flex-wrap items-center gap-3">
            <select
              id="svc-deposit"
              value={draft.deposit.type}
              onChange={(event) => {
                const type = event.target.value as DepositType;
                setDraft((current) => ({ ...current, deposit: { ...current.deposit, type } }));
              }}
              className="control max-w-[12rem]"
            >
              <option value="none">{t("service.deposit.none")}</option>
              <option value="percent">{t("service.deposit.percent")}</option>
              <option value="fixed">{t("service.deposit.fixed")}</option>
            </select>
            {draft.deposit.type === "percent" && (
              <div className="flex items-center gap-1.5">
                <input
                  type="number" min="1" max="100"
                  aria-label={t("service.deposit.percent")}
                  value={draft.deposit.percent || ""}
                  onChange={(event) => setDraft((current) => ({ ...current, deposit: { ...current.deposit, percent: Number(event.target.value) } }))}
                  className="control w-24"
                />
                <span className="text-sm text-gray-600">%</span>
              </div>
            )}
            {draft.deposit.type === "fixed" && (
              <div className="flex items-center gap-1.5">
                <span className="text-sm text-gray-600">{currencySymbol}</span>
                <input
                  type="number" min="0" step="0.01"
                  aria-label={t("service.deposit.fixed")}
                  value={draft.deposit.amountMinor ? draft.deposit.amountMinor / 100 : ""}
                  onChange={(event) => setDraft((current) => ({ ...current, deposit: { ...current.deposit, amountMinor: Math.round(Number(event.target.value) * 100) } }))}
                  className="control w-28"
                />
              </div>
            )}
            {draft.deposit.type !== "none" && draft.priceMinor > 0 && (
              <span className="text-xs text-gray-500">
                {t("service.deposit.preview", {
                  deposit: money(depositMinorFor(draft.deposit, draft.priceMinor), currency),
                  balance: money(draft.priceMinor - depositMinorFor(draft.deposit, draft.priceMinor), currency),
                })}
              </span>
            )}
          </div>
          {draft.deposit.type !== "none" && (
            <label className={`mt-3 flex items-start gap-2.5 text-sm ${cashBalanceAllowed ? "text-gray-700" : "text-gray-500"}`}>
              <input
                type="checkbox"
                disabled={!cashBalanceAllowed}
                checked={draft.deposit.allowCashBalance && cashBalanceAllowed}
                onChange={(event) => setDraft((current) => ({ ...current, deposit: { ...current.deposit, allowCashBalance: event.target.checked } }))}
                className="mt-0.5 h-4 w-4 accent-black"
              />
              <span>
                {t("service.deposit.cashBalance")}
                {!cashBalanceAllowed && <>{" "}<span className="font-semibold text-accent-ink">{t("service.deposit.cashBalanceLocked")}</span></>}
              </span>
            </label>
          )}
        </div>
        )}

        {/* The save button sits UNDER every field, so delivery, notice,
            staff and deposit are set before the service is added. */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button type="button" disabled={saving || !draft.category || !draft.name || draft.deliveryModes.length === 0} onClick={() => void save()} className="min-h-11 w-full rounded-xl bg-black px-6 py-3 font-bold text-white disabled:opacity-50 sm:w-auto btn-hover">{t(draft.id ? "service.action.update" : "service.action.add")}</button>
          {draft.id && (
            <button type="button" onClick={() => { setDraft(blank(currency)); setPriceText(""); setFieldErrors({}); setError(""); }} className="min-h-11 w-full rounded-xl border border-gray-300 px-6 py-3 font-bold text-gray-700 sm:w-auto btn-hover">{t("action.cancel")}</button>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {services.map((service) => {
          const assigned = staffNames(service.staffIds || []);
          return (
            <article key={service.id} className="rounded-2xl border bg-white p-4 sm:p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold tracking-wide text-gray-500">{categoryLabel(service.category)}</p>
                  <h3 className="mt-1 font-bold">{service.name}</h3>
                  <p className="mt-2 text-sm text-gray-600">{t("service.card.minutes", { count: service.durationMinutes })} · {money(service.priceMinor, service.currency)} · {deliveryLabels(service.deliveryModes)}</p>
                  <p className="mt-2 text-xs text-gray-500">{assigned.length > 0 ? t("service.card.staff", { names: assigned.join(", ") }) : t("service.card.anyStaff")}</p>
                  {onlinePayments && service.deposit?.type !== "none" && service.priceMinor > 0 && (
                    <p className="mt-1 text-xs font-semibold text-accent-ink">
                      {t("service.card.deposit", { amount: money(depositMinorFor(service.deposit, service.priceMinor), service.currency) })}
                    </p>
                  )}
                </div>
                <span className={`rounded px-3 py-1 text-xs font-bold ${service.active ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-600"}`}>{t(service.active ? "service.card.active" : "service.card.inactive")}</span>
              </div>
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => startEdit(service)} className="min-h-11 rounded-lg border px-3 py-2 text-sm font-bold btn-hover">{t("action.edit")}</button>
                <button type="button" onClick={() => void toggleActive(service)} className="min-h-11 rounded-lg border px-3 py-2 text-sm font-bold btn-hover">{t(service.active ? "service.action.deactivate" : "service.action.activate")}</button>
              </div>
            </article>
          );
        })}
        {services.length === 0 && (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center md:col-span-2">
            <h3 className="font-playfair text-lg font-bold">{t("service.empty.title")}</h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-gray-500">{t("service.empty.body")}</p>
          </div>
        )}
      </div>
    </section>
  );
}
