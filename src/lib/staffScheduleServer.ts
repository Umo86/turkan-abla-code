import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import type { DayHours, TimeOffRange } from "@/lib/availability";
import { effectiveStaffHours } from "@/lib/bookableTeam";

// Shared by /api/bookings and /api/payments/booking-intent so the pay-in-salon
// and deposit paths enforce the same working-hours and leave rules.

type AdminClient = ReturnType<typeof getSupabaseAdmin>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A staff member's own weekly schedule, which lives in profiles.extra.hours. */
export async function fetchStaffHours(admin: AdminClient, staffId: string): Promise<DayHours[] | undefined> {
  if (!UUID_RE.test(staffId)) return undefined;
  const { data } = await admin.from("profiles").select("extra").eq("id", staffId).maybeSingle();
  // "Same as business hours" returns undefined, so the business's current
  // opening hours apply (QA H1: copied-at-invite hours never followed changes).
  return effectiveStaffHours<DayHours>(data?.extra as Record<string, unknown> | null);
}

/**
 * Dated absences covering `dateStr` (migration 0016). Queried narrowly rather
 * than fetching the whole history: a range covers the date when it starts on
 * or before it and ends on or after it.
 */
export async function fetchStaffTimeOff(
  admin: AdminClient,
  businessId: string,
  staffId: string,
  dateStr: string
): Promise<TimeOffRange[]> {
  if (!UUID_RE.test(staffId)) return [];
  // Scoped to the business as well as the staff member: without the
  // business_id filter, a row another business wrote against this stylist
  // (see migration 0028) would block their real diary.
  const { data, error } = await admin
    .from("staff_time_off")
    .select("start_date, end_date")
    .eq("business_id", businessId)
    .eq("staff_id", staffId)
    .lte("start_date", dateStr)
    .gte("end_date", dateStr);
  if (error) throw new Error("Unable to check staff availability.");
  return (data ?? []).map((row) => ({ startDate: String(row.start_date), endDate: String(row.end_date) }));
}
