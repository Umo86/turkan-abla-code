"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";
import { countryMatchRank, matchesCountryQuery, sortedWorldCountries, worldCountryName } from "@/lib/worldCountries";

/**
 * A searchable country picker for every country in the world
 * (src/lib/worldCountries.ts). The same control on phones and desktops: a
 * button that opens a panel with a search box and a list. The UK and Turkey
 * are pinned first; the rest are alphabetical in the UI language. Typing
 * matches English and Turkish names accent-blind ("turk", "almanya",
 * "germany"), a two-letter code, or a calling code ("+90").
 *
 * Keyboard: Enter/Space/ArrowDown open; in the search box ArrowUp/ArrowDown
 * move, Enter picks, Escape closes and returns focus to the button.
 */
export default function CountrySelect({
  id,
  value,
  onChange,
  locale,
  label,
  invalid = false,
  describedBy,
  placeholder,
  disabled = false,
}: {
  id?: string;
  value: string;
  onChange: (code: string) => void;
  locale: string;
  /** Accessible name when the visible label is elsewhere (else use <label htmlFor={id}>). */
  label?: string;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const t = useT(commonMessages);
  const autoId = useId();
  const buttonId = id ?? `${autoId}-country`;
  const listId = `${buttonId}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const all = useMemo(() => sortedWorldCountries(locale), [locale]);
  // Best matches first ("tür": Türkiye before Avusturya); the list order otherwise.
  const options = useMemo(() => {
    const matches = all.filter((c) => matchesCountryQuery(c, query));
    if (!query.trim()) return matches;
    return matches.map((c, i) => ({ c, i, rank: countryMatchRank(c, query) })).sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ c }) => c);
  }, [all, query]);
  const nameOf = (code: string) => worldCountryName(code, locale);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    searchRef.current?.focus();
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const openPanel = () => {
    if (disabled) return;
    setQuery("");
    const index = all.findIndex((c) => c.code === value);
    setActive(index >= 0 ? index : 0);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };
  const pick = (code: string) => {
    onChange(code);
    close();
  };

  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const choice = options[active];
      if (choice) pick(choice.code);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      close(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        id={buttonId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-field-invalid={invalid ? "true" : undefined}
        aria-describedby={describedBy}
        aria-label={label ? `${label}: ${value ? nameOf(value) : placeholder ?? t("country.choose")}` : undefined}
        onClick={() => (open ? close() : openPanel())}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            openPanel();
          }
        }}
        className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border bg-white px-3 text-left text-base disabled:cursor-not-allowed disabled:bg-gray-50 ${
          invalid ? "border-red-500" : "border-gray-300"
        }`}
      >
        <span className={value ? "truncate text-gray-900" : "truncate text-gray-500"}>{value ? nameOf(value) : placeholder ?? t("country.choose")}</span>
        <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-gray-500" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 border border-gray-300 bg-white shadow-lg">
          <div className="flex items-center gap-2 border-b border-gray-200 px-3 focus-within:bg-gray-50">
            <Search size={16} aria-hidden="true" className="shrink-0 text-gray-500" />
            <input
              ref={searchRef}
              type="search"
              role="combobox"
              aria-label={t("country.search")}
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={options[active] ? `${listId}-${options[active].code}` : undefined}
              placeholder={t("country.search")}
              value={query}
              autoComplete="off"
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onSearchKey}
              className="min-h-[48px] w-full min-w-0 bg-transparent text-base outline-none focus-visible:outline-none"
            />
          </div>
          <ul ref={listRef} id={listId} role="listbox" aria-label={label ?? t("country.choose")} className="max-h-72 overflow-y-auto py-1">
            {options.length === 0 && <li className="px-4 py-3 text-sm text-gray-600">{t("country.noMatch")}</li>}
            {options.map((country, index) => {
              const selected = country.code === value;
              return (
                <li
                  key={country.code}
                  id={`${listId}-${country.code}`}
                  data-index={index}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(country.code)}
                  className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-4 text-base ${index === active ? "bg-accent/15" : ""}`}
                >
                  <span className="min-w-0 truncate">{locale === "tr" ? country.name.tr : country.name.en}</span>
                  <span className="flex shrink-0 items-center gap-2 text-sm text-gray-500">
                    {country.callingCode}
                    {selected && <Check size={16} aria-hidden="true" className="text-ink" />}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
