"use client";

import { formatServicePrice } from "@/lib/i18n/format";
import dynamic from "next/dynamic";
import { searchEquals, searchIncludes } from "@/lib/textSearch";
import Image from "next/image";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import { jobsOfferedTo } from "@/lib/jobs";
import { jobsMessages } from "@/lib/i18n/messages/jobs";
import { useEffect, useMemo, useRef, useState } from "react";
import { BadgeCheck, Building2, CalendarClock, Filter, List, Map, MapPin, RotateCcw, Search, Star, Zap } from "lucide-react";
import { searchCategoryOptions } from "@/lib/searchCategories";
import { londonBoroughs } from "@/lib/constants";
import { mapsBrowserKey, mapsEnabled } from "@/lib/mapsKey";
import { mapboxToken } from "@/lib/mapbox";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { optimizableImageSrc } from "@/lib/businessImages";
import { getAppCheckHeader } from "@/lib/appCheck";
import { trackSearchResultsViewed } from "@/lib/analytics";
import { bestOffPeakPercent } from "@/lib/offPeakDiscounts";
import { useLocale, useT } from "@/context/LocaleContext";
import { cityDisplayName } from "@/lib/locations";
import { businessPath } from "@/lib/businessPath";
import type { HomeT } from "@/lib/i18n/messages/home";
import {
  availabilityLabelKeys,
  categoryLabelKey,
  deliveryModeKeys,
  homeMessages,
  matchReasonKeys,
  matchReasonText,
} from "@/lib/i18n/messages/home";
import { businessAuthMessages } from "@/lib/i18n/messages/businessAuth";
import { languageDisplayName } from "@/lib/languageNames";
import { fetchPublicBusinesses } from "@/lib/publicBusinessesClient";

const DiscoverMap = dynamic(() => import("@/components/DiscoverMap"), { ssr: false });
const londonBoroughNames = Object.keys(londonBoroughs);

type PublicBusiness = {
  id: string;
  slug: string;
  name: string;
  primaryCategory: string;
  /** Owner's own description when the type is "Other" (display only). */
  otherCategory: string;
  customCategories: string[];
  serviceCategories: string[];
  profileImage: string;
  rating: number;
  ratingCount: number;
  googleRating: { rating: number; ratingCount: number; mapsUri: string } | null;
  borough: string;
  area: string;
  postcode: string;
  city: string;
  lat: number | null;
  lng: number | null;
  verified: boolean;
  trustState: string;
  startingPriceMinor: number | null;
  startingServiceName: string;
  currency: string;
  deliveryModes: string[];
  nextAvailabilityLabel: string;
  matchReasons: string[];
  /** Codes from /api/recommendations, said in the reader's language (r54 E14). */
  matchReasonCodes: { code: string; value?: string }[];
  isPromoted: boolean;
  /** Biggest quiet-time (off-peak) discount the business offers, 0 for none. */
  quietPercent: number;
  /** Category this business bought a paid top slot in, or "" for none. */
  promotedCategory: string;
};

// A free cheapest service reads "Free", never "£0" (r28, formatServicePrice).
function formatPrice(amountMinor: number, currency: string, freeLabel: string) {
  return formatServicePrice(amountMinor, currency, freeLabel);
}

/**
 * Translate a stored value for DISPLAY only. The English string stays the query
 * parameter, the filter comparison and the value held in state.
 */
function categoryLabel(t: HomeT, value: string) {
  const key = categoryLabelKey(value);
  return key ? t(key) : value;
}

/**
 * /api/businesses computes availabilityLabel() server-side in English. Until it
 * returns a code, the four known strings are mapped here; anything else renders
 * exactly as the API sent it.
 */
function availabilityText(t: HomeT, label: string) {
  const key = availabilityLabelKeys[label];
  return key ? t(key) : label;
}

// Same trick as availabilityText: the normalizer keeps the English sentinel
// (the search box filters on business.name), so the swap to copy happens here,
// at the render site.
function providerName(t: HomeT, name: string) {
  return name === "Beauty provider" ? t("listing.unnamedProvider") : name;
}

function QuietTimeBadge({ percent, className = "" }: { percent: number; className?: string }) {
  const t = useT(homeMessages);
  if (percent <= 0) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded bg-black px-2.5 py-1 text-xs font-bold text-accent ${className}`}>
      <Zap size={12} aria-hidden="true" /> {t("listing.quietTime", { percent })}
    </span>
  );
}

function listingHref(business: PublicBusiness, date: string) {
  return businessPath(business) + (date ? "?date=" + encodeURIComponent(date) : "");
}

function MapListingCard({ business, date, selected, onSelect }: { date: string; business: PublicBusiness; selected: boolean; onSelect: () => void }) {
  const t = useT(homeMessages);
  return (
    <article className={`overflow-hidden rounded-2xl border-2 bg-white transition ${selected ? "border-accent shadow-lg shadow-accent/15" : "border-transparent shadow-sm hover:border-gray-200"}`} aria-label={selected ? t("discover.listing.ariaSelected", { name: providerName(t, business.name) }) : t("discover.listing.aria", { name: providerName(t, business.name) })}>
      <button type="button" onClick={onSelect} aria-pressed={selected} className="block w-full text-left">
        <div className="flex gap-4 p-4">
          <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-gray-100">
            {business.profileImage ? <Image src={business.profileImage} alt={providerName(t, business.name)} fill sizes="96px" className="object-cover" unoptimized /> : <Image src="/hero.jpg" alt="" fill sizes="96px" className="object-cover" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><p className="flex items-center gap-2 truncate text-xs font-bold uppercase tracking-wider text-accent-ink">{business.otherCategory || categoryLabel(t, business.primaryCategory)}{business.isPromoted ? <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-gray-600">{t("listing.promoted")}</span> : null}</p><h2 className="mt-1 truncate text-lg font-bold text-black">{providerName(t, business.name)}</h2></div>
              {selected ? <span className="shrink-0 rounded bg-accent px-2 py-1 text-xs font-extrabold uppercase tracking-wide text-black">{t("discover.listing.selected")}</span> : null}
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-600"><MapPin size={13} className="shrink-0 text-accent-ink" /> <span className="truncate">{[business.city || business.borough, business.postcode].filter(Boolean).join(", ") || t("listing.serviceArea")}</span></p>
            {business.quietPercent > 0 ? <div className="mt-2"><QuietTimeBadge percent={business.quietPercent} className="!px-2 !py-0.5 !text-xs" /></div> : null}
            <div className="mt-3 flex items-center justify-between gap-3 text-xs"><span><span className="text-gray-500">{t("discover.listing.from")} </span><strong>{business.startingPriceMinor !== null ? formatPrice(business.startingPriceMinor, business.currency, t("home.business.freePrice")) : t("listing.seeServices")}</strong></span><span className="truncate font-semibold text-gray-600">{availabilityText(t, business.nextAvailabilityLabel)}</span></div>
          </div>
        </div>
      </button>
      <Link href={listingHref(business, date)} className="block border-t border-gray-100 px-4 py-3 text-center text-sm font-bold text-gray-900 btn-hover">{t("listing.viewServices")}</Link>
    </article>
  );
}

// "supplier" was the odd one out - the rest of the product says provider.
function emptyStateCopy(t: HomeT, category: string) {
  if (category !== "All") {
    const label = categoryLabel(t, category);
    return {
      headline: t("discover.empty.category.title", { category: label }),
      line: t("discover.empty.category.body", { category: label }),
    };
  }
  return {
    headline: t("discover.empty.all.title"),
    line: t("discover.empty.all.body"),
  };
}

export default function DiscoverPage() {
  const t = useT(homeMessages);
  const tJobs = useT(jobsMessages);
  const { locale } = useLocale();
  // Match reasons in the reader's language (r54 E14): codes when the API
  // sends them, else the fixed English sentences we have keys for.
  const reasonLabels = (business: { matchReasons: string[]; matchReasonCodes: { code: string; value?: string }[] }): string[] =>
    business.matchReasonCodes.length > 0
      ? business.matchReasonCodes.map((reason) => matchReasonText(reason, t, {
          locale,
          category: (value) => categoryLabel(t, value),
          language: (value) => languageDisplayName(value, locale),
          access: (value) => (businessAuthMessages[locale === "tr" ? "tr" : "en"] as Record<string, string>)[`accessibility.${value}`] ?? value,
          city: (value) => cityDisplayName(value, locale),
        }))
      : business.matchReasons.map((reason) => (matchReasonKeys[reason] ? t(matchReasonKeys[reason]) : reason));
  const [businessSearch, setBusinessSearch] = useState("");
  const [date, setDate] = useState("");
  const [category, setCategory] = useState("All");
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");
  const [postcode, setPostcode] = useState("");
  const [minRating, setMinRating] = useState("0");
  const [businesses, setBusinesses] = useState<PublicBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const recommendedMode = false;
  const [showFilters, setShowFilters] = useState(false);
  // On a phone the six filter fields would push results far below the fold,
  // so they sit behind a toggle there (always visible from md up).
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const [selectedMapBusinessId, setSelectedMapBusinessId] = useState("");
  const [fetchAttempt, setFetchAttempt] = useState(0);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [publicCities, setPublicCities] = useState<string[]>([]);
  const selectedListingRef = useRef<HTMLDivElement | null>(null);
  // Respect the ENABLED flag here too (this page used to read only the key,
  // so flipping the flag off never disabled the busiest map).
  const mapApiKey = mapsEnabled() ? mapsBrowserKey() : "";
  // r48: Mapbox first (NEXT_PUBLIC_MAPBOX_TOKEN), then the Google marker map.
  // With neither, the page opens on the list and the map view is a calm note.
  const hasMap = Boolean(mapboxToken() || mapApiKey);

  // r34 (B9): the map mounts once the browser is idle, after the listings -
  // same box meanwhile, so nothing moves. r48: Mapbox GL JS itself is only
  // fetched once that box is on screen (see DiscoverMap).
  const [mapIdle, setMapIdle] = useState(false);
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(() => setMapIdle(true), { timeout: 2500 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(() => setMapIdle(true), 1200);
    return () => window.clearTimeout(handle);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const day = params.get("date") || "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))) setDate(day);
    setCategory(params.get("category") || "All");
    setBusinessSearch(params.get("business") || "");
    setCity(params.get("city") || "");
    setArea(params.get("area") || params.get("borough") || "");
    setPostcode(params.get("postcode") || "");
    // Phones start on the list (the map is one tap away); so does every
    // screen when no map can be drawn.
    if (!hasMap || window.matchMedia("(max-width: 1023px)").matches) setShowMap(false);
  }, [hasMap]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/locations")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (cancelled || !payload || !Array.isArray(payload.cities)) return;
        if (Array.isArray(payload.categories)) setCustomCategories(payload.categories);
        setPublicCities(payload.cities.map((entry: { name?: unknown }) => (typeof entry?.name === "string" ? entry.name : "")).filter(Boolean));
      })
      .catch(() => { /* no suggestions; the name/town search still works */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function fetchBusinesses() {
      setLoading(true);
      setLoadError(false);
      try {
        const recommended = new URLSearchParams(window.location.search).get("recommended") === "1";
        const token = recommended ? await getSupabaseAccessToken() : null;
        let source: unknown;
        if (recommended) {
          const response = await fetch("/api/recommendations", {
            method: "POST",
            headers: token ? { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) } : {},
          });
          if (!response.ok) throw new Error("Could not load providers.");
          source = (await response.json()).recommendations;
        } else {
          // The listing is paged; discover filters and maps the whole set.
          source = await fetchPublicBusinesses();
        }
        const normalized = (Array.isArray(source) ? source : []).map((data: Record<string, any>) => ({
          id: String(data.id),
          slug: typeof data.slug === "string" ? data.slug : "",
          name: data.businessName || "Beauty provider",
          primaryCategory: data.primaryCategory || "Beauty",
          otherCategory: typeof data.otherCategory === "string" ? data.otherCategory : "",
          customCategories: Array.isArray(data.customCategories) ? data.customCategories : [],
          serviceCategories: Array.isArray(data.serviceCategories) ? data.serviceCategories : [],
          profileImage: data.logo || data.headerImage || "",
          rating: Number(data.rating || 0),
          ratingCount: Number(data.ratingCount || 0),
          // Already gated server-side: present only while the business has no
          // platform reviews and its Google snapshot is fresh.
          googleRating: data.googleRating || null,
          borough: data.borough || "",
          area: data.area || "",
          postcode: data.postcode || "",
          city: data.city || data.borough || "",
          lat: typeof data.latitude === "number" ? data.latitude : null,
          lng: typeof data.longitude === "number" ? data.longitude : null,
          verified: data.verified === true,
          trustState: data.trustState || "contact_pending",
          startingPriceMinor: typeof data.startingPriceMinor === "number" ? data.startingPriceMinor : null,
          startingServiceName: data.startingServiceName || "",
          currency: data.currency || "GBP",
          deliveryModes: Array.isArray(data.deliveryModes) ? data.deliveryModes : [],
          // Deliberately the English default the API itself uses: it is
          // translated at the render site by availabilityText().
          nextAvailabilityLabel: data.nextAvailabilityLabel || "View available times",
          matchReasons: Array.isArray(data.matchReasons) ? data.matchReasons : [],
          matchReasonCodes: Array.isArray(data.matchReasonCodes) ? data.matchReasonCodes : [],
          isPromoted: data.isPromoted === true,
          quietPercent: bestOffPeakPercent(data.offPeakDiscounts),
          promotedCategory: typeof data.promotedCategory === "string" ? data.promotedCategory : "",
        }));
        if (!cancelled) setBusinesses(normalized);
      } catch {
        if (!cancelled) {
          setLoadError(true);
          setBusinesses([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchBusinesses();
    return () => { cancelled = true; };
  }, [fetchAttempt]);

  const categoryOptions = useMemo(() => searchCategoryOptions([
    ...customCategories, ...businesses.flatMap(b => [b.otherCategory, ...b.customCategories]),
  ]), [businesses, customCategories]);
  const filteredBusinesses = useMemo(() => {
    const postcodeText = postcode.trim().replace(/\s+/g, "").toLowerCase();
    const businessText = businessSearch.trim();
    const matches = businesses.filter((business) => {
      // Turkish-aware and accent/case-insensitive (QA H9); the name search
      // also finds the town or area typed into it ("istanbul").
      const matchesBusiness = !businessText || searchIncludes([business.name, business.city, business.area, business.borough, business.primaryCategory, business.otherCategory, ...business.customCategories, ...business.serviceCategories].join(" "), businessText);
      const matchesCategory = category === "All" || searchEquals(business.primaryCategory, category) || searchEquals(business.otherCategory, category) || [...business.serviceCategories, ...business.customCategories].some(value => searchEquals(value, category));
      const matchesCity = !city || searchEquals(business.city, city);
      const matchesArea = !area || searchEquals(business.area, area) || searchEquals(business.borough, area);
      const matchesPostcode = !postcodeText || business.postcode.replace(/\s+/g, "").toLowerCase().startsWith(postcodeText);
      return matchesBusiness && matchesCategory && matchesCity && matchesArea && matchesPostcode && business.rating >= Number(minRating);
    });
    // A paid category slot only applies inside the category it was bought for,
    // so it is ranked here rather than in the API's global sort. The API's
    // existing order (homepage slot, then search boost) is otherwise preserved.
    if (category === "All") return matches;
    return matches.toSorted(
      (a, b) => Number(b.promotedCategory === category) - Number(a.promotedCategory === category)
    );
  }, [area, businessSearch, businesses, category, city, minRating, postcode]);

  // City dropdown: only cities with at least one PUBLISHED listing, from
  // /api/locations (src/lib/publicCities.ts) - never a baseline list, and
  // never derived from this page's result set (in "recommended" mode that is
  // a personal shortlist). A city carried in the URL is kept as an option so
  // the select does not render blank while its filter applies.
  // Area + Postcode follow a strict city-first cascade:
  // no options until a city is chosen, then only that city's areas/postcodes.
  const cityOptions = useMemo(() => {
    const names = [...publicCities];
    if (city && !names.some((name) => searchEquals(name, city))) names.push(city);
    return names.sort((a, b) => a.localeCompare(b));
  }, [publicCities, city]);
  // The option a ?city= in any spelling ("istanbul") selects ("Istanbul").
  const citySelectValue = (city && cityOptions.find((name) => searchEquals(name, city))) || city;
  const areaOptions = useMemo(() => {
    if (!city) return [];
    const names = new Set<string>();
    if (searchEquals(city, "London")) londonBoroughNames.forEach((name) => names.add(name));
    businesses.forEach((business) => {
      // Spelling-blind, like the city filter: the option may be the curated
      // "Istanbul" while a listing stores "İstanbul" (publicCities.ts).
      if (!searchEquals(business.city, city)) return;
      if (business.area) names.add(business.area);
    });
    // An area carried in from the homepage search may not be in the known list;
    // without an option the select renders blank while the filter still applies.
    if (area) names.add(area);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [businesses, city, area]);
  const postcodeOptions = useMemo(() => {
    if (!city) return [];
    const codes = new Set<string>();
    if (searchEquals(city, "London")) {
      // Scope to the selected borough's districts when one is chosen, else the
      // union of every London district.
      const districts = area && londonBoroughs[area] ? londonBoroughs[area] : Object.values(londonBoroughs).flat();
      districts.forEach((code) => codes.add(code));
    }
    businesses.forEach((business) => {
      if (!searchEquals(business.city, city)) return;
      if (area && !searchEquals(business.area, area) && !searchEquals(business.borough, area)) return;
      if (business.postcode) codes.add(business.postcode);
    });
    return [...codes].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [businesses, city, area]);

  useEffect(() => {
    if (loading || loadError) return;
    trackSearchResultsViewed({ resultCount: filteredBusinesses.length, category, hasLocation: Boolean(city || area || postcode.trim()), recommended: recommendedMode });
  }, [area, category, city, filteredBusinesses.length, loadError, loading, postcode, recommendedMode]);

  const activeFilters = [
    businessSearch.trim() ? { label: businessSearch.trim(), clear: () => setBusinessSearch("") } : null,
    category !== "All" ? { label: categoryLabel(t, category), clear: () => setCategory("All") } : null,
    city ? { label: city, clear: () => { setCity(""); setArea(""); setPostcode(""); } } : null,
    area ? { label: area, clear: () => { setArea(""); setPostcode(""); } } : null,
    // Plain toUpperCase, never the Turkish locale: a postcode is data.
    postcode ? { label: postcode.toUpperCase(), clear: () => setPostcode("") } : null,
    Number(minRating) > 0 ? { label: t("discover.filters.ratingChip", { rating: minRating }), clear: () => setMinRating("0") } : null,
  ].filter(Boolean) as { label: string; clear: () => void }[];
  const mappableBusinesses = filteredBusinesses.filter((business): business is PublicBusiness & { lat: number; lng: number } => business.lat !== null && business.lng !== null);
  const unmappedCount = filteredBusinesses.length - mappableBusinesses.length;
  const mapPins = mappableBusinesses.map((business) => ({
    id: business.id,
    name: providerName(t, business.name),
    primaryCategory: business.primaryCategory,
    otherCategory: business.otherCategory,
    borough: business.borough,
    postcode: business.postcode,
    lat: business.lat,
    lng: business.lng,
    href: listingHref(business, date),
  }));

  useEffect(() => {
    if (selectedMapBusinessId && !filteredBusinesses.some((business) => business.id === selectedMapBusinessId)) setSelectedMapBusinessId("");
  }, [filteredBusinesses, selectedMapBusinessId]);

  useEffect(() => {
    // Desktop: the list is its own scroll box beside the map, so bring the
    // card into it. Phones: the list is the page, and jumping the page away
    // from the map would lose the popup the customer just opened.
    if (selectedMapBusinessId && window.matchMedia("(min-width: 1024px)").matches) selectedListingRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedMapBusinessId]);

  return (
    <main className="studio-discover min-h-screen bg-cream">
      <section className="container-page py-8 md:py-14">
        <div className="mb-6 flex flex-col justify-between gap-4 md:mb-10 md:flex-row md:items-end">
          <div>
            <p className="eyebrow mb-3">{t("discover.eyebrow")}</p>
            <h1 className="t-h1">{recommendedMode ? t("discover.title.recommended") : t("discover.title.default")}</h1>
            <p className="section-lede hidden md:block">{t("discover.subtitle")}</p>
          </div>
          <div role="group" className="flex shrink-0 rounded border border-black/[.12] bg-white p-1" aria-label={t("discover.view.aria")}>
            <button type="button" onClick={() => setShowMap(false)} aria-pressed={!showMap} className={`flex min-h-11 items-center gap-2 rounded px-4 text-sm font-semibold ${!showMap ? "bg-black text-white" : "text-gray-600"}`}><List size={16} aria-hidden="true" /> {t("discover.view.list")}</button>
            <button type="button" onClick={() => setShowMap(true)} aria-pressed={showMap} className={`flex min-h-11 items-center gap-2 rounded px-4 text-sm font-semibold ${showMap ? "bg-black text-white" : "text-gray-600"}`}><Map size={16} aria-hidden="true" /> {t("discover.view.map")}</button>
          </div>
        </div>

        {date && (
          <button type="button" className="mb-5 inline-flex min-h-11 items-center gap-3 rounded-full border border-accent px-4 text-sm" onClick={() => {
            setDate("");
            const url = new URL(window.location.href);
            url.searchParams.delete("date");
            window.history.replaceState(window.history.state, "", url);
          }}>
            {t("search.preferred")} · {new Date(date + "T12:00:00").toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", {day:"numeric",month:"long"})}
            <span aria-hidden="true">×</span>
          </button>
        )}
        {/* Phones: the filter bar sticks under the header while the results scroll. */}
        <div className="sticky top-[60px] z-20 -mx-6 mb-6 max-h-[calc(100svh-60px)] overflow-y-auto border-y border-black/[.08] bg-white px-6 py-3 md:static md:mx-0 md:max-h-none md:overflow-visible md:rounded-lg md:border md:p-5">
          <button type="button" onClick={() => setShowMobileFilters((value) => !value)} aria-expanded={showMobileFilters} className="flex min-h-12 w-full items-center justify-center gap-2 rounded border border-gray-400 px-5 font-semibold text-ink md:hidden btn-hover">
            <Filter size={17} /> {showMobileFilters ? t("discover.filters.hide") : activeFilters.length ? t("discover.filters.toggleCount", { count: activeFilters.length }) : t("discover.filters.toggle")}
          </button>
          <div className={`${showMobileFilters ? "mt-3 grid" : "hidden md:grid"} gap-3 md:grid-cols-2 xl:grid-cols-[1.1fr_0.9fr_0.9fr_0.8fr_1fr_auto]`}>
            <label className="text-sm font-medium text-gray-700">{t("discover.filters.business")}
              <span className="relative mt-2 block">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
                <input
                  type="text"
                  value={businessSearch}
                  onChange={(event) => setBusinessSearch(event.target.value)}
                  placeholder={t("discover.filters.businessPlaceholder")}
                  className="min-h-12 w-full rounded border border-gray-400 bg-white pl-11 pr-4 text-base font-normal text-ink outline-none focus:border-ink"
                />
              </span>
            </label>
            <label className="text-sm font-medium text-gray-700">{t("search.city")}
              <span className="relative mt-2 block">
                <Building2 className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
                <select
                  value={citySelectValue}
                  onChange={(event) => {
                    // Strict cascade: switching city invalidates the dependent
                    // area + postcode selections.
                    setCity(event.target.value);
                    setArea("");
                    setPostcode("");
                  }}
                  className="min-h-12 w-full appearance-none rounded border border-gray-400 bg-white pl-11 pr-4 text-base font-normal text-ink outline-none focus:border-ink"
                >
                  <option value="">{t("search.allCities")}</option>
                  {cityOptions.map((name) => <option key={name} value={name}>{cityDisplayName(name, locale)}</option>)}
                </select>
              </span>
            </label>
            <label className="text-sm font-medium text-gray-700">{t("search.area")}
              <span className="relative mt-2 block">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
                <select value={area} onChange={(event) => { setArea(event.target.value); setPostcode(""); }} disabled={!city} className="min-h-12 w-full appearance-none rounded border border-gray-400 bg-white pl-11 pr-4 text-base font-normal text-ink outline-none focus:border-ink disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-500">
                  <option value="">{city ? t("search.allAreas") : t("search.selectCityFirst")}</option>
                  {areaOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </span>
            </label>
            <label className="text-sm font-medium text-gray-700">{t("discover.filters.postcode")}
              <select value={postcode} onChange={(event) => setPostcode(event.target.value)} disabled={!city} className="mt-2 min-h-12 w-full appearance-none rounded border border-gray-400 bg-white px-4 text-base font-normal text-ink outline-none focus:border-ink disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-500">
                <option value="">{city ? t("discover.filters.allPostcodes") : t("search.selectCityFirst")}</option>
                {postcodeOptions.map((code) => <option key={code} value={code}>{code}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-gray-700">{t("search.service")}
              <select value={categoryOptions.find(option => searchEquals(option, category)) ?? category} onChange={(event) => setCategory(event.target.value)} className="mt-2 min-h-12 w-full rounded border border-gray-400 bg-white px-4 text-base font-normal text-ink outline-none focus:border-ink">
                <option value="All">{t("search.allServices")}</option>
                {/* The value is the stored English category and must be set
                    explicitly: without it the option's TEXT becomes the value,
                    so a translated label would break every filter. */}
                {categoryOptions.map((item) => <option key={item} value={item}>{categoryLabel(t, item)}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => setShowFilters((value) => !value)} aria-expanded={showFilters} className="flex min-h-12 items-center justify-center gap-2 self-end rounded border border-gray-400 px-5 font-semibold text-ink btn-hover"><Filter size={17} /> {Number(minRating) > 0 ? t("discover.filters.moreOne") : t("discover.filters.more")}</button>
          </div>
          {showFilters ? (
            <div className="mt-4 grid gap-3 border-t border-black/[.08] pt-4 sm:max-w-sm">
              <label className="text-sm font-semibold text-gray-700">{t("discover.filters.minRating")}
                <select value={minRating} onChange={(event) => setMinRating(event.target.value)} className="mt-2 min-h-12 w-full rounded border border-gray-400 bg-white px-4 text-base text-ink outline-none focus:border-ink">
                  {/* The three numeric options are numerals, not copy. */}
                  <option value="0">{t("discover.filters.anyRating")}</option><option value="4">4.0+</option><option value="4.5">4.5+</option><option value="5">5.0</option>
                </select>
              </label>
            </div>
          ) : null}
          {activeFilters.length ? <div className="mt-4 flex flex-wrap gap-2">{activeFilters.map((filter) => <button key={filter.label} type="button" onClick={filter.clear} className="inline-flex min-h-[44px] items-center rounded border border-ink bg-white px-3 text-sm font-medium text-ink btn-hover">{filter.label} <span aria-hidden="true" className="ml-2">×</span></button>)}</div> : null}
        </div>

        {loading ? (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3" aria-live="polite">{[0, 1, 2].map((item) => <div key={item} className="h-96 animate-pulse rounded-3xl bg-gray-200" />)}</div>
        ) : loadError ? (
          <div className="rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
            <RotateCcw className="mx-auto mb-4 text-accent-ink" size={32} />
            <h2 className="text-2xl font-bold">{t("discover.error.title")}</h2>
            <p className="mx-auto mt-3 max-w-md text-gray-600">{t("discover.error.body")}</p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row"><button type="button" onClick={() => setFetchAttempt((value) => value + 1)} className="rounded bg-black px-6 py-3 font-semibold text-white btn-hover">{t("discover.error.retry")}</button><Link href="/offers" className="rounded border border-gray-300 px-6 py-3 font-semibold btn-hover">{t("discover.error.offers")}</Link></div>
          </div>
        ) : !filteredBusinesses.length ? (
          // r43: no results - one calm empty state, at most two actions, and
          // no map (the keyless Google embed showed other salons nearby).
          businesses.length === 0 ? (
            <EmptyState
              title={t("discover.empty.onboarding.title")}
              body={jobsOfferedTo({ city }) ? t("discover.empty.onboarding.body") : t("discover.empty.onboarding.bodyNoJobs")}
              primary={jobsOfferedTo({ city }) ? (
                <Link href={category !== "All" ? `/customer/jobs/new?service=${encodeURIComponent(category)}` : "/customer/jobs/new"} className="btn-rose w-full sm:w-auto">{tJobs("jobs.cta.post")}</Link>
              ) : (
                <Link href="/offers" className="btn-rose w-full sm:w-auto">{t("discover.error.offers")}</Link>
              )}
              secondary={<Link href="/business/start" className="btn-link">{t("discover.listBusiness")}</Link>}
            />
          ) : (() => {
            const { headline, line } = emptyStateCopy(t, category);
            return (
              <EmptyState
                title={headline}
                body={line}
                primary={<button type="button" onClick={() => { setBusinessSearch(""); setCategory("All"); setCity(""); setArea(""); setPostcode(""); setMinRating("0"); }} className="btn-rose w-full sm:w-auto">{t("discover.filters.clear")}</button>}
                secondary={<Link href="/business/start" className="btn-link">{t("discover.listBusiness")}</Link>}
              />
            );
          })()
        ) : showMap ? (
          <div className="overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-5 py-4">
              <p className="font-bold text-black">{t("discover.map.count", { count: mappableBusinesses.length })}</p>
              <p className="mt-1 text-sm text-gray-500">{t("discover.map.hint")}</p>
              {unmappedCount > 0 && mappableBusinesses.length > 0 ? <p className="mt-1 text-sm text-gray-500">{t("discover.map.noLocation", { count: unmappedCount })}</p> : null}
            </div>
            {/* Phones: the map first, a fixed-height panel (one finger scrolls
                the page), then the list as part of the page - no scroll box
                inside a scroll box. Desktop: list (scrolls) beside the map. */}
            <div className="grid lg:grid-cols-[minmax(320px,0.78fr)_minmax(0,1.6fr)]">
              <div className="space-y-3 bg-[#f7f7f7] p-4 lg:order-1 lg:max-h-[62vh] lg:min-h-[420px] lg:overflow-y-auto lg:border-r lg:border-gray-200">
                {filteredBusinesses.map((business) => {
                  const selected = business.id === selectedMapBusinessId;
                  return <div key={business.id} ref={selected ? selectedListingRef : null}><MapListingCard date={date} business={business} selected={selected} onSelect={() => setSelectedMapBusinessId(business.id)} /></div>;
                })}
              </div>
              <div className="order-first h-[50svh] min-h-[320px] border-b border-gray-200 lg:order-2 lg:h-[62vh] lg:min-h-[420px] lg:border-b-0">{mapIdle ? <DiscoverMap businesses={mapPins} apiKey={mapApiKey} selectedBusinessId={selectedMapBusinessId} onSelectBusiness={setSelectedMapBusinessId} /> : <div aria-hidden="true" className="h-full w-full animate-pulse bg-gray-100" />}</div>
            </div>
          </div>
        ) : filteredBusinesses.length ? (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {filteredBusinesses.map((business, index) => (
              <Link href={listingHref(business, date)} key={business.id} className="group overflow-hidden rounded-3xl border border-gray-100 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <div className="relative aspect-[16/10] bg-gray-100">
                  {business.profileImage ? <Image src={business.profileImage} alt={providerName(t, business.name)} fill sizes="(max-width: 768px) 100vw, 288px" className="object-cover transition duration-500 group-hover:scale-105" unoptimized={!optimizableImageSrc(business.profileImage)} loading={index === 0 ? "eager" : "lazy"} fetchPriority={index === 0 ? "high" : "auto"} /> : <Image src="/hero.jpg" alt="" fill sizes="(max-width: 768px) 100vw, 288px" className="object-cover" />}
                  {business.verified ? <span className="absolute left-4 top-4 flex items-center gap-1 rounded bg-white/95 px-3 py-1.5 text-xs font-bold text-gray-900 shadow"><BadgeCheck size={14} className="text-accent-ink" /> {t("listing.verifiedProvider")}</span> : null}
                  {/* Paid placement must be disclosed wherever payment affects ranking. */}
                  {business.isPromoted ? <span className="absolute right-4 top-4 rounded bg-black/75 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-white backdrop-blur-sm">{t("listing.promoted")}</span> : null}
                </div>
                <div className="p-6">
                  <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-wider text-accent-ink">{business.otherCategory || categoryLabel(t, business.primaryCategory)}</p><h2 className="mt-1 text-2xl font-bold text-black">{providerName(t, business.name)}</h2></div>{business.ratingCount ? <span className="flex items-center gap-1 rounded bg-amber-50 px-2.5 py-1 text-sm font-bold text-amber-800"><Star size={14} fill="currentColor" /> {business.rating.toFixed(1)} <span className="font-normal text-amber-700">({business.ratingCount})</span></span> : business.googleRating ? <span className="flex items-center gap-1 rounded bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800"><Star size={13} fill="currentColor" /> {t("listing.googleRating", { rating: business.googleRating.rating.toFixed(1) })} <span className="font-normal text-amber-700">({business.googleRating.ratingCount})</span></span> : <span className="text-xs font-semibold text-gray-500">{t("listing.new")}</span>}</div>
                  <p className="mt-3 flex items-center gap-2 text-sm text-gray-600"><MapPin size={16} className="text-accent-ink" /> {[business.city || business.borough, business.postcode].filter(Boolean).join(", ") || t("listing.serviceArea")}</p>
                  <div className="mt-5 grid grid-cols-2 gap-3 rounded-2xl bg-[#f7f7f7] p-4 text-sm"><div><span className="block text-xs text-gray-500">{t("discover.card.startingFrom")}</span><strong>{business.startingPriceMinor !== null ? formatPrice(business.startingPriceMinor, business.currency, t("home.business.freePrice")) : t("listing.seeServices")}</strong></div><div><span className="block text-xs text-gray-500">{t("discover.card.nextAppointment")}</span><strong className="flex items-center gap-1"><CalendarClock size={14} /> {availabilityText(t, business.nextAvailabilityLabel)}</strong></div></div>
                  {/* No `capitalize` here: the label now arrives already cased
                      from the dictionary, and CSS title-casing would render
                      "At Venue" / "Adrese Geliyor". */}
                  {business.deliveryModes.length ? <div className="mt-4 flex flex-wrap gap-2">{business.deliveryModes.map((mode) => <span key={mode} className="rounded border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-600">{deliveryModeKeys[mode] ? t(deliveryModeKeys[mode]) : mode}</span>)}</div> : null}
                  {/* Only the fixed reasons have a key; the interpolated ones
                      ("2.4 km away") still arrive as English sentences. */}
                  {reasonLabels(business).length ? <div className="mt-4 flex flex-wrap gap-2">{reasonLabels(business).map((reason) => <span key={reason} className="rounded bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-800">{reason}</span>)}</div> : null}
                  {business.quietPercent > 0 ? <div className="mt-4"><QuietTimeBadge percent={business.quietPercent} /></div> : null}
                  <span className="mt-5 block rounded bg-black px-5 py-3 text-center font-semibold text-white transition group-hover:bg-accent group-hover:text-black">{t("listing.viewServices")}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : null}
      </section>
    </main>
  );
}
