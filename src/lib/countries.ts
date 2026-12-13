import { WORLD_COUNTRIES } from "./worldCountries.ts";

export interface Country {
  code: string;
  name: string;
}

/**
 * Every country in the world (src/lib/worldCountries.ts), English names,
 * sorted by name. Anyone in any country may sign up (owner decision,
 * 5 Dec 2026), so the pickers and the display lookups read the same list.
 */
export const COUNTRIES: Country[] = WORLD_COUNTRIES
  .map((c) => ({ code: c.code, name: c.name.en }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Kept as an alias: every country is supported. */
export const SUPPORTED_COUNTRIES: Country[] = COUNTRIES;

export function countryName(code: string): string {
  return COUNTRIES.find((c) => c.code === code)?.name || code;
}
