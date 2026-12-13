"use client";

import { memo, useState } from "react";
import { X } from "lucide-react";
import {
  type CountryCode,
  canonicalAreaName,
  listAreas,
  listCities,
  listPostcodeDistricts,
} from "@/lib/locations";
import FieldError from "@/components/FieldError";
import { normaliseCustomerPostcode, postcodeExample } from "@/lib/postcode";
import { useLocale, useT } from "@/context/LocaleContext";
import CountrySelect from "@/components/CountrySelect";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { peopleMessages } from "@/lib/i18n/messages/people";

const messages = mergeMessages(commonMessages, peopleMessages);

/**
 * Country / city / area / postcode picker, shared by customer onboarding step 3
 * and the profile editor.
 *
 * Previously both screens carried their own copy of the dataset AND their own
 * copy of this markup, which is exactly how the two copies drifted apart.
 * Sharing only the data would have left the next fix needing to be made twice.
 *
 * ---------------------------------------------------------------------------
 * WHY <input list> + <datalist> RATHER THAN <select>
 *
 * The list is now ~314 places. A <select> that long is unusable — browser
 * type-ahead is first-letter-only in several engines, and iOS renders it as a
 * 314-row wheel picker.
 *
 * A datalist is a SUGGESTION list, so free text is native. That removes the
 * `city === "OTHER"` sentinel, the `customCity` state and the conditional
 * "enter manually" input from both callers — this change deletes state rather
 * than adding it. Keyboard and screen-reader behaviour come from the browser,
 * which matters because there is no hand-rolled combobox in this codebase to
 * copy and no combobox library installed.
 *
 * Accepted trade-offs: the popup cannot be styled, and Safari filters by prefix
 * where Chrome and Firefox filter by substring.
 * ---------------------------------------------------------------------------
 */

export interface LocationValue {
  country: CountryCode;
  city: string;
  area: string;
  postcodes: string[];
}

/**
 * Hoisted and memoised on `country` alone.
 *
 * If this lived inline in the parent, its ~314 option nodes would be rebuilt on
 * every keystroke, because the city input updates state on every character.
 * Memoised it renders at most twice per session. The inert option nodes
 * themselves cost nothing - no layout, no paint.
 */
const CityOptions = memo(function CityOptions({ id, country }: { id: string; country: CountryCode }) {
  return (
    <datalist id={id}>
      {listCities(country).map((city) => (
        <option key={city} value={city} />
      ))}
    </datalist>
  );
});

const AreaOptions = memo(function AreaOptions({
  id,
  country,
  city,
}: {
  id: string;
  country: CountryCode;
  city: string;
}) {
  return (
    <datalist id={id}>
      {listAreas(country, city).map((area) => (
        <option key={area} value={area} />
      ))}
    </datalist>
  );
});

export default function LocationPicker({
  value,
  onChange,
  postcodeDraft,
  onPostcodeDraftChange,
  idPrefix = "location",
  hideCountry = false,
  postcodeLabel,
  cityError,
  postcodeError,
}: {
  value: LocationValue;
  onChange: (next: LocationValue) => void;
  postcodeDraft: string;
  onPostcodeDraftChange: (next: string) => void;
  /** Namespaces the input ids and datalist ids so two instances can coexist. */
  idPrefix?: string;
  /** The business service-area picker inherits the country from the business
   * address, so offering a second country select would only invite conflict. */
  hideCountry?: boolean;
  /** Overrides the customer-facing "Postcodes you'd travel to" wording. */
  postcodeLabel?: string;
  cityError?: string;
  postcodeError?: string;
}) {
  const t = useT(messages);
  const { locale } = useLocale();
  const { country, city, area, postcodes } = value;

  const areas = listAreas(country, city);
  const districts = listPostcodeDistricts(country, city, area);
  // Set when Add is pressed on something that is not a postcode for this
  // country (it used to be added anyway: "ZZZZ99999" became the main
  // postcode). The server applies the same rule (src/lib/postcode.ts).
  const [invalidDraft, setInvalidDraft] = useState(false);
  const invalidMessage =
    country === "GB"
      ? t("location.postcodeInvalidGb")
      : country === "TR"
        ? t("location.postcodeInvalidTr")
        : // No known format (most of the world): the sentence without "Example:".
          t("location.postcodeInvalidOther", { example: postcodeExample(country) }).replace(/\s*(Example|Örnek):\s*$/u, "");
  const postcodePlaceholder =
    country === "GB"
      ? t("location.postcodePlaceholderGb")
      : country === "TR"
        ? t("location.postcodePlaceholderTr")
        : postcodeExample(country)
          ? t("location.postcodePlaceholderOther", { example: postcodeExample(country) })
          : undefined;

  const addPostcode = (raw: string) => {
    if (!raw.trim()) return;
    const next = normaliseCustomerPostcode(country, raw);
    if (!next) {
      setInvalidDraft(true);
      return;
    }
    setInvalidDraft(false);
    if (postcodes.includes(next)) {
      onPostcodeDraftChange("");
      return;
    }
    onChange({ ...value, postcodes: [...postcodes, next].slice(0, 10) });
    onPostcodeDraftChange("");
  };

  return (
    <div className="space-y-5">
      <div className={hideCountry ? "hidden" : undefined}>
        <label htmlFor={`${idPrefix}-country`} className="mb-2 block text-sm font-semibold">
          {t("location.country")}
        </label>
        {/* Every country in the world (src/lib/worldCountries.ts), searchable. */}
        <CountrySelect
          id={`${idPrefix}-country`}
          label={t("location.country")}
          value={country}
          locale={locale}
          onChange={(nextCountry) => {
            // Changing country invalidates every downstream choice.
            onChange({ country: nextCountry as CountryCode, city: "", area: "", postcodes: [] });
            onPostcodeDraftChange("");
          }}
        />
      </div>

      <div>
        <label htmlFor={`${idPrefix}-city`} className="mb-2 block text-sm font-semibold">
          {t("location.city")}
        </label>
        <input
          id={`${idPrefix}-city`}
          list={`${idPrefix}-city-options`}
          value={city}
          onChange={(event) => onChange({ ...value, city: event.target.value, area: "", postcodes: [] })}
          placeholder={t("location.cityPlaceholder")}
          autoComplete="off"
          className="w-full rounded-xl border border-gray-200 px-4 py-3"
          required
        />
        <CityOptions id={`${idPrefix}-city-options`} country={country} />
        <FieldError message={cityError} />
        <p className="mt-1.5 text-xs text-gray-500">{t("location.anywhere")}</p>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-area`} className="mb-2 block text-sm font-semibold">
          {t("location.area")} <span className="font-normal text-gray-500">{t("location.optional")}</span>
        </label>
        <input
          id={`${idPrefix}-area`}
          list={`${idPrefix}-area-options`}
          value={area}
          // Canonicalised on blur so a legacy spelling picked up from a saved
          // profile heals to the name /discover actually filters on.
          onBlur={() => onChange({ ...value, area: canonicalAreaName(area) })}
          onChange={(event) => onChange({ ...value, area: event.target.value })}
          placeholder={areas.length > 0 ? t("location.areaPlaceholderChoose") : t("location.areaPlaceholderType")}
          autoComplete="off"
          className="w-full rounded-xl border border-gray-200 px-4 py-3"
        />
        <AreaOptions id={`${idPrefix}-area-options`} country={country} city={city} />
        {city && areas.length === 0 && (
          <p className="mt-1.5 text-xs text-gray-500">{t("location.noDistrictList", { city })}</p>
        )}
      </div>

      <div>
        <label htmlFor={`${idPrefix}-postcode`} className="mb-2 block text-sm font-semibold">
          {postcodeLabel || (
            <>
              {t("location.postcodesTravel")} <span className="font-normal text-gray-500">{t("location.optional")}</span>
            </>
          )}
        </label>

        {/* Only rendered when there is something to suggest. An empty select
            whose sole option is "Other…" is worse than no select at all. */}
        {districts.length > 0 && (
          <select
            aria-label={t("location.suggestedDistricts")}
            value=""
            onChange={(event) => addPostcode(event.target.value)}
            className="mb-2 w-full rounded-xl border border-gray-200 bg-white px-4 py-3"
          >
            <option value="">{t("location.suggestedFor", { place: area || city })}</option>
            {districts.map((district) => (
              <option key={district} value={district}>
                {district}
              </option>
            ))}
          </select>
        )}

        <div className="flex gap-2">
          <input
            id={`${idPrefix}-postcode`}
            value={postcodeDraft}
            onChange={(event) => {
              setInvalidDraft(false);
              onPostcodeDraftChange(event.target.value);
            }}
            aria-invalid={invalidDraft || Boolean(postcodeError) || undefined}
            aria-describedby={invalidDraft || postcodeError ? `${idPrefix}-postcode-error` : undefined}
            autoComplete="postal-code"
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addPostcode(postcodeDraft);
              }
            }}
            placeholder={postcodePlaceholder}
            className="min-w-0 flex-1 rounded-xl border border-gray-200 px-4 py-3"
          />
          <button
            type="button"
            onClick={() => addPostcode(postcodeDraft)}
            disabled={!postcodeDraft.trim()}
            className="rounded-xl border border-gray-200 px-5 text-sm font-semibold transition disabled:opacity-40 btn-hover"
          >
            {t("action.add")}
          </button>
        </div>

        <FieldError id={`${idPrefix}-postcode-error`} message={invalidDraft ? invalidMessage : postcodeError} />


        {postcodes.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {postcodes.map((entry) => (
              <span
                key={entry}
                className="inline-flex items-center gap-1.5 rounded bg-gray-100 px-3 py-1.5 text-sm font-semibold text-gray-700"
              >
                {entry}
                <button
                  type="button"
                  aria-label={t("location.removePostcode", { code: entry })}
                  onClick={() => onChange({ ...value, postcodes: postcodes.filter((p) => p !== entry) })}
                  className="text-gray-500 transition hover:text-black"
                >
                  <X size={14} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
