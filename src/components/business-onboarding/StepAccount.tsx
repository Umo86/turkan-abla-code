"use client";

import Link from "next/link";
import DateOfBirthSelect from "@/components/DateOfBirthSelect";
import CountrySelect from "@/components/CountrySelect";
import { businessCountryName, knownBusinessCountry, marketForCountry } from "@/lib/markets";
import { callingCodeForCountry } from "@/lib/businessFields";
import { WORLD_CALLING_CODES } from "@/lib/worldCountries";
import { OWNER_MIN_AGE, type DobParts } from "@/lib/ageCheck";
import { intlLocale, type Locale } from "@/lib/i18n/config";
import { ErrorLine, TextField } from "./FormFields";
import type { FieldMessages, WizardT } from "./wizardTypes";

export type Market = "GB" | "EU" | "TR";

export interface AccountDraft {
  /** The chosen country's internal currency group (src/lib/markets.ts); "" until chosen. */
  market: Market | "";
  /**
   * The chosen country (ISO code, any country in the world). The name is
   * historical (it was Europe-only) and kept so a draft saved in the browser
   * still restores: an old draft with market "GB" or "TR" and no code here
   * still reads as the UK or Turkey.
   */
  euCountry: string;
  firstName: string;
  lastName: string;
  email: string;
  callingCode: string;
  /** True once the owner picked a calling code; until then it follows the country. */
  callingCodeChosen: boolean;
  mobile: string;
  dob: DobParts;
  acceptedTerms: boolean;
}

/** The registered country the account form describes ("" until chosen). */
export function accountCountry(draft: Pick<AccountDraft, "market" | "euCountry">): string {
  const code = draft.euCountry.trim().toUpperCase();
  if (code && knownBusinessCountry(code)) return code;
  if (draft.market === "GB") return "GB";
  if (draft.market === "TR") return "TR";
  return "";
}

/** The draft patch for choosing a country. */
export function countryPatch(code: string): Pick<AccountDraft, "market" | "euCountry"> {
  return { market: marketForCountry(code), euCountry: code };
}

/**
 * Calling codes offered beside the number: the country's own first, then +44
 * and +90, then every other calling code in the world.
 */
export function callingCodeOptions(country: string): string[] {
  const own = callingCodeForCountry(country);
  return [...new Set([own, "+44", "+90", ...WORLD_CALLING_CODES].filter(Boolean))];
}

export function regionName(code: string, locale: Locale): string {
  // The platform's own countries: the static names in src/lib/markets.ts.
  if (knownBusinessCountry(code)) return businessCountryName(code, locale);
  try {
    return new Intl.DisplayNames([intlLocale(locale)], { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
}

interface TermsCopy {
  intro: string;
  terms: string;
  and: string;
  privacy: string;
  end: string;
}

/**
 * Step 1's form for someone without an account yet. Country first: it decides
 * the price model, so the price is said here, under the choice, not five
 * screens later. The age check runs in the browser before anything is created
 * or sent (the server re-checks it when the account is made).
 */
export function StepAccountForm({
  draft,
  onChange,
  errors,
  t,
  locale,
  priceLine,
  termsCopy,
  ageRefusal,
  dobError,
  onCorrectAge,
}: {
  draft: AccountDraft;
  onChange: (next: AccountDraft) => void;
  errors: FieldMessages;
  t: WizardT;
  locale: Locale;
  priceLine: string;
  termsCopy: TermsCopy;
  /** Set when refused as under 18: the refusal text and, if allowed, the one correction. */
  ageRefusal: { message: string; entered: string; canCorrect: boolean } | null;
  dobError?: string;
  onCorrectAge: () => void;
}) {
  const set = (patch: Partial<AccountDraft>) => onChange({ ...draft, ...patch });
  const country = accountCountry(draft);
  // The calling code follows the country until the owner picks one.
  const pickCountry = (patch: Partial<AccountDraft>) => {
    const next = { ...draft, ...patch };
    const code = callingCodeForCountry(accountCountry(next));
    set({ ...patch, ...(code && !draft.callingCodeChosen ? { callingCode: code } : {}) });
  };
  const codes = callingCodeOptions(country || "GB");

  return (
    <div className="space-y-4 sm:space-y-5">
      <CountryChoice draft={draft} onPick={pickCountry} errors={errors} t={t} locale={locale} priceLine={priceLine} />

      <div className="grid gap-3 min-[380px]:grid-cols-2">
        <TextField label={t("acc.firstName")} value={draft.firstName} onChange={(firstName) => set({ firstName })} error={errors.firstName} autoComplete="given-name" maxLength={60} />
        <TextField label={t("acc.lastName")} value={draft.lastName} onChange={(lastName) => set({ lastName })} error={errors.lastName} autoComplete="family-name" maxLength={60} />
      </div>
      <TextField label={t("acc.email")} type="email" inputMode="email" autoComplete="email" value={draft.email} onChange={(email) => set({ email })} error={errors.email} help={t("acc.emailHelp")} maxLength={254} />

      <div>
        <label htmlFor="business-mobile" className="mb-1.5 block text-sm font-semibold text-gray-900">{t("acc.mobile")}</label>
        <div className="flex gap-2">
          <select
            aria-label={t("acc.callingCode")}
            value={draft.callingCode}
            onChange={(event) => set({ callingCode: event.target.value, callingCodeChosen: true })}
            className="min-h-[48px] shrink-0 rounded-xl border border-gray-300 bg-white px-2 text-base"
          >
            {codes.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
          <input
            id="business-mobile"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            value={draft.mobile}
            onChange={(event) => set({ mobile: event.target.value })}
            aria-invalid={errors.mobile ? true : undefined}
            aria-describedby={`business-mobile-help${errors.mobile ? " business-mobile-error" : ""}`}
            className={`min-h-[48px] w-full min-w-0 rounded-xl border bg-white px-4 text-base ${errors.mobile ? "border-red-500" : "border-gray-300"}`}
          />
        </div>
        <p id="business-mobile-help" className="mt-1.5 text-sm text-gray-600">{t("acc.mobileHelp")}</p>
        <ErrorLine id="business-mobile-error" message={errors.mobile} />
      </div>

      <div>
        <DateOfBirthSelect
          value={draft.dob}
          onChange={(dob) => set({ dob })}
          minimumAge={OWNER_MIN_AGE}
          disabled={Boolean(ageRefusal)}
          refusal={ageRefusal?.message}
          error={dobError}
        />
        {ageRefusal && (
          <div className="mt-2 space-y-1 text-sm text-gray-800">
            {ageRefusal.entered && <p>{t("acc.under18.entered", { date: ageRefusal.entered })}</p>}
            {ageRefusal.canCorrect && (
              <button type="button" onClick={onCorrectAge} className="inline-flex min-h-[44px] items-center font-semibold text-black underline underline-offset-4">
                {t("acc.under18.edit")}
              </button>
            )}
          </div>
        )}
      </div>

      <div>
        <label htmlFor="business-terms" className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2.5 text-base text-gray-800">
          <input
            id="business-terms"
            type="checkbox"
            checked={draft.acceptedTerms}
            onChange={(event) => set({ acceptedTerms: event.target.checked })}
            aria-invalid={errors.terms ? true : undefined}
            aria-describedby={errors.terms ? "business-terms-error" : undefined}
            aria-label={`${termsCopy.intro} ${termsCopy.terms} ${termsCopy.and} ${termsCopy.privacy}${termsCopy.end}`}
            className="mt-0.5 h-5 w-5 shrink-0 accent-black"
          />
          <span>
            {termsCopy.intro} <Link href="/terms" target="_blank" className="font-semibold underline">{termsCopy.terms}</Link> {termsCopy.and} <Link href="/privacy" target="_blank" className="font-semibold underline">{termsCopy.privacy}</Link>{termsCopy.end}
          </span>
        </label>
        <ErrorLine id="business-terms-error" message={errors.terms} />
      </div>
    </div>
  );
}

/**
 * "Where is your business based?": one searchable list of every country in
 * the world (src/lib/worldCountries.ts), with the price line under it.
 */
export function CountryChoice({ draft, onPick, errors, t, locale, priceLine }: {
  draft: Pick<AccountDraft, "market" | "euCountry">;
  onPick: (patch: Partial<AccountDraft>) => void;
  errors: FieldMessages;
  t: WizardT;
  locale: Locale;
  priceLine: string;
}) {
  const error = errors.country || errors.euCountry;
  const describedBy = ["business-country-help", error ? "business-country-error" : ""].filter(Boolean).join(" ");
  return (
    <div>
      <label htmlFor="business-country" className="mb-1.5 block text-sm font-semibold text-gray-900">{t("acc.where.legend")}</label>
      <p id="business-country-help" className="mb-2 text-sm text-gray-600">{t("acc.where.help")}</p>
      <CountrySelect
        id="business-country"
        label={t("acc.where.legend")}
        value={accountCountry(draft)}
        onChange={(code) => onPick(countryPatch(code))}
        locale={locale}
        invalid={Boolean(error)}
        describedBy={describedBy}
      />
      <ErrorLine id="business-country-error" message={error} />
      {priceLine && <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm leading-snug text-amber-950" aria-live="polite">{priceLine}</p>}
    </div>
  );
}

/** Step 1 for a signed-in account: what we have, read-only, with the country locked. */
export function StepAccountSummary({ name, email, mobile, countryLabel, t, needsAge, dob, onDobChange, dobError, ageRefusal, countryPicker }: {
  name: string;
  email: string;
  mobile: string;
  countryLabel: string;
  t: WizardT;
  needsAge: boolean;
  dob: DobParts;
  onDobChange: (next: DobParts) => void;
  dobError?: string;
  ageRefusal?: string;
  /** Old-wizard accounts that never chose: the choice, once, instead of the locked row. */
  countryPicker?: React.ReactNode;
}) {
  return (
    <div className="space-y-5">
      <dl className="divide-y divide-gray-200 rounded-2xl border border-gray-200 bg-white">
        <div className="p-4"><dt className="text-sm text-gray-600">{t("acc.summary")}</dt><dd className="mt-0.5 font-semibold text-gray-900">{name}</dd><dd className="break-all text-gray-800">{email}</dd></div>
        {mobile && <div className="p-4"><dt className="text-sm text-gray-600">{t("acc.summaryMobile")}</dt><dd className="mt-0.5 font-semibold text-gray-900">{mobile}</dd></div>}
        {!countryPicker && <div className="p-4">
          <dt className="text-sm text-gray-600">{t("acc.summaryCountry")}</dt>
          <dd className="mt-0.5 font-semibold text-gray-900">{countryLabel}</dd>
          <dd className="mt-1 text-sm text-gray-700">{t("acc.locked")} <a href="mailto:support@turkanabla.com" className="font-semibold underline">{t("acc.contactUs")}</a></dd>
        </div>}
      </dl>
      {countryPicker}
      {needsAge && (
        <div>
          <p className="mb-3 text-base text-gray-800">{t("acc.legacyAge")}</p>
          <DateOfBirthSelect value={dob} onChange={onDobChange} minimumAge={OWNER_MIN_AGE} error={dobError} refusal={ageRefusal} disabled={Boolean(ageRefusal)} />
        </div>
      )}
    </div>
  );
}
