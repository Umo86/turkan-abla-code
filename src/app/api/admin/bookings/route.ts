import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid } from "@/lib/commerceRows";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { timezoneForCountry } from "@/lib/markets";
import { venueSlotMillis } from "@/lib/londonTime";
import { currencyForCountry } from "@/lib/markets";

const STATUSES = new Set(["booked", "confirmed", "completed", "cancelled", "no_show"]);


/** bookings row -> the camelCase shape the /gs Bookings tab reads. */
function rowToAdminBooking(row: Record<string, unknown>) {
  return {
    id: String(row.id ?? ""),
    businessId: String(row.business_id ?? ""),
    businessName: String(row.business_name ?? ""),
    customerId: String(row.customer_id ?? ""),
    customerName: String(row.customer_name ?? ""),
    customerEmail: String(row.customer_email ?? ""),
    customerPhone: String(row.customer_phone ?? ""),
    staffId: String(row.staff_id ?? ""),
    staffName: String(row.staff_name ?? ""),
    serviceId: String(row.service_id ?? ""),
    serviceName: String(row.service_name ?? ""),
    price: Number(row.price) || 0,
    priceMinor: Number(row.price_minor) || 0,
    durationMins: Number(row.duration_mins) || 0,
    dateStr: String(row.date_str ?? ""),
    time: String(row.time_str ?? ""),
    start: Number(row.start_ms) || 0,
    end: Number(row.end_ms) || 0,
    status: String(row.status ?? ""),
    channel: String(row.channel ?? "direct"),
    createdAt: Number(row.created_at) || 0,
  };
}

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const url = new URL(request.url);
    const businessId = url.searchParams.get("businessId") || "";
    const customerId = url.searchParams.get("customerId") || "";
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));

    let query = getSupabaseAdmin().from("bookings").select("*").limit(limit);
    if (businessId) {
      if (!isUuid(businessId)) return NextResponse.json({ bookings: [] });
      query = query.eq("business_id", businessId);
    } else if (customerId) {
      if (!isUuid(customerId)) return NextResponse.json({ bookings: [] });
      query = query.eq("customer_id", customerId);
    }
    const { data, error } = await query.order("start_ms", { ascending: false });
    if (error) throw new Error(error.message);
    let bookings = (data ?? []).map((row) => rowToAdminBooking(row as Record<string, unknown>));
    if (businessId && customerId) {
      bookings = bookings.filter((booking) => booking.customerId === customerId);
    }

    // Attach the money: booking prices are in the BUSINESS's currency (GBP or
    // EUR), which only booking_payments records, so show it per booking and let
    // the admin refund from here. Never a total across currencies.
    const ids = bookings.map((booking) => booking.id).filter(Boolean);
    const nameByBusiness = new Map<string, string>();
    const payments = new Map<string, { paymentId: string; status: string; currency: string; grossMinor: number; refundedMinor: number }>();
    if (ids.length > 0) {
      const { data: paymentRows, error: paymentError } = await getSupabaseAdmin()
        .from("booking_payments")
        .select("id, booking_id, status, currency, gross_minor, refunded_minor, created_at")
        .in("booking_id", ids)
        .in("status", ["succeeded", "partially_refunded", "refunded"])
        .order("created_at", { ascending: true });
      if (paymentError) throw new Error(paymentError.message);
      for (const row of paymentRows ?? []) {
        payments.set(String(row.booking_id), {
          paymentId: String(row.id),
          status: String(row.status),
          currency: String(row.currency || "GBP").toUpperCase(),
          grossMinor: Number(row.gross_minor) || 0,
          refundedMinor: Number(row.refunded_minor) || 0,
        });
      }
    }

    // Without a payment (pay at the salon, Turkey, or still unpaid) the
    // currency is the business market's: GBP, EUR or TRY.
    const businessIds = [...new Set(bookings.map((booking) => booking.businessId).filter((value) => isUuid(value)))];
    const currencyByBusiness = new Map<string, string>();
    if (businessIds.length > 0) {
      const { data: bizRows } = await getSupabaseAdmin().from("businesses").select("id, business_name, matching_profile").in("id", businessIds);
      for (const row of bizRows ?? []) {
        const matching = (row.matching_profile && typeof row.matching_profile === "object" ? row.matching_profile : {}) as Record<string, unknown>;
        currencyByBusiness.set(String(row.id), currencyForCountry(matching.country));
        nameByBusiness.set(String(row.id), String(row.business_name ?? ""));
      }
    }
    return NextResponse.json({
      bookings: bookings.map((booking) => {
        const payment = payments.get(booking.id) ?? null;
        return {
          ...booking,
          businessName: booking.businessName || nameByBusiness.get(booking.businessId) || "",
          currency: payment?.currency ?? currencyByBusiness.get(booking.businessId) ?? "GBP",
          payment,
        };
      }),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load bookings.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const updates = (body.updates && typeof body.updates === "object" ? body.updates : {}) as Record<string, unknown>;
    const force = body.force === true;
    if (!id || !isUuid(id)) return NextResponse.json({ error: "Missing booking id." }, { status: 400 });

    const supabase = getSupabaseAdmin();
    const { data: booking } = await supabase.from("bookings").select("*").eq("id", id).maybeSingle();
    if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });

    const patch: Record<string, unknown> = {};
    if (typeof updates.status === "string") {
      if (!STATUSES.has(updates.status)) return NextResponse.json({ error: "Invalid status." }, { status: 400 });
      patch.status = updates.status;
    }
    if (typeof updates.staffId === "string") patch.staff_id = updates.staffId;
    // Staff names come from the selected business membership.
    if (typeof updates.serviceName === "string") patch.service_name = updates.serviceName.slice(0, 160);
    if (typeof updates.customerName === "string") patch.customer_name = updates.customerName.slice(0, 120);
    if (typeof updates.customerEmail === "string") patch.customer_email = updates.customerEmail.slice(0, 160);
    if (typeof updates.customerPhone === "string") patch.customer_phone = updates.customerPhone.slice(0, 24);
    if (typeof updates.priceMinor === "number" && Number.isFinite(updates.priceMinor)) {
      if (!Number.isSafeInteger(updates.priceMinor) || updates.priceMinor < 0 || updates.priceMinor > 100000000) {
        return NextResponse.json({ error: "Enter a valid price." }, { status: 400 });
      }
      patch.price_minor = updates.priceMinor;
      patch.price = Math.round(updates.priceMinor / 100);
    }

    const dateStr = typeof updates.dateStr === "string" ? updates.dateStr : String(booking.date_str || "");
    const time = typeof updates.time === "string" ? updates.time : String(booking.time_str || "");
    const staffId = String(patch.staff_id ?? booking.staff_id ?? "");
    const rescheduling = dateStr !== booking.date_str || time !== booking.time_str || staffId !== booking.staff_id;

    if (Object.keys(patch).length === 0 && !rescheduling) {
      return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
    }

    const finalStatus = (patch.status as string) || String(booking.status);

    const reactivating = ["booked","confirmed"].includes(finalStatus) && !["booked","confirmed"].includes(String(booking.status));
    if (rescheduling || reactivating) {
      if (!isUuid(staffId)) return NextResponse.json({error:"Choose a team member."},{status:400});
      const { resolveBookableStaff } = await import("@/lib/bookingServer");
      const { fetchStaffTimeOff } = await import("@/lib/staffScheduleServer");
      const businessId = String(booking.business_id);
      const member = await resolveBookableStaff(supabase,businessId,staffId,String(booking.business_name || ""));
      if (!member.ok) return NextResponse.json({error:"Choose an active member of this business."},{status:400});
      if ((await fetchStaffTimeOff(supabase,businessId,staffId,dateStr)).length) {
        return NextResponse.json({error:"This team member is away on that date."},{status:409});
      }
      patch.staff_name = member.name;
    }
    if (rescheduling || reactivating) {
      const { data: venue } = await supabase.from("businesses").select("matching_profile").eq("id", booking.business_id).single();
      if (!venue) throw new Error("Missing venue");
      const start = venueSlotMillis(dateStr, time, timezoneForCountry((venue.matching_profile as Record<string, unknown> | null)?.country));
      if (!Number.isFinite(start)) return NextResponse.json({error: "Invalid local time"}, {status: 400});
      const end = start + Number(booking.duration_mins || 0) * 60_000;
      patch.date_str = dateStr;
      patch.time_str = time;
      patch.start_ms = start;
      patch.end_ms = end;
      if (!force) {
        // Conflict-checked move + slot mirror in one transaction (0004).
        const { error: rescheduleError } = await supabase.rpc("reschedule_booking", {
          p_booking_id: id,
          p_staff: staffId,
          p_date: dateStr,
          p_start: start,
          p_end: end,
          p_status: finalStatus,
        });
        if (rescheduleError) {
          if (/just been taken/i.test(rescheduleError.message)) {
            return NextResponse.json({ error: "That time slot conflicts with an existing booking. Use force to override." }, { status: 409 });
          }
          // 0067 (security S3): only a booked/confirmed booking can be moved
          // by reschedule_booking, so a cancel cannot be undone by a move.
          if (/booking_changed/.test(rescheduleError.message)) {
            return NextResponse.json({ error: "This booking is no longer booked or confirmed. Refresh and try again, or use force to override." }, { status: 409 });
          }
          throw new Error(rescheduleError.message);
        }
        // The RPC applied the schedule + status; only the other fields remain.
        delete patch.date_str; delete patch.time_str; delete patch.start_ms; delete patch.end_ms;
        delete patch.staff_id; delete patch.status;
      } else {
        const { error: slotError } = await supabase.from("booking_slots").upsert({
          id, business_id: booking.business_id, staff_id: staffId,
          date_str: dateStr, start_ms: start, end_ms: end, status: finalStatus,
        }, { onConflict: "id" });
        if (slotError) throw new Error(slotError.message);
      }
    } else if (patch.status) {
      // Keep the availability mirror in step with a status-only change.
      const { error: slotError } = await supabase.rpc("set_booking_slot_status", { p_booking_id: id, p_status: finalStatus });
      if (slotError) throw new Error(slotError.message);
    }

    if (Object.keys(patch).length > 0) {
      const { error } = await supabase.from("bookings").update(patch).eq("id", id);
      if (error) throw new Error(error.message);
    }

    // Loyalty/referral/waitlist side-effects that the customer-facing booking
    // routes trigger on status change are deliberately skipped for admin edits.
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "bookings.patch",
      targetPath: `bookings/${id}`,
      diff: { ...updates, force, businessId:booking.business_id },
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update booking.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id || body.confirm !== true) {
      return NextResponse.json({ error: "Missing id or confirmation." }, { status: 400 });
    }
    if (!isUuid(id)) return NextResponse.json({ error: "Booking not found." }, { status: 404 });

    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase.from("bookings").select("id,business_id").eq("id", id).maybeSingle();
    if (!existing) return NextResponse.json({ error: "Booking not found." }, { status: 404 });

    // Deleting a booking that was paid orphans the payment (booking_id is set
    // null) and loses the customer's record of it. Refund and cancel instead.
    const { data: paid, error: paidError } = await supabase
      .from("booking_payments")
      .select("id")
      .eq("booking_id", id)
      .in("status", ["processing", "succeeded", "partially_refunded"])
      .limit(1);
    if (paidError) throw new Error(paidError.message);
    if (paid && paid.length > 0) {
      return NextResponse.json(
        { error: "This booking has a payment that has not been fully refunded. Refund it first, or set the booking to cancelled." },
        { status: 409 }
      );
    }

    // booking_slots.id references bookings(id) on delete cascade, so the slot
    // mirror goes with it.
    const { error } = await supabase.from("bookings").delete().eq("id", id);
    if (error) throw new Error(error.message);

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "bookings.delete",
      diff: {businessId:existing.business_id},
      targetPath: `bookings/${id}`,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not delete booking.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
