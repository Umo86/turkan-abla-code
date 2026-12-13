/**
 * Who a customer can book at a business (QA H1). Import-free so node --test
 * can pin it.
 *
 * Before: the owner was listed only while the business had NO staff, as
 * "Any available professional". The moment one stylist accepted an invite the
 * owner disappeared from the public profile and could not be booked, and with
 * them the "any" option. Decisions taken here (owner decisions, see report):
 *
 *  - The owner stays bookable by default, under their FIRST name (never their
 *    surname or email), with the business's own opening hours and leave.
 *  - Settings > "I take appointments myself" (businesses.settings
 *    .ownerTakesAppointments, default on) takes the owner off the list; when
 *    there are no staff the business itself stays bookable regardless, or no
 *    one could be booked.
 *  - "Any available professional" is offered for a service whenever two or
 *    more people can do it (built on the profile page from the providers;
 *    the booking dialog picks whoever is free at the chosen time).
 */

export type HoursMode = "business" | "custom";

/** Staff hours either follow the business ("business") or are their own. */
export function staffHoursMode(extra: Record<string, unknown> | null | undefined): HoursMode {
  const e = extra && typeof extra === "object" ? extra : {};
  if (e.hoursMode === "business" || e.hoursMode === "custom") return e.hoursMode;
  // Before this setting existed: hours copied at invite time are kept as the
  // person's own (we cannot tell an edited copy from an untouched one); no
  // hours at all always meant "the business's".
  return Array.isArray(e.hours) && e.hours.length > 0 ? "custom" : "business";
}

/**
 * The staff schedule the booking engine should use. `undefined` means "the
 * business's opening hours" (resolveWorkingWindow falls back to them), so a
 * later change to the business hours reaches staff on "Same as business".
 */
export function effectiveStaffHours<H = unknown>(extra: Record<string, unknown> | null | undefined): H[] | undefined {
  const e = extra && typeof extra === "object" ? extra : {};
  if (staffHoursMode(e) === "business") return undefined;
  return Array.isArray(e.hours) ? (e.hours as H[]) : undefined;
}

/**
 * Default ON: only an explicit false takes the owner off the booking list.
 * A solo operator (sign-up step 2 "Just me", settings.soloOperator) is always
 * bookable - there is nobody else to book. /api/account/business-settings
 * keeps the two flags coherent: switching "I take appointments myself" off
 * clears soloOperator.
 */
export function ownerTakesAppointments(settings: Record<string, unknown> | null | undefined): boolean {
  if (!settings || typeof settings !== "object") return true;
  if (settings.soloOperator === true) return true;
  return settings.ownerTakesAppointments !== false;
}

export const ANY_AVAILABLE_ID = "any";
export const ANY_AVAILABLE_NAME = "Any available professional";

export type PoolMember = { id: string | number; name: string; hours?: unknown[]; timeOff?: unknown[] };

/**
 * The providers list for one service on the public profile: the people who
 * offer it, plus an "Any available professional" entry in front when there
 * are two or more. The entry carries the pool; it is never sent to the API as
 * a staff id - the dialog books a real person.
 */
export function withAnyAvailable<P extends { staff: PoolMember; serviceDetails?: { id?: unknown; price?: unknown; duration?: unknown } }>(
  providers: P[]
): P[] {
  const people = providers.filter((p) => String(p.staff.id) !== ANY_AVAILABLE_ID);
  if (people.length < 2) return people;
  // Only people offering the SAME service at the same price and length are
  // interchangeable; otherwise "any" would quote a price someone else charges.
  const key = (p: P) => `${String(p.serviceDetails?.id ?? "")}|${String(p.serviceDetails?.price ?? "")}|${String(p.serviceDetails?.duration ?? "")}`;
  const first = people[0];
  const pool = people.filter((p) => key(p) === key(first));
  if (pool.length < 2) return people;
  return [
    {
      ...first,
      // Same shape as a person (so every page renders it), plus the pool.
      staff: { ...first.staff, id: ANY_AVAILABLE_ID, name: ANY_AVAILABLE_NAME, role: "", avatar: "", hours: [], timeOff: [], pool: pool.map((p) => p.staff) } as P["staff"],
    },
    ...people,
  ];
}

/**
 * The provider a "?book=1&staffId=…&serviceId=…" link points at, back from
 * sign-in or from "confirmed on another device". "any" is not a person: it is
 * found among the service's providers (built by withAnyAvailable), so both the
 * profile page and the /<slug> booking page restore the same choice (r56 R1).
 */
export function findProviderFromQuery<
  S extends { id: string | number; services?: Array<{ id?: unknown; name?: unknown }> },
  P extends { staff: { id: string | number }; serviceDetails: { id?: unknown; name?: unknown } },
>(
  staff: S[],
  groups: Array<{ providers: P[] }>,
  staffId: string | null,
  serviceId: string | null,
): { staff: S | P["staff"]; service: unknown } | null {
  if (!staffId || !serviceId) return null;
  const key = (svc: { id?: unknown; name?: unknown }) => String(svc.id || svc.name);
  if (staffId === ANY_AVAILABLE_ID) {
    const any = groups
      .flatMap((group) => group.providers)
      .find((p) => String(p.staff.id) === ANY_AVAILABLE_ID && key(p.serviceDetails) === serviceId);
    return any ? { staff: any.staff, service: any.serviceDetails } : null;
  }
  const person = staff.find((item) => String(item.id) === staffId);
  const service = person?.services?.find((item) => key(item) === serviceId);
  return person && service ? { staff: person, service } : null;
}
