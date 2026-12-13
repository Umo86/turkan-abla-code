"use client";

import { useId, useRef } from "react";
import { useJsApiLoader, Autocomplete } from "@react-google-maps/api";
import FieldError from "@/components/FieldError";
import { useLocale, useT } from "@/context/LocaleContext";
import CountrySelect from "@/components/CountrySelect";
import { peopleMessages } from "@/lib/i18n/messages/people";
import { mapsBrowserKey, mapsEnabled } from "@/lib/mapsKey";

const libraries: "places"[] = ["places"];

const MAPS_ENABLED = mapsEnabled();
const MAPS_API_KEY = mapsBrowserKey();

interface LocationFieldsProps {
  country: string;
  onCountryChange: (code: string) => void;
  city: string;
  onCityChange: (value: string) => void;
  localArea: string;
  onLocalAreaChange: (value: string) => void;
  postcode: string;
  onPostcodeChange: (value: string) => void;
  cityRequired?: boolean;
  localAreaRequired?: boolean;
  postcodeRequired?: boolean;
  /** Optional per-field validation messages, rendered in red under the input.
   * Additive: callers that don't validate inline (ProfilePage) pass nothing. */
  cityError?: string;
  localAreaError?: string;
  postcodeError?: string;
  /** "control" matches the business onboarding form's .label/.control classes;
   * "boxed" matches ProfilePage's inline Tailwind utility classes. */
  variant?: "control" | "boxed";
}

// Country -> city -> area/postcode picker used on both the business onboarding
// form and the customer/business "Personal Details" tab. City and postcode
// are always plain text inputs (so manual entry never depends on Google) -
// when the Maps JS SDK is enabled and loads successfully, Places Autocomplete
// progressively enhances them: city suggestions are restricted to the chosen
// country, and postcode/area suggestions are restricted to that country and
// biased toward the chosen city's location (Places has no way to hard-filter
// suggestions to a single city, so this is a location bias, not a strict
// filter).
export default function LocationFields({
  country, onCountryChange, city, onCityChange, localArea, onLocalAreaChange, postcode, onPostcodeChange,
  cityRequired, localAreaRequired, postcodeRequired,
  cityError, localAreaError, postcodeError, variant = "control",
}: LocationFieldsProps) {
  const t = useT(peopleMessages);
  const { locale } = useLocale();
  const { isLoaded } = useJsApiLoader({ id: "google-map-script", googleMapsApiKey: MAPS_API_KEY, libraries });
  const placesReady = MAPS_ENABLED && !!MAPS_API_KEY && isLoaded;

  const cityAutocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);
  const postcodeAutocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);

  const countryLower = country.toLowerCase();

  const handleCityPlaceChanged = () => {
    const place = cityAutocompleteRef.current?.getPlace();
    if (!place) return;
    if (place.formatted_address || place.name) onCityChange(place.name || place.formatted_address || city);
    const location = place.geometry?.location || null;
    if (location && postcodeAutocompleteRef.current) {
      const circle = new google.maps.Circle({ center: location, radius: 20000 });
      postcodeAutocompleteRef.current.setBounds(circle.getBounds() || undefined);
    }
  };

  const handlePostcodePlaceChanged = () => {
    const place = postcodeAutocompleteRef.current?.getPlace();
    if (!place) return;
    const value = place.address_components?.find((c) => c.types.includes("postal_code"))?.long_name || place.formatted_address;
    if (value) onPostcodeChange(value);
  };

  const idBase = useId();
  const isBoxed = variant === "boxed";
  const labelClass = isBoxed ? "block text-sm font-semibold text-gray-700 mb-2" : "label";
  const inputClass = isBoxed
    ? "w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-accent outline-none"
    : "control";

  return (
    <>
      <div>
        <label htmlFor={`${idBase}-country`} className={labelClass}>{t("location.country")}</label>
        {/* Every country in the world (src/lib/worldCountries.ts), searchable. */}
        <CountrySelect id={`${idBase}-country`} label={t("location.country")} value={country} locale={locale} onChange={onCountryChange} />
      </div>
      <div>
        <label htmlFor={`${idBase}-city`} className={labelClass}>{t("location.townOrCity")}</label>
        {placesReady ? (
          <Autocomplete
            onLoad={(instance) => { cityAutocompleteRef.current = instance; }}
            onPlaceChanged={handleCityPlaceChanged}
            options={{ types: ["(cities)"], componentRestrictions: { country: countryLower } }}
          >
            <input id={`${idBase}-city`} autoComplete="address-level2" value={city} onChange={(e) => onCityChange(e.target.value)} required={cityRequired} className={inputClass} />
          </Autocomplete>
        ) : (
          <input id={`${idBase}-city`} autoComplete="address-level2" value={city} onChange={(e) => onCityChange(e.target.value)} required={cityRequired} className={inputClass} />
        )}
        <FieldError message={cityError} />
      </div>
      <div>
        <label htmlFor={`${idBase}-area`} className={labelClass}>{t("location.localArea")}</label>
        <input id={`${idBase}-area`} value={localArea} onChange={(e) => onLocalAreaChange(e.target.value)} required={localAreaRequired} maxLength={80} placeholder={t("location.localAreaPlaceholder")} className={inputClass} />
        <FieldError message={localAreaError} />
        <p className={isBoxed ? "mt-1 text-xs text-gray-500" : "mt-1 text-xs text-gray-500"}>{t("location.localAreaHelp")}</p>
      </div>
      <div>
        <label htmlFor={`${idBase}-postcode`} className={labelClass}>{t("location.postcode")}</label>
        {placesReady ? (
          <Autocomplete
            onLoad={(instance) => { postcodeAutocompleteRef.current = instance; }}
            onPlaceChanged={handlePostcodePlaceChanged}
            options={{ types: ["postal_code"], componentRestrictions: { country: countryLower } }}
          >
            <input id={`${idBase}-postcode`} autoComplete="postal-code" value={postcode} onChange={(e) => onPostcodeChange(e.target.value)} required={postcodeRequired} maxLength={16} className={inputClass} />
          </Autocomplete>
        ) : (
          <input id={`${idBase}-postcode`} autoComplete="postal-code" value={postcode} onChange={(e) => onPostcodeChange(e.target.value)} required={postcodeRequired} maxLength={16} className={inputClass} />
        )}
        <FieldError message={postcodeError} />
      </div>
    </>
  );
}
