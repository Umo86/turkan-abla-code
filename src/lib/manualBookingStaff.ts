/**
 * Who the owner can put a dashboard (walk-in / phone) booking against, and
 * which services each of them can take. Pure, so node --test can pin it.
 *
 * Rules, mirrored by /api/bookings (see staffMayTakeService in bookingRules):
 * - The OWNER (staff id = business id) is always listed first and can take
 *   every active service: it is their salon. A solo owner, or one whose only
 *   team member has not accepted an invite yet, must still be able to book.
 * - A team member is listed only once their seat is ACTIVE. A pending invite
 *   has no account yet, so the server would refuse the booking.
 * - A team member takes a service that is open to any staff (no staffIds) or
 *   that names them.
 * - Prices and durations come from the live catalogue, never from a copy
 *   cached on the staff record, so an edited price shows at once.
 */

export interface ManualBookingCatalogueService {
  id: string;
  name: string;
  priceMinor: number;
  durationMinutes: number;
  active: boolean;
  staffIds?: string[];
}

export interface ManualBookingTeamMember {
  id: string | number;
  name: string;
  status?: string;
}

export interface ManualBookingService {
  id: string;
  name: string;
  /** Major units (e.g. 45 for £45.00), what the calendar form shows. */
  price: number;
  duration: number;
}

export interface ManualBookingStaffOption {
  id: string;
  name: string;
  isOwner: boolean;
  services: ManualBookingService[];
}

/** Statuses /api/staff uses for a seat that can take bookings. */
export function isActiveTeamMember(member: Pick<ManualBookingTeamMember, "status">): boolean {
  const status = String(member.status || "Active").toLowerCase();
  return status === "active";
}

export function manualBookingStaffOptions(input: {
  businessId: string | null;
  ownerName: string;
  team: ManualBookingTeamMember[];
  catalogue: ManualBookingCatalogueService[];
}): ManualBookingStaffOption[] {
  const { businessId, ownerName, team, catalogue } = input;
  const active = (catalogue || []).filter((svc) => svc.active !== false && svc.id && svc.name);
  const toOption = (svc: ManualBookingCatalogueService): ManualBookingService => ({
    id: svc.id,
    name: svc.name,
    price: Number(svc.priceMinor || 0) / 100,
    duration: Number(svc.durationMinutes || 0),
  });

  const options: ManualBookingStaffOption[] = [];
  if (businessId) {
    options.push({ id: businessId, name: ownerName, isOwner: true, services: active.map(toOption) });
  }
  for (const member of team || []) {
    const id = String(member.id);
    if (!id || id === businessId || !isActiveTeamMember(member)) continue;
    const services = active
      .filter((svc) => !svc.staffIds?.length || svc.staffIds.includes(id))
      .map(toOption);
    options.push({ id, name: member.name, isOwner: false, services });
  }
  return options;
}
