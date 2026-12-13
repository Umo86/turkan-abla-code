"use client";

import { useId, useMemo } from "react";
import { useLocale, useT } from "@/context/LocaleContext";
import { intlLocale } from "@/lib/i18n/config";
import { validationMessages } from "@/lib/i18n/messages/validation";
import { dobYearOptions, type DobParts } from "@/lib/ageCheck";

/**
 * Date of birth as three selects (day, month, year).
 *
 * Used by the business and the customer sign-up forms for the minimum-age
 * check. Three native selects rather than <input type="date">: on a phone the
 * native date picker opens on today's month and makes someone born decades ago
 * page back year by year, and its format follows the device, not the page
 * language. Native selects open the platform wheel/list, work from the
 * keyboard, and the month names follow the page language.
 *
 * Every year is offered (not only the eligible ones): someone under age must be
 * able to enter their real date and be told plainly why they cannot register.
 */
export default function DateOfBirthSelect({
  value,
  onChange,
  minimumAge,
  error,
  refusal,
  disabled = false,
  showWhy = true,
  legend,
}: {
  value: DobParts;
  onChange: (next: DobParts) => void;
  /** 18 for business owners, 16 for customers - picks the "why we ask" line. */
  minimumAge: number;
  /** Incomplete / invalid date: small red line under the selects. */
  error?: string;
  /** The under-age refusal: shown as a prominent alert, not a small hint. */
  refusal?: string;
  disabled?: boolean;
  showWhy?: boolean;
  legend?: string;
}) {
  const t = useT(validationMessages);
  const { locale } = useLocale();
  const id = useId();
  const months = useMemo(() => {
    const format = new Intl.DateTimeFormat(intlLocale(locale), { month: "long", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, index) => format.format(new Date(Date.UTC(2000, index, 1))));
  }, [locale]);
  const years = useMemo(() => dobYearOptions(), []);
  const describedBy = [showWhy ? `${id}-why` : "", error ? `${id}-error` : "", refusal ? `${id}-refusal` : ""].filter(Boolean).join(" ") || undefined;
  const invalid = Boolean(error || refusal);
  const selectClass = `min-h-[48px] w-full min-w-0 rounded-xl border bg-white px-3 py-3 text-base outline-none transition focus:border-black disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500 ${invalid ? "border-red-400" : "border-gray-200"}`;
  const set = (key: keyof DobParts) => (event: React.ChangeEvent<HTMLSelectElement>) => onChange({ ...value, [key]: event.target.value });

  return (
    <fieldset className="min-w-0" aria-describedby={describedBy} data-dob-field>
      <legend className="mb-2 block text-sm font-semibold text-gray-800">{legend ?? t("dob.legend")}</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-2">
        <div className="min-w-0">
          <label htmlFor={`${id}-day`} className="mb-1 block text-xs font-medium text-gray-600">{t("dob.day")}</label>
          <select id={`${id}-day`} name="bday-day" autoComplete="bday-day" value={value.day} onChange={set("day")} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={selectClass}>
            <option value="">{t("dob.day")}</option>
            {Array.from({ length: 31 }, (_, index) => <option key={index + 1} value={String(index + 1)}>{index + 1}</option>)}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-month`} className="mb-1 block text-xs font-medium text-gray-600">{t("dob.month")}</label>
          <select id={`${id}-month`} name="bday-month" autoComplete="bday-month" value={value.month} onChange={set("month")} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={selectClass}>
            <option value="">{t("dob.month")}</option>
            {months.map((name, index) => <option key={name} value={String(index + 1)}>{name}</option>)}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-year`} className="mb-1 block text-xs font-medium text-gray-600">{t("dob.year")}</label>
          <select id={`${id}-year`} name="bday-year" autoComplete="bday-year" value={value.year} onChange={set("year")} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={selectClass}>
            <option value="">{t("dob.year")}</option>
            {years.map((year) => <option key={year} value={String(year)}>{year}</option>)}
          </select>
        </div>
      </div>
      {error && !refusal && (
        <p id={`${id}-error`} role="alert" data-field-error className="mt-1.5 text-xs font-semibold text-red-600">{error}</p>
      )}
      {refusal && (
        <p id={`${id}-refusal`} role="alert" data-age-refusal className="mt-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{refusal}</p>
      )}
      {showWhy && (
        <p id={`${id}-why`} className="mt-2 text-xs leading-relaxed text-gray-500">{t(minimumAge >= 18 ? "dob.why18" : "dob.why16")}</p>
      )}
    </fieldset>
  );
}
