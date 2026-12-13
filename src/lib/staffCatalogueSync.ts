import { serviceCategories } from "@/lib/constants";
import type { Staff } from "@/context/BusinessContext";

/**
 * Pushes an edited per-staff service list into the REAL catalogue
 * (public.services), which is what bookings and the public profile run on.
 *
 * Works for BOTH callers:
 * - a staff member editing their own services (staff dashboard) - the server
 *   forces staff-created rows to staff_ids = [self];
 * - the business owner editing a team member's services (StaffManager) - the
 *   owner may write any staffIds, so creates carry staffIds: [staffUid].
 *
 * Only rows that belong to the given staff member ALONE are created, updated
 * or deactivated; shared services (empty or multi staff_ids) are the owner's
 * central menu and are never touched here. The profile's display copy is
 * saved separately (/api/staff/self or /api/staff).
 */
export async function syncStaffServicesToCatalogue(
  staffUid: string,
  edited: Staff["services"],
  headers: Record<string, string>
): Promise<Staff["services"]> {
  const listResponse = await fetch("/api/services", { headers });
  const listResult = await listResponse.json();
  if (!listResponse.ok) throw new Error(listResult.error || "Could not load the service catalogue.");
  type CatalogueService = { id: string; name: string; priceMinor: number; durationMinutes: number; category: string; staffIds: string[]; active: boolean };
  const all = (listResult.services || []) as CatalogueService[];
  const theirsAlone = all
    .filter((service) => Array.isArray(service.staffIds) && service.staffIds.length === 1 && service.staffIds[0] === staffUid);

  // Services the SALON owns (shared, or assigned to several people) are not
  // this person's to publish. BusinessContext injects them into every member's
  // list for display, and because their ids are not in `theirsAlone` every
  // save used to fall through to the create branch below - duplicating the
  // whole salon menu into this staff member's own services, again on every
  // single save. Skip them; the owner manages those centrally.
  const sharedIds = new Set(
    all
      .filter((service) => !(Array.isArray(service.staffIds) && service.staffIds.length === 1 && service.staffIds[0] === staffUid))
      .map((service) => service.id)
  );
  const mine = edited.filter((service) => !sharedIds.has(String(service.id)));

  const editedIds = new Set(mine.map((service) => String(service.id)));
  // What the caller should persist afterwards: the same list, but with real
  // catalogue ids in place of the temporary "new-" ones. Without this the
  // profile keeps the placeholder id, which is absent from `theirsAlone` next
  // time round, so the next save creates ANOTHER duplicate row.
  const reconciled: Staff["services"] = [];

  for (const service of mine) {
    const match = theirsAlone.find((row) => row.id === String(service.id));
    const priceMinor = Math.round((Number(service.price) || 0) * 100);
    // The catalogue accepts free-text categories (the staff editor allows
    // custom ones); only an EMPTY category needs a real default - "Other" is
    // not in serviceCategories and breaks the owner dashboard's fixed select.
    const category = String((service as { category?: string }).category || "").trim() || serviceCategories[0];
    if (match) {
      reconciled.push({ ...service, id: match.id });
      const changed = match.name !== service.name || match.priceMinor !== priceMinor || match.durationMinutes !== service.duration || !match.active;
      if (!changed) continue;
      const response = await fetch("/api/services", {
        method: "PATCH",
        headers,
        // The staff editor asks for "0 if the service is free": that is the
        // explicit free choice the catalogue now requires for a 0 price.
        body: JSON.stringify({ id: match.id, name: service.name, priceMinor, free: priceMinor === 0, durationMinutes: service.duration, active: true }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `Could not update ${service.name}.`);
    } else {
      const response = await fetch("/api/services", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: service.name,
          priceMinor,
          free: priceMinor === 0,
          durationMinutes: service.duration,
          category,
          deliveryModes: ["physical"],
          leadTimeHours: 24,
          staffIds: [staffUid],
        }),
      });
      const created = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(created.error || `Could not add ${service.name}.`);
      // Keep the id the catalogue actually assigned.
      reconciled.push({ ...service, id: String(created.service?.id || service.id) });
    }
  }

  // Anything of theirs that was removed from the list stops being bookable.
  for (const row of theirsAlone) {
    if (!editedIds.has(row.id) && row.active) {
      await fetch("/api/services", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ id: row.id, active: false }),
      });
    }
  }

  return reconciled;
}
