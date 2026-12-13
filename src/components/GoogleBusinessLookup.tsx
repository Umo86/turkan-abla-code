"use client";

import { useRef, useState } from "react";
import { useJsApiLoader, Autocomplete } from "@react-google-maps/api";
import { Search, Check } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { peopleMessages } from "@/lib/i18n/messages/people";
import { googlePeriodsToDayHours } from "@/lib/googlePlaces";
import { mapsBrowserKey, mapsEnabled } from "@/lib/mapsKey";
import type { DayHours } from "@/lib/availability";

const libraries: "places"[] = ["places"];

// Shared paste-tolerant readers - see src/lib/mapsKey.ts for the outage story.
const MAPS_ENABLED = mapsEnabled();
const MAPS_API_KEY = mapsBrowserKey();

/**
 * The pieces of a Google Business listing the onboarding wizard can prefill.
 * Everything is optional - Places rarely returns a complete record - and every
 * field remains editable after selection, so a wrong or partial match costs the
 * business nothing.
 */
export interface GoogleBusinessDetails {
  name: string;
  phone: string;
  streetAddress: string;
  city: string;
  localArea: string;
  postcode: string;
  /** "GB" | "TR" when Google returned one of the supported countries, else "". */
  countryCode: string;
  latitude: number | null;
  longitude: number | null;
  /**
   * The stable Google identity - the ONLY thing the server accepts about the
   * listing. Rating numbers are deliberately never read here (see the fields
   * list below); the server fetches them itself from this id.
   */
  placeId: string;
  website: string;
  /** Google's one-line address, used where the app stores a free-text address. */
  formattedAddress: string;
  /** Already mapped to the app's DayHours; null when Google lists no hours. */
  hours: DayHours[] | null;
}

interface GoogleBusinessLookupProps {
  onSelect: (details: GoogleBusinessDetails) => void;
  /** "control" matches the onboarding form's .label/.control classes. */
  variant?: "control" | "boxed";
}

function componentOf(place: google.maps.places.PlaceResult, type: string): string {
  return place.address_components?.find((c) => c.types.includes(type))?.long_name || "";
}

/**
 * "Find your business on Google" - an establishment search that prefills the
 * whole business profile (name, phone, address, coordinates) from the selected
 * Google Business listing.
 *
 * Renders nothing when Maps is not configured: manual entry is the permanent
 * fallback, not a degraded mode, so a missing production key can never block
 * onboarding. Same gating and loader id as LocationFields/DiscoverMap - all
 * three share one script tag.
 */
export default function GoogleBusinessLookup({ onSelect, variant = "control" }: GoogleBusinessLookupProps) {
  // Every hook runs before the `!ready` early return - bailing out above a hook
  // would change the hook count between renders.
  const t = useT(peopleMessages);
  const { isLoaded } = useJsApiLoader({ id: "google-map-script", googleMapsApiKey: MAPS_API_KEY, libraries });
  const ready = MAPS_ENABLED && !!MAPS_API_KEY && isLoaded;

  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);
  const [query, setQuery] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [importedHours, setImportedHours] = useState(false);

  if (!ready) return null;

  const handlePlaceChanged = () => {
    const place = autocompleteRef.current?.getPlace();
    // A raw Enter press (no suggestion picked) returns a stub with just `name`.
    if (!place?.address_components && !place?.geometry) return;

    const streetNumber = componentOf(place, "street_number");
    const route = componentOf(place, "route");
    const countryShort = place.address_components?.find((c) => c.types.includes("country"))?.short_name || "";
    const location = place.geometry?.location || null;

    const details: GoogleBusinessDetails = {
      name: place.name || "",
      phone: place.formatted_phone_number || "",
      streetAddress: [streetNumber, route].filter(Boolean).join(" "),
      // postal_town is the GB convention; TR listings use locality. Either can
      // be missing on rural listings, so fall through the admin levels.
      city: componentOf(place, "postal_town") || componentOf(place, "locality") || componentOf(place, "administrative_area_level_1"),
      localArea: componentOf(place, "sublocality") || componentOf(place, "sublocality_level_1") || componentOf(place, "neighborhood"),
      postcode: componentOf(place, "postal_code"),
      countryCode: countryShort === "GB" || countryShort === "TR" ? countryShort : "",
      latitude: location ? location.lat() : null,
      longitude: location ? location.lng() : null,
      placeId: place.place_id || "",
      website: place.website || "",
      formattedAddress: place.formatted_address || "",
      hours: googlePeriodsToDayHours(place.opening_hours?.periods),
    };
    setSelectedName(details.name);
    setImportedHours(details.hours !== null);
    setQuery("");
    onSelect(details);
  };

  const isBoxed = variant === "boxed";
  const inputClass = isBoxed
    ? "w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-accent outline-none"
    : "control";

  return (
    <div className="rounded-2xl border border-gray-200 bg-[#f7f7f7] p-4">
      <label className="label flex items-center gap-2">
        <Search size={15} /> {t("googleLookup.label")}
      </label>
      <Autocomplete
        onLoad={(instance) => { autocompleteRef.current = instance; }}
        onPlaceChanged={handlePlaceChanged}
        options={{
          types: ["establishment"],
          componentRestrictions: { country: ["gb", "tr"] },
          // Only ask for what we use - Place Details bills per field.
          // TRUST RULE: "rating"/"user_ratings_total" must NEVER be requested
          // here. A client-sourced rating is forgeable; the server fetches the
          // numbers itself from place_id (googlePlacesServer.ts). Pinned by test.
          fields: [
            "name",
            "formatted_phone_number",
            "formatted_address",
            "address_components",
            "geometry",
            "place_id",
            "website",
            "opening_hours",
          ],
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("googleLookup.placeholder")}
          className={inputClass}
        />
      </Autocomplete>
      {selectedName ? (
        <>
          <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-green-700">
            <Check size={14} /> {t("googleLookup.using", { name: selectedName })}
          </p>
          {importedHours && (
            <p className="mt-1 text-xs text-gray-600">{t("googleLookup.importedHours")}</p>
          )}
        </>
      ) : (
        <p className="mt-2 text-xs text-gray-500">{t("googleLookup.hint")}</p>
      )}
    </div>
  );
}
