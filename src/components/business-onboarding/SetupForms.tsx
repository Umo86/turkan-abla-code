"use client";

import { useState } from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { getAppCheckHeader } from "@/lib/appCheck";
import { downscaleImage } from "@/lib/imageResize";
import { AVAILABLE_HEADER_IMAGES } from "@/lib/businessCovers";
import { WORDING_VERSION } from "@/lib/marketingConsent";
import { cleanInstagram, cleanWebsite, type FieldErrors, type OpeningDay } from "@/lib/businessFields";
import { planBusinessStep } from "@/lib/businessOnboarding";
import { wherePin } from "@/lib/geocodeClient";
import {
  ACCESS_OPTIONS,
  CANCELLATION_PRESETS,
  DESCRIPTION_MAX,
  HEARD_ABOUT,
  LANGUAGE_OPTIONS,
  legalStructuresFor,
  todayIso,
  validateDescription,
  validateDetails,
  validateInsurance,
  type CancellationPreset,
  type LegalStructure,
} from "@/lib/setupSections";
import { validateLicence } from "@/lib/regulatedCategories";
import { CheckRow, ChipGroup, ChoiceCards, TextArea, TextField, focusFirstError } from "./FormFields";
import WhereFields from "./WhereFields";
import HoursEditor, { type HoursEditorCopy } from "./HoursEditor";
import { fieldMessages } from "./fieldMessages";
import type { FieldMessages, WhereDraft, WizardT } from "./wizardTypes";
import type { BusinessChecklistKey } from "@/lib/i18n/messages/businessChecklist";

/** The checklist dictionary's translator (merged with the wizard's for field errors). */
export type ChecklistT = (key: BusinessChecklistKey, vars?: Record<string, string | number>) => string;

export interface FormProps {
  t: ChecklistT;
  tw: WizardT;
  /** Labels for stored values from other dictionaries (languages, access...). */
  label: (key: string, fallback: string) => string;
  country: string;
  onSaved: () => void;
  onCancel: () => void;
}

/** PATCH one section; field errors come back as codes. */
export async function saveSection(section: string, data: Record<string, unknown>): Promise<{ ok: true } | { ok: false; fields?: FieldErrors; error?: string }> {
  const token = await getSupabaseAccessToken();
  const response = await fetch("/api/account/business-setup", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
    body: JSON.stringify({ section, data }),
  });
  if (response.ok) return { ok: true };
  const result = await response.json().catch(() => ({}));
  return { ok: false, fields: result.fields, error: typeof result.error === "string" ? result.error : undefined };
}

/** Shared submit plumbing: client rules first, then the server, errors on the fields. */
function useSubmit(props: FormProps, section: string) {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldMessages>({});
  const [failure, setFailure] = useState("");
  const show = (codes: FieldErrors) => {
    setErrors(fieldMessages(codes, props.tw, { country: props.country }));
    focusFirstError();
  };
  const submit = async (data: Record<string, unknown>, clientErrors?: FieldErrors | null) => {
    setFailure("");
    if (clientErrors && Object.keys(clientErrors).length > 0) { show(clientErrors); return; }
    setBusy(true);
    try {
      const result = await saveSection(section, data);
      if (result.ok) { setErrors({}); props.onSaved(); return; }
      if (result.fields) show(result.fields);
      else setFailure(result.error || props.tw("wiz.saveFailed"));
    } catch {
      setFailure(props.tw("wiz.saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  const clear = (field: string) => setErrors((current) => {
    if (!current[field]) return current;
    const next = { ...current };
    delete next[field];
    return next;
  });
  return { busy, errors, failure, submit, clear };
}

function FormActions({ t, busy, onCancel }: { t: ChecklistT; busy: boolean; onCancel: () => void }) {
  return (
    <div className="mt-5 flex flex-wrap gap-2">
      <button type="submit" disabled={busy} className="inline-flex min-h-[48px] items-center rounded-xl bg-black px-6 font-bold text-white disabled:opacity-60 btn-hover">{busy ? t("item.saving") : t("item.save")}</button>
      <button type="button" onClick={onCancel} disabled={busy} className="inline-flex min-h-[48px] items-center rounded-xl border border-gray-300 bg-white px-5 font-semibold btn-hover">{t("item.cancel")}</button>
    </div>
  );
}

function Failure({ message }: { message: string }) {
  return message ? <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{message}</p> : null;
}

// ---------------------------------------------------------------------------

export function SetupPhotoDescription(props: FormProps & { initial: { description: string; headerImage: string; hasLogo: boolean } }) {
  const { t } = props;
  const [description, setDescription] = useState(props.initial.description);
  const [headerImage, setHeaderImage] = useState(props.initial.headerImage);
  const [logo, setLogo] = useState("");
  const form = useSubmit(props, "photo");
  const onLogo = async (file?: File) => {
    if (!file) return;
    try {
      setLogo(await downscaleImage(file, 512));
      form.clear("photo");
    } catch { /* unreadable file: nothing changes */ }
  };
  return (
    <form noValidate onSubmit={(event) => {
      event.preventDefault();
      const codes: FieldErrors = {};
      const check = validateDescription(description);
      if (!check.ok) codes.description = check.error;
      if (!headerImage && !logo && !props.initial.hasLogo) codes.photo = "required";
      void form.submit({ description, headerImage, ...(logo ? { logo } : {}) }, codes);
    }}>
      <Failure message={form.failure} />
      <div className="space-y-5">
        <TextArea label={t("photo.description")} value={description} onChange={(value) => { setDescription(value); form.clear("description"); }} help={`${t("photo.descriptionHelp")} ${t("photo.count", { count: [...description.trim()].length })}`} error={form.errors.description} maxLength={DESCRIPTION_MAX} rows={5} />
        <fieldset data-group-invalid={form.errors.photo ? "true" : undefined}>
          <legend className="mb-2 text-sm font-semibold text-gray-900">{t("photo.cover")}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {AVAILABLE_HEADER_IMAGES.map((src, index) => (
              <label key={src} className={`relative block h-24 cursor-pointer overflow-hidden rounded-xl border-4 focus-within:ring-2 focus-within:ring-black ${headerImage === src ? "border-black" : "border-transparent"}`}>
                <input type="radio" name="cover" className="sr-only" checked={headerImage === src} onChange={() => { setHeaderImage(src); form.clear("photo"); }} aria-label={t("photo.coverOption", { number: index + 1 })} />
                <Image src={src} alt="" fill sizes="200px" className="object-cover" />
                {headerImage === src && <span className="absolute right-1 top-1 rounded bg-black p-1 text-white"><Check size={14} aria-hidden="true" /></span>}
              </label>
            ))}
          </div>
          <div className="mt-3">
            <label htmlFor="setup-logo" className="mb-1.5 block text-sm font-semibold text-gray-900">{t("photo.logo")}</label>
            <input id="setup-logo" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void onLogo(event.target.files?.[0])} className="block min-h-[44px] text-sm" aria-describedby="setup-logo-help" />
            <p id="setup-logo-help" className="mt-1 text-sm text-gray-600">{t("photo.logoHelp")}</p>
            {logo && <p className="mt-1 text-sm font-semibold text-green-800">{t("photo.logoAdded")}</p>}
          </div>
          {form.errors.photo && <p data-field-error className="mt-1.5 text-sm font-semibold text-red-700">{form.errors.photo}</p>}
        </fieldset>
      </div>
      <FormActions t={t} busy={form.busy} onCancel={props.onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------------

export interface DetailsValues {
  legalStructure: string;
  legalName: string;
  registrationNumber: string;
  taxNumberMasked: string;
  taxNumberIsTckn: boolean;
  taxOffice: string;
  mersis: string;
  vatRegistered: boolean;
  vatNumber: string;
  rightToTrade: boolean;
}

export function SetupBusinessDetails(props: FormProps & { initial: DetailsValues; ownerName: string }) {
  const { t, country } = props;
  const isTr = country === "TR";
  const isGb = country === "GB";
  const [structure, setStructure] = useState<LegalStructure | "">((props.initial.legalStructure as LegalStructure) || "");
  const [legalName, setLegalName] = useState(props.initial.legalName);
  const [registrationNumber, setRegistrationNumber] = useState(props.initial.registrationNumber);
  const [taxNumber, setTaxNumber] = useState("");
  const [taxOffice, setTaxOffice] = useState(props.initial.taxOffice);
  const [mersis, setMersis] = useState(props.initial.mersis);
  const [vatRegistered, setVatRegistered] = useState(props.initial.vatRegistered);
  const [vatNumber, setVatNumber] = useState(props.initial.vatNumber);
  const [rightToTrade, setRightToTrade] = useState(props.initial.rightToTrade);
  const form = useSubmit(props, "details");
  const company = structure === "limited_company" || structure === "llp";
  const pick = (next: LegalStructure) => {
    setStructure(next);
    form.clear("legalStructure");
    // A sole trader trades under their own name: fill it in.
    if (next === "sole_trader" && !legalName.trim() && props.ownerName) { setLegalName(props.ownerName); form.clear("legalName"); }
  };
  const structureLabel = (value: LegalStructure) => (isTr && value !== "other" && value !== "llp" ? t(`details.structure.tr.${value}` as BusinessChecklistKey) : t(`details.structure.${value}` as BusinessChecklistKey));
  return (
    <form noValidate onSubmit={(event) => {
      event.preventDefault();
      const data = { legalStructure: structure, legalName, registrationNumber, taxNumber, taxOffice, mersis, vatRegistered, vatNumber, rightToTrade };
      const previous = props.initial.taxNumberMasked ? { taxNumber: "on-record", taxNumberIsTckn: props.initial.taxNumberIsTckn } : {};
      const check = validateDetails(data, country, previous, Date.now());
      void form.submit(data, check.ok ? null : check.errors);
    }}>
      <Failure message={form.failure} />
      <p className="mb-4 text-sm text-gray-700">{t("details.why")}</p>
      <div className="space-y-5">
        <ChoiceCards<LegalStructure> name="legal-structure" legend={t("details.structure")} value={structure} onChange={pick} error={form.errors.legalStructure} options={legalStructuresFor(country).map((value) => ({ value, label: structureLabel(value) }))} />
        <TextField label={t("details.legalName")} help={t("details.legalNameHelp")} value={legalName} onChange={(value) => { setLegalName(value); form.clear("legalName"); }} error={form.errors.legalName} maxLength={120} autoComplete="organization" />
        {isGb && company && <TextField label={t("details.companyNumber")} help={t("details.companyNumberHelp")} value={registrationNumber} onChange={(value) => { setRegistrationNumber(value); form.clear("registrationNumber"); }} error={form.errors.registrationNumber} maxLength={10} />}
        {!isGb && !isTr && <TextField label={company ? t("details.registrationNumber") : t("details.registrationNumberOptional")} value={registrationNumber} onChange={(value) => { setRegistrationNumber(value); form.clear("registrationNumber"); }} error={form.errors.registrationNumber} maxLength={40} />}
        {isTr && (
          <>
            <TextField label={t("details.taxNumber")} help={props.initial.taxNumberMasked ? `${t("details.taxNumberSaved", { masked: props.initial.taxNumberMasked })} ${t("details.taxNumberHelp")}` : t("details.taxNumberHelp")} value={taxNumber} onChange={(value) => { setTaxNumber(value.replace(/\D/g, "").slice(0, 11)); form.clear("taxNumber"); }} error={form.errors.taxNumber} inputMode="numeric" autoComplete="off" maxLength={11} />
            <TextField label={t("details.taxOffice")} value={taxOffice} onChange={(value) => { setTaxOffice(value); form.clear("taxOffice"); }} error={form.errors.taxOffice} maxLength={80} />
            <TextField label={structure === "limited_company" ? t("details.mersis") : t("details.mersisOptional")} value={mersis} onChange={(value) => { setMersis(value.replace(/\D/g, "").slice(0, 16)); form.clear("mersis"); }} error={form.errors.mersis} inputMode="numeric" maxLength={16} />
          </>
        )}
        {!isTr && (
          <div className="space-y-3">
            <CheckRow label={t("details.vatRegistered")} checked={vatRegistered} onChange={(value) => { setVatRegistered(value); form.clear("vatNumber"); }} />
            {vatRegistered && <TextField label={t("details.vatNumber")} value={vatNumber} onChange={(value) => { setVatNumber(value); form.clear("vatNumber"); }} error={form.errors.vatNumber} maxLength={20} />}
          </div>
        )}
        <CheckRow label={t("details.rightToTrade")} checked={rightToTrade} onChange={(value) => { setRightToTrade(value); form.clear("rightToTrade"); }} error={form.errors.rightToTrade ? props.tw("fieldError.required") : undefined} />
      </div>
      <FormActions t={t} busy={form.busy} onCancel={props.onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------------

export function SetupInsurancePolicies(props: FormProps & { initial: { insuranceConfirmed: boolean; insuranceExpiresOn: string; cancellationPreset: string; cancellationText: string } }) {
  const { t } = props;
  const [confirmed, setConfirmed] = useState(props.initial.insuranceConfirmed);
  const [expiry, setExpiry] = useState(props.initial.insuranceExpiresOn);
  const [preset, setPreset] = useState<CancellationPreset | "">((props.initial.cancellationPreset as CancellationPreset) || "");
  const [text, setText] = useState(props.initial.cancellationText);
  const form = useSubmit(props, "insurance");
  return (
    <form noValidate onSubmit={(event) => {
      event.preventDefault();
      const data = { insuranceConfirmed: confirmed, insuranceExpiresOn: expiry, cancellationPreset: preset, cancellationText: text };
      const check = validateInsurance(data, {}, todayIso(Date.now()), Date.now());
      void form.submit(data, check.ok ? null : check.errors);
    }}>
      <Failure message={form.failure} />
      <div className="space-y-5">
        <CheckRow label={t("insurance.confirm")} help={t("insurance.confirmHelp")} checked={confirmed} onChange={(value) => { setConfirmed(value); form.clear("insuranceConfirmed"); }} error={form.errors.insuranceConfirmed ? props.tw("fieldError.required") : undefined} />
        <TextField label={t("insurance.expiry")} help={t("insurance.expiryHelp")} type="date" value={expiry} onChange={(value) => { setExpiry(value); form.clear("insuranceExpiresOn"); }} error={form.errors.insuranceExpiresOn} className="max-w-xs" />
        <ChoiceCards<CancellationPreset> name="cancellation" legend={t("insurance.policy")} value={preset} onChange={(value) => { setPreset(value); form.clear("cancellationPreset"); }} error={form.errors.cancellationPreset} options={CANCELLATION_PRESETS.map((value) => ({ value, label: t(`insurance.preset.${value}` as BusinessChecklistKey) }))} />
        {preset === "custom" && <TextArea label={t("insurance.customText")} help={t("insurance.customHelp")} value={text} onChange={(value) => { setText(value); form.clear("cancellationText"); }} error={form.errors.cancellationText} maxLength={2000} />}
      </div>
      <FormActions t={t} busy={form.busy} onCancel={props.onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------------

export function SetupLicence(props: FormProps & { initial: { authorityName: string; licenceNumber: string; prescriberName: string; prescriberRegistration: string; categories: string[]; needsPrescriber: boolean; reviewedAt: number | null }; categoryNames: string }) {
  const { t } = props;
  const [authorityName, setAuthority] = useState(props.initial.authorityName);
  const [licenceNumber, setNumber] = useState(props.initial.licenceNumber);
  const [prescriberName, setPrescriber] = useState(props.initial.prescriberName);
  const [prescriberRegistration, setRegistration] = useState(props.initial.prescriberRegistration);
  const form = useSubmit(props, "licence");
  return (
    <form noValidate onSubmit={(event) => {
      event.preventDefault();
      const data = { authorityName, licenceNumber, prescriberName, prescriberRegistration };
      const check = validateLicence(data, props.initial.categories, {}, Date.now());
      void form.submit(data, check.ok ? null : (check.errors as FieldErrors));
    }}>
      <Failure message={form.failure} />
      <p className="mb-4 text-sm text-gray-700">{t("licence.intro", { categories: props.categoryNames })}</p>
      <div className="space-y-5">
        <TextField label={t("licence.authority")} help={t("licence.authorityHelp")} value={authorityName} onChange={(value) => { setAuthority(value); form.clear("authorityName"); }} error={form.errors.authorityName} maxLength={120} />
        <TextField label={t("licence.number")} value={licenceNumber} onChange={(value) => { setNumber(value); form.clear("licenceNumber"); }} error={form.errors.licenceNumber} maxLength={60} />
        {props.initial.needsPrescriber && (
          <div className="space-y-5 rounded-2xl border border-gray-200 bg-gray-50 p-4">
            <p className="text-sm font-semibold text-gray-900">{t("licence.prescriberIntro")}</p>
            <TextField label={t("licence.prescriberName")} value={prescriberName} onChange={(value) => { setPrescriber(value); form.clear("prescriberName"); }} error={form.errors.prescriberName} maxLength={120} />
            <TextField label={t("licence.prescriberRegistration")} help={t("licence.prescriberRegistrationHelp")} value={prescriberRegistration} onChange={(value) => { setRegistration(value); form.clear("prescriberRegistration"); }} error={form.errors.prescriberRegistration} maxLength={40} />
          </div>
        )}
      </div>
      <FormActions t={t} busy={form.busy} onCancel={props.onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------------

export function SetupExtras(props: FormProps & { initial: { instagram: string; website: string; languages: string[]; accessibility: string[]; paymentMethods: string[] } }) {
  const { t, label } = props;
  const [instagram, setInstagram] = useState(props.initial.instagram);
  const [website, setWebsite] = useState(props.initial.website);
  const [languages, setLanguages] = useState<string[]>(props.initial.languages);
  const [access, setAccess] = useState<string[]>(props.initial.accessibility);
  const form = useSubmit(props, "extras");
  const toggle = (list: string[], set: (next: string[]) => void) => (value: string) => set(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const languageOptions = [...new Set([...LANGUAGE_OPTIONS, ...languages])];
  return (
    <form noValidate onSubmit={(event) => {
      event.preventDefault();
      const codes: FieldErrors = {};
      const ig = cleanInstagram(instagram);
      if (!ig.ok) codes.instagram = ig.error;
      const site = cleanWebsite(website);
      if (!site.ok) codes.website = site.error;
      // r39: no "how customers pay you today" chips here any more - sign-up
      // step 6 ("How will your customers pay?") owns that question, and it is
      // changed in Settings > Payments. Not sent, so nothing stored is lost.
      void form.submit({ instagram, website, languages, accessibility: access }, codes);
    }}>
      <Failure message={form.failure} />
      <div className="space-y-5">
        <TextField label={t("extras.instagram")} help={t("extras.instagramHelp")} value={instagram} onChange={(value) => { setInstagram(value); form.clear("instagram"); }} error={form.errors.instagram} maxLength={80} autoComplete="off" />
        <TextField label={t("extras.website")} value={website} onChange={(value) => { setWebsite(value); form.clear("website"); }} error={form.errors.website} type="url" inputMode="url" maxLength={200} autoComplete="url" />
        <ChipGroup legend={t("extras.languages")} options={languageOptions.map((value) => ({ value, label: label(`language.${value}`, value) }))} selected={languages} onToggle={toggle(languages, setLanguages)} />
        <ChipGroup legend={t("extras.access")} options={ACCESS_OPTIONS.map((value) => ({ value, label: label(`accessibility.${value}`, value) }))} selected={access} onToggle={toggle(access, setAccess)} />
      </div>
      <FormActions t={t} busy={form.busy} onCancel={props.onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------------

export function SetupHeardAbout(props: FormProps & { initial: { heardAbout: string } }) {
  const { t } = props;
  const [heard, setHeard] = useState(props.initial.heardAbout);
  const [code, setCode] = useState("");
  const form = useSubmit(props, "heard");
  return (
    <form noValidate onSubmit={(event) => {
      event.preventDefault();
      const codes: FieldErrors = {};
      if (!heard) codes.heardAbout = "required";
      void form.submit({ heardAbout: heard, referralCode: code }, codes);
    }}>
      <Failure message={form.failure} />
      <div className="space-y-5">
        <ChoiceCards name="heard" legend={t("heard.legend")} columns={2} value={heard} onChange={(value) => { setHeard(value); form.clear("heardAbout"); }} error={form.errors.heardAbout} options={HEARD_ABOUT.map((value) => ({ value, label: t(`heard.${value}` as BusinessChecklistKey) }))} />
        <TextField label={t("heard.referral")} help={t("heard.referralHelp")} value={code} onChange={(value) => { setCode(value.toUpperCase().slice(0, 8)); form.clear("referralCode"); }} error={form.errors.referralCode} maxLength={8} autoComplete="off" />
      </div>
      <FormActions t={t} busy={form.busy} onCancel={props.onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------------

/** Marketing consent: separate, unticked, optional; stamped by the server. */
export function SetupMarketing(props: FormProps) {
  const { t } = props;
  const [marketingEmailOptIn, setMarketingEmailOptIn] = useState(false);
  const [marketingSmsOptIn, setMarketingSmsOptIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  return (
    <form noValidate onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true); setFailure("");
      try {
        const token = await getSupabaseAccessToken();
        const response = await fetch("/api/account/marketing-consent", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
          body: JSON.stringify({ email: marketingEmailOptIn, sms: marketingSmsOptIn, wordingVersion: WORDING_VERSION, source: "business_checklist" }),
        });
        if (!response.ok) throw new Error("save");
        await saveSection("marketing", {});
        props.onSaved();
      } catch {
        setFailure(props.tw("wiz.saveFailed"));
      } finally {
        setBusy(false);
      }
    }}>
      <Failure message={failure} />
      <div className="space-y-3">
        <CheckRow label={t("marketing.email")} checked={marketingEmailOptIn} onChange={setMarketingEmailOptIn} />
        <CheckRow label={t("marketing.sms")} checked={marketingSmsOptIn} onChange={setMarketingSmsOptIn} />
        <p className="text-sm text-gray-600">{t("marketing.note")}</p>
      </div>
      <FormActions t={t} busy={busy} onCancel={props.onCancel} />
    </form>
  );
}

// ---------------------------------------------------------------------------

export function SetupWhere(props: FormProps & { kind: string; initial: WhereDraft }) {
  const [where, setWhere] = useState<WhereDraft>(props.initial);
  const form = useSubmit(props, "where");
  return (
    <form noValidate onSubmit={(event) => {
      event.preventDefault();
      const check = planBusinessStep("where", { ...where }, false, "client", { business: { matching_profile: { country: props.country, services: [] }, extra: { businessKind: props.kind } }, profile: { country: props.country }, now: Date.now() });
      // r54 E17: the map pin for this address, found in the browser.
      if (!check.ok) { void form.submit({ ...where }, check.errors); return; }
      void wherePin({ ...where }, props.country).then((pin) => form.submit({ ...where, ...pin }, null));
    }}>
      <Failure message={form.failure} />
      <WhereFields country={props.country} kind={props.kind} value={where} onChange={(next) => { setWhere(next); for (const key of Object.keys(next)) form.clear(key); }} errors={form.errors} t={props.tw} />
      <FormActions t={props.t} busy={form.busy} onCancel={props.onCancel} />
    </form>
  );
}

export function SetupHours(props: FormProps & { initial: OpeningDay[]; copy: Omit<HoursEditorCopy, "errorFor"> }) {
  const [hours, setHours] = useState<OpeningDay[]>(props.initial);
  const form = useSubmit(props, "hours");
  return (
    <form noValidate onSubmit={(event) => {
      event.preventDefault();
      const check = planBusinessStep("hours", { hours }, false, "client", { business: { matching_profile: {}, extra: {} }, profile: {}, now: Date.now() });
      void form.submit({ hours }, check.ok ? null : check.errors);
    }}>
      <Failure message={form.failure} />
      <HoursEditor hours={hours} onChange={(next) => { setHours(next); for (const day of next) form.clear(`hours.${day.day}`); form.clear("hours"); }} copy={{ ...props.copy, errorFor: (day) => form.errors[`hours.${day}`] }} groupError={form.errors.hours} />
      <FormActions t={props.t} busy={form.busy} onCancel={props.onCancel} />
    </form>
  );
}
