import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import {
  promotionInputToRow,
  rowToPromotion,
  type PromotionRow,
} from "@/lib/promotionsServer";

/**
 * Admin console CRUD over every business's discount codes, on
 * `public.promotions` - ported in the same change as /api/promotions and the
 * checkout validation so there is exactly one promotions store.
 */

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const url = new URL(request.url);
    const businessId = url.searchParams.get("businessId") || "";
    const status = url.searchParams.get("status") || "";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 200));

    let query = getSupabaseAdmin()
      .from("promotions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (businessId) query = query.eq("business_id", businessId);
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw new Error(error.message);

    return NextResponse.json({ promotions: ((data ?? []) as PromotionRow[]).map(rowToPromotion) });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load promotions.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" ? body.businessId : "";
    if (!businessId) return NextResponse.json({ error: "Missing businessId." }, { status: 400 });

    const supabase = getSupabaseAdmin();
    const { data: businessRow } = await supabase.from("profiles").select("role").eq("id", businessId).maybeSingle();
    if (!businessRow || businessRow.role !== "business") {
      return NextResponse.json({ error: "Business not found." }, { status: 404 });
    }

    const row = promotionInputToRow(body, businessId);
    if (!row.code || row.value <= 0 || (row.type === "percentage" && row.value > 100)) {
      return NextResponse.json({ error: "Enter a valid promotion code and value." }, { status: 400 });
    }

    const { data, error } = await supabase.from("promotions").insert(row).select("*").single();
    if (error) {
      if ((error as { code?: string }).code === "23505") {
        return NextResponse.json({ error: "This promotion code already exists." }, { status: 409 });
      }
      throw new Error(error.message);
    }

    const promotion = rowToPromotion(data as PromotionRow);
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "promotions.create",
      targetPath: `promotions/${promotion.id}`,
      diff: { businessId, code: promotion.code, type: promotion.type, value: promotion.value },
    });
    return NextResponse.json({ promotion }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not create promotion.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" ? body.businessId : "";
    const id = typeof body.id === "string" ? body.id : "";
    const updates = (body.updates && typeof body.updates === "object" ? body.updates : {}) as Record<string, unknown>;
    if (!businessId || !id) return NextResponse.json({ error: "Missing businessId or id." }, { status: 400 });

    const supabase = getSupabaseAdmin();
    const { data: existing, error: readError } = await supabase
      .from("promotions")
      .select("*")
      .eq("id", id)
      .eq("business_id", businessId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!existing) return NextResponse.json({ error: "Promotion not found." }, { status: 404 });

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
    }
    // Merge over the existing DTO; the sanitizer clamps everything client-
    // supplied and counters stay RPC-only.
    const merged = promotionInputToRow({ ...rowToPromotion(existing as PromotionRow), ...updates }, businessId);
    if (!merged.code || merged.value <= 0) {
      return NextResponse.json({ error: "Enter a valid promotion code and value." }, { status: 400 });
    }
    if (merged.type === "percentage" && merged.value > 100) {
      return NextResponse.json({ error: "Percentage promotions cannot exceed 100." }, { status: 400 });
    }

    const { error } = await supabase
      .from("promotions")
      .update(merged)
      .eq("id", id)
      .eq("business_id", businessId);
    if (error) {
      if ((error as { code?: string }).code === "23505") {
        return NextResponse.json({ error: "This promotion code already exists." }, { status: 409 });
      }
      throw new Error(error.message);
    }

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "promotions.patch",
      targetPath: `promotions/${id}`,
      diff: updates,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update promotion.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" ? body.businessId : "";
    const id = typeof body.id === "string" ? body.id : "";
    if (!businessId || !id || body.confirm !== true) {
      return NextResponse.json({ error: "Missing businessId, id, or confirmation." }, { status: 400 });
    }

    const { data, error } = await getSupabaseAdmin()
      .from("promotions")
      .delete()
      .eq("id", id)
      .eq("business_id", businessId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: "Promotion not found." }, { status: 404 });

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "promotions.delete",
      targetPath: `promotions/${id}`,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not delete promotion.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
