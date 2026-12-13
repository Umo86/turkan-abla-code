import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid } from "@/lib/commerceRows";
import { customerProfileExists } from "@/lib/bookingServer";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

// Waitlist for a fully-booked day, backed by public.waitlist. A customer joins
// the waitlist for a specific business/staff/date; when /api/bookings cancels a
// booking on that day it notifies the earliest-joined "waiting" entry by email.
//
// The table has no staff_id column, so staffId/staffName (and the display
// names) ride in `extra` - the cancellation notifier is business+date scoped
// either way.

export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    const action = body.action;
    const admin = getSupabaseAdmin();

    if (action === "join") {
      await enforceDurableRateLimit(`waitlist-join:${user.uid}`, 20, 60 * 60 * 1000);
      // No profile yet (email confirmed on another device): finish setting
      // up first, instead of a 500 from waitlist -> profiles (round-3 T1).
      if (!(await customerProfileExists(admin, user.uid))) {
        return NextResponse.json({ error: t("bookings.finishSetupFirst"), finishSetup: true }, { status: 409 });
      }
      const businessId = String(body.businessId || "");
      const staffId = String(body.staffId || "");
      const staffName = String(body.staffName || "");
      const serviceId = String(body.serviceId || "");
      const serviceName = String(body.serviceName || "").slice(0, 160);
      const dateStr = String(body.dateStr || "");
      if (!businessId || !staffId || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !isUuid(businessId)) {
        return NextResponse.json({ error: t("waitlist.invalidDetails") }, { status: 400 });
      }
      const { data: business } = await admin
        .from("businesses").select("business_name, listing_status").eq("id", businessId).maybeSingle();
      if (!business || business.listing_status !== "published") {
        return NextResponse.json({ error: t("waitlist.providerUnavailable") }, { status: 400 });
      }

      const { data: existing } = await admin
        .from("waitlist")
        .select("id")
        .eq("business_id", businessId)
        .eq("date_str", dateStr)
        .eq("customer_id", user.uid)
        .eq("status", "waiting")
        .eq("extra->>staffId", staffId)
        .limit(1);
      if (existing && existing.length > 0) {
        return NextResponse.json({ waitlistId: existing[0].id, alreadyJoined: true });
      }

      const { data: created, error } = await admin
        .from("waitlist")
        .insert({
          business_id: businessId,
          customer_id: user.uid,
          customer_name: String(body.customerName || user.profile.displayName || "").slice(0, 120),
          customer_email: user.email,
          service_id: isUuid(serviceId) ? serviceId : null,
          date_str: dateStr,
          status: "waiting",
          extra: {
            staffId,
            staffName: staffName.slice(0, 120),
            serviceName,
            businessName: String(body.businessName || business.business_name || "").slice(0, 120),
          },
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return NextResponse.json({ waitlistId: created.id });
    }

    if (action === "leave") {
      const waitlistId = String(body.waitlistId || "");
      if (!waitlistId || !isUuid(waitlistId)) return NextResponse.json({ error: t("waitlist.missingEntry") }, { status: 400 });
      const { data: entry } = await admin.from("waitlist").select("id, customer_id").eq("id", waitlistId).maybeSingle();
      if (!entry || entry.customer_id !== user.uid) {
        return NextResponse.json({ error: t("waitlist.entryNotFound") }, { status: 404 });
      }
      const { error } = await admin.from("waitlist").delete().eq("id", waitlistId);
      if (error) throw new Error(error.message);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: t("common.unknownAction") }, { status: 400 });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("waitlist.updateFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
