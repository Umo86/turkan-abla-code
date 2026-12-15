"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronDown, MapPin, Scissors, Search } from "lucide-react";
import { searchCategoryOptions } from "@/lib/searchCategories";
import { trackSearchStarted } from "@/lib/analytics";
import { useLocale, useT } from "@/context/LocaleContext";
import { cityDisplayName } from "@/lib/locations";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";

const HomeSearch = createContext({ cities: [] as CityOption[], categories: searchCategoryOptions([]) });
export const useHomeSearch = () => useContext(HomeSearch);

export function HomeSearchProvider({ children }: { children: ReactNode }) {
  const [cities, setCities] = useState<CityOption[]>([]);
  const [categories, setCategories] = useState(() => searchCategoryOptions([]));
  useEffect(() => {
    let cancelled = false;
    fetch("/api/locations")
      .then(response => response.ok ? response.json() : null)
      .then(payload => {
        if (cancelled || !payload) return;
        const cities = Array.isArray(payload.cities) ? payload.cities.filter((option: CityOption) => typeof option?.name === "string" && option.name) : [];
        setCities(cities);
        setCategories(searchCategoryOptions(payload.categories));
      }).catch(() => { /* Standard categories remain available. */ });
    return () => { cancelled = true; };
  }, []);
  return <HomeSearch.Provider value={{cities, categories}}>{children}</HomeSearch.Provider>;
}

// Service and city filter listings. The preferred date opens the salon calendar.
// Cities come ONLY from /api/locations: cities with at least one published
// listing (src/lib/publicCities.ts). No baseline list - with no listings the
// box offers "All cities" alone.
type CityOption = { name: string };

export default function SearchForm() {
  const router = useRouter();
  const t = useT(homeMessages);
  const { locale } = useLocale();
  const [category, setCategory] = useState("");
  const [city, setCity] = useState("");
  const [date, setDate] = useState("");
  const [days, setDays] = useState<string[]>([]);
  const { cities, categories: searchCategories } = useHomeSearch();

  useEffect(() => {
    // Use the visitor's calendar date, including across DST and month changes.
    const now = new Date();
    setDays(Array.from({ length: 14 }, (_, offset) =>
      new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset)).toISOString().slice(0, 10)));
  }, []);

  // The option VALUE stays the stored English category - it is the query
  // parameter and the filter comparison. Only the label is translated.
  const categoryLabel = (value: string) => {
    const key = categoryLabelKey(value);
    return key ? t(key) : value;
  };

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (city) params.set("city", city);
    if (date) params.set("date", date);
    trackSearchStarted({ category: category || "all", hasLocation: Boolean(city) });
    router.push(`/discover${params.size ? `?${params.toString()}` : ""}`);
  };

  const field = "studio-field";
  const select = "h-12 w-full cursor-pointer appearance-none rounded border border-gray-400 bg-white pl-3.5 pr-10 text-base text-ink outline-none transition focus:border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
  const label = "mb-1.5 block text-sm font-medium text-gray-700";
  return (
    <form
      onSubmit={handleSearch}
      className="studio-search text-left text-ink"
      aria-label={t("search.formAria")}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className={field}>
          <Scissors aria-hidden="true" />
          <label htmlFor="home-search-service" className={label}>{t("search.service")}</label>
          <div className="relative">
            <select id="home-search-service" className={select} value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">{t("search.allServices")}</option>
              {searchCategories.map((item) => <option key={item} value={item}>{categoryLabel(item)}</option>)}
            </select>
            <ChevronDown size={18} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-600" aria-hidden="true" />
          </div>
        </div>

        <div className={field}>
          <MapPin aria-hidden="true" />
          <label htmlFor="home-search-city" className={label}>{t("search.city")}</label>
          <div className="relative">
            <select id="home-search-city" value={city} onChange={(event) => setCity(event.target.value)} className={select}>
              <option value="">{t("search.allCities")}</option>
              {cities.map((option) => <option key={option.name} value={option.name}>{cityDisplayName(option.name, locale)}</option>)}
            </select>
            <ChevronDown size={18} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-600" aria-hidden="true" />
          </div>
        </div>

        <div className={field}>
          <CalendarDays aria-hidden="true" />
          <label htmlFor="home-search-date" className={label}>{t("search.date")}</label>
          <div className="relative">
            <select id="home-search-date" value={date} onChange={event => setDate(event.target.value)} className={select}>
              <option value="">{t("search.anyDate")}</option>
              {days.map(day => <option key={day} value={day}>{new Date(day + "T12:00:00").toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "short" })}</option>)}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </div>
        </div>
        <button type="submit" className="btn-rose h-12 w-full sm:w-auto sm:px-7">
          <Search size={18} aria-hidden="true" />
          <span>{t("search.submit")}</span>
        </button>
      </div>
    </form>
  );
}
