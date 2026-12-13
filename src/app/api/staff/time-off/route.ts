import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  enforceDurableRateLimit,
  requireAppCheck,
  requireServerRole,
  serverErrorStatus,
} from "@/lib/serverAuth";
import { rangesOverlap } from "@/lib/availability";
import { sanitizeText } from "@/lib/validation";
import { localeFromRequest } from "@/utils/locale";
import { makeT, type TFunction } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

/**
 * Staff annual leave / time off (migration 0016).
 *
 * A staff member books their own; a business owner manages anyone on their
 * team (and their own diary, which is how a solo operator uses this). Both go
 * through the service role here rather than writing directly under RLS,
 * because a request has to be validated against the OTHER entries and against
 * bookings that already exist - neither of which a client-side insert can do.
 */

const KINDS = ["annual_leave", "sick", "training", "other"] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Leave more than two years out is a typo, not a plan. */
const MAX_FUTURE_DAYS = 730;

type Row = {
  id: string;
  business_id: string;
  staff_id: string;
  start_date: string;
  end_date: string;
  kind: string;
  note: string | null;
  created_at: string;
};

const toWire = (row: Row) => ({
  id: row.id,
  businessId: row.business_id,
  staffId: row.staff_id,
  startDate: row.start_date,
  endDate: row.end_date,
  kind: row.kind,
  note: row.note || "",
  createdAt: row.created_at,
});

/** The business this caller acts for, and whether they may act for others. */
async function resolveScope(request: Request, t: TFunction<(typeof apiMessages)["en"]>) {
  const user = await requireServerRole(request, ["staff", "business"]);
  if (user.role === "business") {
    return { user, businessId: user.uid, isOwner: true as const };
  }
  const businessId = String(user.profile.businessId || "");
  if (!businessId) throw new Error(t("common.noBusinessLink"));
  return { user, businessId, isOwner: false as const };
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const { user, businessId, isOwner } = await resolveScope(request, t);
    const admin = getSupabaseAdmin();

    let query = admin
      .from("staff_time_off")
      .select("*")
      .eq("business_id", businessId)
      .order("start_date", { ascending: true });

    // Staff see only their own; the owner sees the whole team.
    if (!isOwner) query = query.eq("staff_id", user.uid);

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const rows = (data ?? []) as Row[];

    // Attach names so the owner's list is readable without a second lookup.
    let names: Record<string, string> = {};
    if (isOwner && rows.length > 0) {
      const ids = [...new Set(rows.map((row) => row.staff_id))];
      const { data: profiles } = await admin.from("profiles").select("id, display_name").in("id", ids);
      names = Object.fromEntries((profiles ?? []).map((p) => [String(p.id), String(p.display_name || "")]));
    }

    return NextResponse.json({
      timeOff: rows.map((row) => ({ ...toWire(row), staffName: names[row.staff_id] || undefined })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("timeOff.loadFailed"), locale) },
      { status: serverErrorStatus(error) }
    );
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const { user, businessId, isOwner } = await resolveScope(request, t);
    await enforceDurableRateLimit(`time-off:${user.uid}`, 60, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const startDate = String(body.startDate || "");
    const endDate = String(body.endDate || "");
    const kind = KINDS.includes(String(body.kind) as (typeof KINDS)[number])
      ? String(body.kind)
      : "annual_leave";
    const note = sanitizeText(String(body.note || ""), 300);

    // An owner may book leave for any of their team; staff only for themselves.
    const staffId = isOwner && typeof body.staffId === "string" && body.staffId ? body.staffId : user.uid;

    if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
      return NextResponse.json({ error: t("timeOff.chooseDates") }, { status: 400 });
    }
    if (endDate < startDate) {
      return NextResponse.json({ error: t("timeOff.endBeforeStart") }, { status: 400 });
    }
    const horizon = new Date(Date.now() + MAX_FUTURE_DAYS * 86_400_000).toISOString().slice(0, 10);
    if (startDate > horizon) {
      return NextResponse.json({ error: t("timeOff.tooFarAhead") }, { status: 400 });
    }

    const admin = getSupabaseAdmin();

    // An owner must not book leave for someone who is not on their team.
    if (isOwner && staffId !== user.uid) {
      const { data: seat } = await admin
        .from("business_seats")
        .select("id")
        .eq("business_id", businessId)
        .eq("staff_profile_id", staffId)
        .neq("status", "released")
        .maybeSingle();
      if (!seat) {
        return NextResponse.json({ error: t("timeOff.notOnTeam") }, { status: 403 });
      }
    }

    // Overlapping entries would double-block the same days and make the list
    // impossible to reason about.
    const { data: existing } = await admin
      .from("staff_time_off")
      .select("start_date, end_date")
      .eq("business_id", businessId)
      .eq("staff_id", staffId);
    const clash = (existing ?? []).some((row) =>
      rangesOverlap({ startDate, endDate }, { startDate: row.start_date, endDate: row.end_date })
    );
    if (clash) {
      return NextResponse.json(
        { error: t("timeOff.overlap") },
        { status: 409 }
      );
    }

    // Warn about appointments already in the diary - the days are blocked for
    // NEW bookings, but existing ones are real commitments to real customers
    // and must be moved by a human, not silently cancelled here.
    const { data: clashingBookings } = await admin
      .from("bookings")
      .select("id, date_str, time_str, customer_name, service_name")
      .eq("business_id", businessId)
      .eq("staff_id", staffId)
      .gte("date_str", startDate)
      .lte("date_str", endDate)
      .in("status", ["booked", "confirmed"]);
    const clashList = (clashingBookings ?? []).map((b) => ({
      id: String(b.id),
      dateStr: String(b.date_str),
      time: String(b.time_str),
      customerName: String(b.customer_name || ""),
      serviceName: String(b.service_name || ""),
    }));
    // Booked appointments inside the dates: list them and ask first (QA M5).
    // Nothing is saved until the owner confirms; the bookings stay as they
    // are either way and must be moved by a person.
    if (clashList.length > 0 && body.confirmOverlap !== true) {
      return NextResponse.json({ error: t("timeOff.bookingsInside"), code: "bookings_overlap", existingBookings: clashList }, { status: 409 });
    }

    const { data: created, error } = await admin
      .from("staff_time_off")
      .insert({
        business_id: businessId,
        staff_id: staffId,
        start_date: startDate,
        end_date: endDate,
        kind,
        note: note || null,
        created_by: user.uid,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    return NextResponse.json(
      {
        timeOff: toWire(created as Row),
        existingBookings: clashList,
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("timeOff.saveFailed"), locale) },
      { status: serverErrorStatus(error) }
    );
  }
}

export async function DELETE(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const { user, businessId, isOwner } = await resolveScope(request, t);
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!id) return NextResponse.json({ error: t("timeOff.chooseEntry") }, { status: 400 });

    const admin = getSupabaseAdmin();
    // Scoped by business, and by staff member unless the caller is the owner,
    // so nobody can cancel someone else's leave by guessing an id.
    let query = admin.from("staff_time_off").delete().eq("id", id).eq("business_id", businessId);
    if (!isOwner) query = query.eq("staff_id", user.uid);

    const { data, error } = await query.select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      return NextResponse.json({ error: t("timeOff.notFound") }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("timeOff.cancelFailed"), locale) },
      { status: serverErrorStatus(error) }
    );
  }
}
