/**
 * The "Where" line on a business's public page, from what it entered at
 * sign-up (step 4): at the salon, comes to you, or both - and, for a business
 * that travels, the radius around its base town or its districts. Only the
 * PUBLIC fields (src/lib/publicDataSafety.mjs publicMatchingProfile) are
 * read: never a street address.
 *
 * Dependency-free so node --test can load it.
 */
import { MILE_IN_KM, usesMiles } from "./businessOnboarding.ts";

export interface PublicServiceArea {
  atSalon: boolean;
  travels: boolean;
  /** Base town for "within N of <town>"; "" when not given. */
  baseTown: string;
  /** The radius in the country's unit, or null. */
  radius: { value: number; unit: "miles" | "km" } | null;
  /** District codes ("E8", "N16") when no base town is given. */
  areas: string[];
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export function publicServiceArea(matchingProfile: unknown, country: string): PublicServiceArea | null {
  const matching = record(matchingProfile);
  const modes = Array.isArray(matching.deliveryModes) ? (matching.deliveryModes as unknown[]).map(String) : [];
  const atSalon = modes.includes("physical");
  const travels = modes.includes("mobile");
  if (!atSalon && !travels) return null;
  const area = record(matching.serviceArea);
  const baseTown = travels ? String(area.city || "").trim().slice(0, 80) : "";
  const km = Number(matching.serviceRadiusKm);
  const radius = travels && baseTown && Number.isFinite(km) && km > 0
    ? usesMiles(country) ? { value: Math.max(1, Math.round(km / MILE_IN_KM)), unit: "miles" as const } : { value: Math.round(km), unit: "km" as const }
    : null;
  const areas = travels && !baseTown && Array.isArray(area.postcodes) ? [...new Set((area.postcodes as unknown[]).map((code) => String(code).trim()).filter(Boolean))].slice(0, 8) : [];
  return { atSalon, travels, baseTown, radius, areas };
}
