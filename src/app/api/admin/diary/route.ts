import { NextResponse } from "next/server";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { isUuid } from "@/lib/commerceRows";
import {
  decodeImageDataUrl,
  looksLikeJpeg,
  MAX_STORED_IMAGE_CHARS,
} from "@/lib/businessImages";

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);
    const id = new URL(request.url).searchParams.get("businessId") || "";
    if (!isUuid(id))
      return NextResponse.json({ error: "Invalid business" }, { status: 400 });
    const db = getSupabaseAdmin();
    const [services, team, leave] = await Promise.all([
      db
        .from("services")
        .select("id,name,duration_minutes")
        .eq("business_id", id)
        .eq("active", true),
      db.sql(
        `select p.id, p.display_name from public.profiles p
        where p.role='staff' and p.extra->>'businessId'=$1::text
        and not exists (select 1 from public.business_seats s where s.staff_profile_id=p.id and s.business_id=$1::uuid)
        union select p.id,p.display_name from public.profiles p join public.business_seats s on s.staff_profile_id=p.id
        where p.role='staff' and p.extra->>'businessId'=$1::text and s.business_id=$1::uuid and s.status='active'`,
        [id],
      ),
      db
        .from("staff_time_off")
        .select("staff_id,start_date,end_date")
        .eq("business_id", id)
        .order("start_date", { ascending: true }),
    ]);
    if (services.error || leave.error) throw new Error("Schedule unavailable");
    return NextResponse.json(
      { services: services.data, team, leave: leave.data },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      { error: "Could not load diary" },
      { status: serverErrorStatus(error) },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAppCheck(request);
    const actor = await requireAdmin(request);
    const { businessId, logo } = await request.json();
    const image =
      typeof logo === "string" &&
      logo.length <= MAX_STORED_IMAGE_CHARS &&
      decodeImageDataUrl(logo);
    if (
      !isUuid(businessId) ||
      !image ||
      image.contentType !== "image/jpeg" ||
      !looksLikeJpeg(image.bytes)
    ) {
      return NextResponse.json(
        { error: "Invalid logo or business" },
        { status: 400 },
      );
    }
    const result = await getSupabaseAdmin()
      .from("businesses")
      .update({ logo })
      .eq("id", businessId)
      .select("id")
      .maybeSingle();
    if (result.error) throw new Error("Update failed");
    if (!result.data)
      return NextResponse.json({ error: "Business missing" }, { status: 404 });
    await writeAdminAudit({
      adminUid: actor.uid,
      adminEmail: actor.email,
      action: "businesses.logo",
      targetPath: "businesses/" + businessId,
      diff: { bytes: image.bytes.length },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: "Could not save logo" },
      { status: serverErrorStatus(error) },
    );
  }
}
