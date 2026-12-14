"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import InlineCelebration from "@/components/delight/InlineCelebration";
import { profilesMessages } from "@/lib/i18n/messages/profiles";
import Link from "next/link";
import { ArrowRight, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { useBusinessContext } from "@/context/BusinessContext";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { homeMessages, categoryLabelKey } from "@/lib/i18n/messages/home";
import { businessAuthMessages, dayLabelKey } from "@/lib/i18n/messages/businessAuth";
import { businessOnboardingMessages } from "@/lib/i18n/messages/businessOnboarding";
import { businessChecklistMessages, type BusinessChecklistKey } from "@/lib/i18n/messages/businessChecklist";
import { describeChecklist, goLiveReadiness, type ChecklistInput, type ChecklistItem, type ChecklistItemId } from "@/lib/setupChecklist";
import { setupView } from "@/lib/setupView";
import { businessOverviewMessages } from "@/lib/i18n/messages/businessOverview";
import { pricingModelFor } from "@/lib/pricingModel";
import { PAID_PLAN_TRIAL_MONTHS, planName } from "@/lib/plans";
import { defaultOpeningHours, WEEK_DAYS, type OpeningDay } from "@/lib/businessFields";
import { travelRadiusOptions } from "@/lib/businessOnboarding";
import {
  SetupBusinessDetails,
  SetupExtras,
  SetupHeardAbout,
  SetupHours,
  SetupInsurancePolicies,
  SetupLicence,
  SetupMarketing,
  SetupPhotoDescription,
  SetupWhere,
  saveSection,
  type ChecklistT,
  type DetailsValues,
} from "./SetupForms";
import { EMPTY_WHERE, type WhereDraft, type WizardT } from "./wizardTypes";

const messages = mergeMessages(mergeMessages(mergeMessages(commonMessages, homeMessages), businessAuthMessages), mergeMessages(businessOnboardingMessages, businessChecklistMessages));

interface SetupResponse {
  listingStatus: string;
  trustState: string;
  publiclyVisible: boolean;
  /** Why the public site hides it (publicHiddenReason): "test" = test-listing rule. */
  hiddenReason?: "test" | "draft" | null;
  wentLiveAt: number | null;
  dismissed: string[];
  pageHref: string;
  checklistInput: Omit<ChecklistInput, "staffCount" | "discountCount" | "giftCardCount">;
  values: {
    photo: { description: string; headerImage: string; hasLogo: boolean };
    details: DetailsValues;
    insurance: { insuranceConfirmed: boolean; insuranceExpiresOn: string; cancellationPreset: string; cancellationText: string };
    licence: { authorityName: string; licenceNumber: string; prescriberName: string; prescriberRegistration: string; categories: string[]; needsPrescriber: boolean; reviewedAt: number | null };
    extras: { instagram: string; website: string; languages: string[]; accessibility: string[]; paymentMethods: string[] };
    heard: { heardAbout: string };
  };
}

const WELCOME_SEEN_KEY = "ta_business_welcome_seen";

/** Items opened in place, with a short form. The rest go to their dashboard tab. */
const INLINE: ReadonlySet<ChecklistItemId> = new Set(["hours", "where", "photo", "details", "insurance", "licence", "extras", "marketing", "heard"]);
const TABS: Partial<Record<ChecklistItemId, string>> = { services: "services", payouts: "payouts", team: "staff", discounts: "discounts", giftcards: "products", plan: "settings" };

/**
 * The first card on the dashboard: what is still needed to go live, what is
 * needed to take online payments, and what is optional - with short forms in
 * place of the whole profile editor, a visible "Saved", and the "Go live"
 * button (POST /api/account/go-live re-checks everything on the server).
 * Replaces the old full-screen "Get started" gate.
 */
export default function SetupChecklist({ onNavigate, ownerName, onReady }: { onNavigate: (tab: string) => void; ownerName: string; onReady?: (info: { showsPayouts: boolean }) => void }) {
  const tAll = useT(messages);
  const tp = useT(profilesMessages);
  const to = useT(businessOverviewMessages);
  const t = tAll as unknown as ChecklistT;
  const tw = tAll as unknown as WizardT;
  const tAny = tAll as unknown as (key: string, vars?: Record<string, string | number>) => string;
  const { locale } = useLocale();
  // ownerTakesAppointments: BusinessContext computes it with the shared
  // helper (src/lib/bookableTeam.ts) and the Team tab switch updates it.
  const { staff, discountCodes, giftCards, products, businessDataLoaded, ownerTakesAppointments, setListingLive } = useBusinessContext();
  const [data, setData] = useState<SetupResponse | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [open, setOpen] = useState<ChecklistItemId | null>(null);
  const [saved, setSaved] = useState<ChecklistItemId | null>(null);
  const [showOptional, setShowOptional] = useState(false);
  const [goLiveBusy, setGoLiveBusy] = useState(false);
  const [goLiveMessage, setGoLiveMessage] = useState("");
  const [celebrateLive, setCelebrateLive] = useState(false);
  const [goLiveError, setGoLiveError] = useState("");
  const [welcome, setWelcome] = useState(false);
  const goLiveRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLHeadingElement>(null);
  // r34: the dashboard holds the overview back until this card knows its
  // size, so nothing below it jumps when it fills in (CLS).
  const settled = businessDataLoaded && (data !== null || loadFailed);

  const load = useCallback(async () => {
    try {
      const token = await getSupabaseAccessToken();
      const response = await fetch("/api/account/business-setup", { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error("load");
      const setup: SetupResponse = await response.json();
      // A partial setup response must not take down the entire owner dashboard.
      const input = setup?.checklistInput;
      if (!input?.extra || !input.matching || !Array.isArray(input.services) ||
          !setup.values || !Array.isArray(setup.dismissed)) throw new Error("incomplete_setup");
      setData(setup);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    // r52: the end-of-sign-up welcome shows ONCE. ?welcome=1 stays in the
    // address after the wizard, so a reload used to bring it back.
    if (new URLSearchParams(window.location.search).get("welcome") === "1") {
      let seen = false;
      try { seen = window.localStorage.getItem(WELCOME_SEEN_KEY) === "1"; window.localStorage.setItem(WELCOME_SEEN_KEY, "1"); } catch { /* private mode: show it */ }
      setWelcome(!seen);
    }
  }, [load]);

  const items = useMemo<ChecklistItem[]>(() => {
    if (!data) return [];
    const giftCardProducts = (products || []).filter((product) => product.isGiftCard).length;
    return describeChecklist({ ...data.checklistInput, staffCount: staff.length, discountCount: discountCodes.length, giftCardCount: giftCardProducts + giftCards.length }, data.dismissed);
  }, [data, staff.length, discountCodes.length, giftCards.length, products]);
  // An unfinished payouts item keeps this card on screen (payment items never
  // let it hide), so the dashboard can drop its separate payouts nudge.
  const showsPayouts = data?.listingStatus !== "published" && items.some((item) => item.id === "payouts" && !item.done);
  useEffect(() => {
    if (settled) onReady?.({ showsPayouts });
  }, [settled, showsPayouts, onReady]);

  if (!businessDataLoaded) return null;
  if (loadFailed) {
    return (
      <div role="alert" className="mb-8 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        {t("card.loadFailed")} <button type="button" onClick={() => void load()} className="ml-2 inline-flex min-h-[44px] items-center font-bold underline">{t("card.retry")}</button>
      </div>
    );
  }
  if (!data) return <p role="status" className="mb-8 rounded-2xl bg-white p-5 text-sm text-gray-600 shadow-sm">{t("card.loading")}</p>;

  const model = pricingModelFor({ matching_profile: data.checklistInput.matching });
  const country = model.country;
  const categoryLabel = (value: string) => { const key = categoryLabelKey(value); return key ? tAny(key) : value; };
  const readiness = goLiveReadiness(items);
  const isLive = data.listingStatus === "published";
  const blocked = data.listingStatus === "suspended" || ["rejected", "suspended"].includes(data.trustState);
  const view = setupView(items, { isLive, blocked });
  const liveHiddenNotice = isLive && !data.publiclyVisible ? (data.hiddenReason === "test" ? t("card.liveHiddenTest") : t("card.liveHidden")) : "";

  // Live: the set-up block is gone for good. What can remain: the go-live
  // moment itself (once), a "switched on but hidden" notice, and a small
  // link to optional ideas.
  if (isLive && !goLiveMessage && !liveHiddenNotice && view.optional.length === 0) return null;

  const labelOf = (id: ChecklistItemId) => t(`item.${id}.label` as BusinessChecklistKey);
  const regulatedNames = data.values.licence.categories.map(categoryLabel).join(", ");
  const detailOf = (id: ChecklistItemId) => {
    if (id === "licence") return t("item.licence.detail", { categories: regulatedNames });
    if (id === "plan") return t("item.plan.detail", { plan: planName("free", locale), months: PAID_PLAN_TRIAL_MONTHS });
    if (id === "team") return t(ownerTakesAppointments ? "item.team.detail" : "item.team.detailOwnerOff");
    return t(`item.${id}.detail` as BusinessChecklistKey);
  };

  const afterSave = async (id: ChecklistItemId) => {
    setOpen(null);
    setSaved(id);
    await load();
    requestAnimationFrame(() => (nextRef.current ?? goLiveRef.current)?.focus());
    window.setTimeout(() => setSaved((current) => (current === id ? null : current)), 10000);
  };

  const dismiss = async (id: ChecklistItemId) => {
    setData((current) => (current ? { ...current, dismissed: [...current.dismissed, id] } : current));
    await saveSection("dismiss", { ids: [id] }).catch(() => undefined);
  };

  const goTo = async (id: ChecklistItemId) => {
    if (id === "plan") await saveSection("plan", {}).catch(() => undefined);
    const tab = TABS[id];
    if (tab) onNavigate(tab);
  };

  const goLive = async () => {
    setGoLiveBusy(true); setGoLiveError(""); setGoLiveMessage("");
    try {
      const token = await getSupabaseAccessToken();
      const response = await fetch("/api/account/go-live", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) }, body: "{}" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setGoLiveError(Array.isArray(result.missing) && result.missing.length > 0 && result.missing[0] !== "onboarding"
          ? t("card.goLiveMissing", { items: (result.missing as ChecklistItemId[]).map(labelOf).join(", ") })
          : typeof result.error === "string" ? result.error : tw("wiz.saveFailed"));
        await load();
        return;
      }
      // The page is published now: the Today card and the booking link must
      // use the live wording straight away (r54 E3).
      setListingLive(true);
      setGoLiveMessage(result.publiclyVisible === false ? (result.hiddenReason === "test" ? t("card.wentLiveHiddenTest") : t("card.wentLiveHidden")) : t("card.wentLive"));
      // r39: a celebration when the page is really public (in the flow of the
      // card, never over its buttons - InlineCelebration).
      if (result.publiclyVisible !== false) setCelebrateLive(true);
      await load();
    } catch {
      setGoLiveError(tw("wiz.saveFailed"));
    } finally {
      setGoLiveBusy(false);
      requestAnimationFrame(() => goLiveRef.current?.focus());
    }
  };

  const hoursCopy = {
    open: tw("hours.open"), close: tw("hours.close"), isOpen: tw("hours.isOpen"), closed: tw("hours.closed"), copy: tw("hours.copy"), copied: tw("hours.copied"),
    dayLabel: (day: string) => { const key = dayLabelKey(day); return key ? tAny(key) : day; },
    openOn: (day: string) => tw("hours.openOn", { day }),
  };
  const formProps = {
    t, tw, country,
    label: (key: string, fallback: string) => { const value = tAny(key); return value === key ? (tAny(`extras.${key}`) === `extras.${key}` ? fallback : tAny(`extras.${key}`)) : value; },
    onCancel: () => setOpen(null),
  };
  const input = data.checklistInput;
  const matching = input.matching as Record<string, unknown>;
  const extra = input.extra as Record<string, unknown>;
  const whereInitial = (): WhereDraft => {
    const area = (matching.serviceArea ?? {}) as Record<string, unknown>;
    const modes = Array.isArray(matching.deliveryModes) ? (matching.deliveryModes as unknown[]).map(String) : [];
    const radius = Number(matching.serviceRadiusKm);
    return {
      ...EMPTY_WHERE,
      city: String(matching.city || ""),
      localArea: String(matching.localArea || ""),
      postcode: String(matching.postcode || ""),
      addressLine: String(extra.businessAddressText || ""),
      showOnlyArea: extra.publishAddress !== true,
      travelsToo: modes.includes("mobile") && modes.includes("physical"),
      baseTown: String(area.city || ""),
      travelRadiusKm: travelRadiusOptions(country).some((option) => option.km === radius) ? radius : null,
      travelPostcodes: Array.isArray(area.postcodes) ? (area.postcodes as unknown[]).map(String) : [],
    };
  };
  const hoursInitial = (): OpeningDay[] => {
    const raw = Array.isArray(input.hours) ? (input.hours as OpeningDay[]) : [];
    return raw.length === 7 ? raw : raw.length === 0 ? defaultOpeningHours() : WEEK_DAYS.map((day) => raw.find((entry) => entry.day === day) ?? { day, open: "09:00", close: "18:00", isClosed: true });
  };

  const renderForm = (id: ChecklistItemId) => {
    const onSaved = () => void afterSave(id);
    switch (id) {
      case "photo": return <SetupPhotoDescription {...formProps} onSaved={onSaved} initial={data.values.photo} />;
      case "details": return <SetupBusinessDetails {...formProps} onSaved={onSaved} initial={data.values.details} ownerName={ownerName} />;
      case "insurance": return <SetupInsurancePolicies {...formProps} onSaved={onSaved} initial={data.values.insurance} />;
      case "licence": return <SetupLicence {...formProps} onSaved={onSaved} initial={data.values.licence} categoryNames={regulatedNames} />;
      case "extras": return <SetupExtras {...formProps} onSaved={onSaved} initial={data.values.extras} />;
      case "heard": return <SetupHeardAbout {...formProps} onSaved={onSaved} initial={data.values.heard} />;
      case "marketing": return <SetupMarketing {...formProps} onSaved={onSaved} />;
      case "where": return <SetupWhere {...formProps} onSaved={onSaved} kind={String(extra.businessKind || "salon")} initial={whereInitial()} />;
      case "hours": return <SetupHours {...formProps} onSaved={onSaved} initial={hoursInitial()} copy={hoursCopy} />;
      default: return null;
    }
  };

  const ctaOf = (id: ChecklistItemId) => (tAny(`item.${id}.cta`) === `item.${id}.cta` ? to("setup.start") : tAny(`item.${id}.cta`));
  const activate = (item: ChecklistItem) => {
    if (INLINE.has(item.id)) setOpen(open === item.id ? null : item.id);
    else void goTo(item.id);
  };

  // r52: rows are only ever tasks still to do - nothing ticked, nothing done.
  // A render function, not a component: a component defined here would be a
  // new type on every render and remount (losing a half-typed form).
  const renderRow = (item: ChecklistItem) => {
    const isOpen = open === item.id;
    const regionId = `setup-${item.id}`;
    return (
      <li key={item.id} className={`rounded border ${isOpen ? "border-ink bg-white" : "border-gray-200 bg-white"}`}>
        <div className="flex items-center gap-2 py-1 pl-3 pr-1">
          <button
            type="button"
            onClick={() => activate(item)}
            aria-expanded={INLINE.has(item.id) ? isOpen : undefined}
            aria-controls={INLINE.has(item.id) ? regionId : undefined}
            className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left text-sm font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            <span className="min-w-0">
              <span className="block">{labelOf(item.id)}</span>
              {item.requiredFor === "payments" && <span className="block text-xs font-normal text-gray-600">{t("marker.payments")}</span>}
            </span>
            {INLINE.has(item.id) ? (isOpen ? <ChevronUp size={16} aria-hidden="true" className="shrink-0" /> : <ChevronDown size={16} aria-hidden="true" className="shrink-0" />) : <ArrowRight size={16} aria-hidden="true" className="shrink-0" />}
          </button>
          {item.dismissible && (
            <button type="button" onClick={() => void dismiss(item.id)} className="inline-flex min-h-[44px] shrink-0 items-center px-2 text-xs font-semibold text-gray-600 underline">{t("item.notNow")}</button>
          )}
        </div>
        {isOpen && <div id={regionId} className="border-t border-gray-200 p-4">{item.id === "licence" ? <p className="mb-3 text-sm text-gray-700">{detailOf(item.id)}</p> : null}{renderForm(item.id)}</div>}
      </li>
    );
  };

  const savedText = saved ? (view.next ? to("setup.savedNext", { item: labelOf(view.next.id) }) : view.goLiveStep ? to("setup.savedReady") : to("setup.saved")) : "";
  const optionalBlock = view.optional.length > 0 && (
    <div className={isLive ? "" : "mt-4 border-t border-gray-100 pt-3"}>
      <button type="button" aria-expanded={showOptional} aria-controls="setup-optional" onClick={() => setShowOptional((value) => !value)} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-gray-700 underline underline-offset-4">
        {to("setup.more", { count: view.optional.length })} {showOptional ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
      </button>
      {showOptional && <ul id="setup-optional" className="mt-2 space-y-2">{view.optional.map(renderRow)}</ul>}
    </div>
  );

  // Live and public: only the go-live moment (once) and the small optional link.
  if (isLive) {
    return (
      <section aria-label={t("card.title")} className="mb-6 space-y-3" data-setup="live">
        {celebrateLive && <InlineCelebration kind="live" title={tp("celebrate.live.title")} body={tp("celebrate.live.body")} dismissLabel={tp("celebrate.dismiss")} seed={7} />}
        {goLiveMessage && <p role="status" className="rounded border border-gray-200 bg-white p-4 text-sm font-semibold text-ink">{goLiveMessage}</p>}
        {liveHiddenNotice && !goLiveMessage && <p role="status" className="rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">{liveHiddenNotice}</p>}
        {optionalBlock}
      </section>
    );
  }

  const pct = view.total > 0 ? Math.round((view.done / view.total) * 100) : 0;
  const next = view.next;

  return (
    <section aria-labelledby="setup-checklist-title" className="card-soft mb-6 p-4 sm:p-6" data-setup="todo">
      {/* r39: the end-of-sign-up celebration (?welcome=1 from the wizard's
          last step), once (r52). It sits in the card's flow, above the
          tasks, so nothing ever covers a button. */}
      {welcome && <InlineCelebration kind="signup" title={tp("celebrate.signup.title")} body={tp("celebrate.signup.body")} dismissLabel={tp("celebrate.dismiss")} seed={3} />}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1">
          <h2 id="setup-checklist-title" className="font-playfair text-2xl">{t("card.title")}</h2>
          <p className="mt-0.5 text-sm text-gray-600 tabular-nums">{blocked ? t("card.blocked") : to("setup.progress", { done: view.done, total: view.total })}</p>
        </div>
        <Link href={data.pageHref} target="_blank" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold underline underline-offset-4">
          {t("card.viewPage")} <ExternalLink size={14} aria-hidden="true" />
        </Link>
      </div>
      <div role="progressbar" aria-label={to("setup.progressLabel")} aria-valuemin={0} aria-valuemax={view.total} aria-valuenow={view.done} className="mt-3 h-1 w-full overflow-hidden rounded-full bg-gray-200">
        <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
      </div>
      <p role="status" className="mt-3 text-sm font-semibold text-green-800 empty:hidden">{savedText}</p>

      {next && (
        <div className="mt-4 rounded border border-ink/80 bg-white p-4" data-setup-next>
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-gray-600">{to("setup.next")}</p>
          <h3 ref={nextRef} tabIndex={-1} className="mt-1 font-inter text-lg font-semibold text-ink outline-none">{labelOf(next.id)}</h3>
          <p className="mt-1 text-sm text-gray-700">{detailOf(next.id)}</p>
          {open !== next.id && (
            <button type="button" onClick={() => activate(next)} aria-expanded={INLINE.has(next.id) ? false : undefined} aria-controls={INLINE.has(next.id) ? `setup-${next.id}` : undefined} className="btn-primary mt-3 min-h-[48px] w-full px-6 sm:w-auto">
              {ctaOf(next.id)} <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}
          {open === next.id && <div id={`setup-${next.id}`} className="mt-4 border-t border-gray-200 pt-4">{renderForm(next.id)}</div>}
        </div>
      )}

      {view.goLiveStep && (
        <div ref={goLiveRef} tabIndex={-1} className="mt-4 rounded border border-ink/80 bg-white p-4 outline-none" data-setup-golive>
          <h3 className="font-inter text-lg font-semibold text-ink">{to("setup.goLiveTitle")}</h3>
          <p id="go-live-help" className="mt-1 text-sm text-gray-700">{to("setup.goLiveBody")}</p>
          <button type="button" onClick={() => void goLive()} disabled={!readiness.ready || goLiveBusy} aria-describedby="go-live-help" className="btn-primary mt-3 min-h-[52px] w-full px-8 text-base disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto">
            {goLiveBusy ? t("card.goingLive") : t("card.goLive")}
          </button>
          {goLiveError && <p role="alert" className="mt-2 text-sm font-semibold text-red-800">{goLiveError}</p>}
        </div>
      )}

      {view.rest.length > 0 && (
        <div className="mt-4">
          <h3 className="font-inter text-sm font-medium text-gray-600">{to("setup.alsoToDo")}</h3>
          <ul className="mt-2 space-y-2">{view.rest.map(renderRow)}</ul>
        </div>
      )}

      {optionalBlock}
    </section>
  );
}
