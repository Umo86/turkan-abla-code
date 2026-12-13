import { timezoneForCountry } from "@/lib/markets";
import { venueDays } from "@/lib/londonTime";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid } from "@/lib/commerceRows";
import { clientIp, enforceDurableRateLimit, serverErrorStatus } from "@/lib/serverAuth";
import { isPublishedBusinessRow } from "@/lib/publicDataSafety.mjs";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

const ACTIVE_STATUSES = new Set(["booked", "confirmed"]);

export async function GET(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    const url = new URL(request.url);
    const businessId = url.searchParams.get("businessId") || "";
    const staffId = url.searchParams.get("staffId") || "";
    const serviceId = url.searchParams.get("serviceId") || "";
    const dateStr = url.searchParams.get("date") || "";
    const clientKey = clientIp(request);
    await enforceDurableRateLimit(`public-availability:${clientKey}`, 300, 60 * 60 * 1000);

    if (!businessId || !staffId || !serviceId || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return NextResponse.json({ error: t("availability.invalidRequest") }, { status: 400 });
    }
    if (!isUuid(businessId) || !isUuid(serviceId)) {
      return NextResponse.json({ error: t("availability.serviceUnavailable") }, { status: 404 });
    }

    const admin = getSupabaseAdmin();
    const [{ data: business }, { data: service }] = await Promise.all([
      admin.from("businesses")
        .select("business_name, company_name, slug, listing_status, trust_state, extra, matching_profile")
        .eq("id", businessId).maybeSingle(),
      admin.from("services").select("active, staff_ids").eq("id", serviceId).eq("business_id", businessId).maybeSingle(),
    ]);
    if (!business || !isPublishedBusinessRow(business) || !service || service.active === false) {
      return NextResponse.json({ error: t("availability.serviceUnavailable") }, { status: 404 });
    }
    const zone = timezoneForCountry((business.matching_profile as Record<string, unknown> | null)?.country);
    if (!venueDays(zone, 31).includes(dateStr)) {
      return NextResponse.json({ error: t("availability.dateRange") }, { status: 400 });
    }
    const assigned = Array.isArray(service.staff_ids) ? (service.staff_ids as string[]) : [];
    if (assigned.length > 0 && !assigned.includes(staffId)) {
      return NextResponse.json({ error: t("availability.staffNotAssigned") }, { status: 400 });
    }

    const { data: slotRows, error } = await admin
      .from("booking_slots")
      .select("staff_id, start_ms, end_ms, status")
      .eq("business_id", businessId)
      .eq("staff_id", staffId)
      .eq("date_str", dateStr);
    if (error) throw new Error(error.message);
    const slots = (slotRows ?? [])
      .filter((slot) => ACTIVE_STATUSES.has(String(slot.status)))
      .map((slot) => ({ staffId, start: Number(slot.start_ms), end: Number(slot.end_ms), status: String(slot.status) }));

    return NextResponse.json({ slots }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: t("availability.temporarilyUnavailable") },
      { status: serverErrorStatus(error), headers: { "Cache-Control": "no-store" } },
    );
  }
}
