import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { rowToOffer, type OfferRow } from "@/lib/offersServer";
import { normalizeCurrency } from "@/lib/markets";

const OFFER_COLUMNS =
  "id, business_id, title, description, original_price, discounted_price, currency, offer_type, services, quantity, sold, is_flash_sale, session_count, image_url, status, expires_at, boosted_at, extra, created_at";

const STATUSES = new Set(["pending_payment", "active", "archived", "expired"]);

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const url = new URL(request.url);
    const businessId = url.searchParams.get("businessId") || "";
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));

    let query = getSupabaseAdmin().from("special_offers").select(OFFER_COLUMNS).order("created_at", { ascending: false }).limit(limit);
    if (businessId) query = query.eq("business_id", businessId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);

    return NextResponse.json({ offers: ((data ?? []) as OfferRow[]).map((row) => rowToOffer(row)) });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load offers.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" ? body.businessId : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const originalPrice = Number(body.originalPrice);
    const discountedPrice = Number(body.discountedPrice);
    if (!businessId || !title || !(originalPrice > 0) || !(discountedPrice >= 0) || discountedPrice >= originalPrice) {
      return NextResponse.json({ error: "Enter a business, title, and valid prices (discounted price must be less than original)." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: businessRow } = await supabase.from("profiles").select("role").eq("id", businessId).maybeSingle();
    if (!businessRow || businessRow.role !== "business") {
      return NextResponse.json({ error: "Business not found." }, { status: 404 });
    }

    // Admin-created offers go straight to active, bypassing the plan's offer
    // allowance - support/marketing use, recorded in the audit log.
    const expiresAt =
      typeof body.expiresAt === "number" && Number.isFinite(body.expiresAt)
        ? new Date(body.expiresAt).toISOString()
        : typeof body.expiresAt === "string" && body.expiresAt
          ? body.expiresAt
          : null;

    const { data, error } = await supabase
      .from("special_offers")
      .insert({
        business_id: businessId,
        title,
        description: typeof body.description === "string" ? body.description.slice(0, 2000) : "",
        original_price: originalPrice,
        discounted_price: discountedPrice,
        currency: normalizeCurrency(body.currency),
        quantity: typeof body.quantity === "number" && Number.isFinite(body.quantity) ? body.quantity : null,
        sold: 0,
        expires_at: expiresAt,
        offer_type: typeof body.offerType === "string" ? body.offerType : "services",
        services: Array.isArray(body.services) ? body.services : [],
        is_flash_sale: body.isFlashSale === true,
        session_count: typeof body.sessionCount === "number" ? body.sessionCount : null,
        status: "active",
        extra: { adminCreated: true },
      })
      .select(OFFER_COLUMNS)
      .single();
    if (error) throw new Error(error.message);

    const offer = rowToOffer(data as OfferRow);
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "offers.create",
      targetPath: `special_offers/${offer.id}`,
      diff: { businessId, title, originalPrice, discountedPrice },
    });
    return NextResponse.json({ offer }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not create offer.";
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
    if (!id) return NextResponse.json({ error: "Missing offer id." }, { status: 400 });

    const supabase = getSupabaseAdmin();
    const { data: existing, error: readError } = await supabase
      .from("special_offers")
      .select("original_price, discounted_price")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!existing) return NextResponse.json({ error: "Offer not found." }, { status: 404 });

    const patch: Record<string, unknown> = {};
    if (typeof updates.title === "string" && updates.title.trim()) patch.title = updates.title.trim();
    if (typeof updates.description === "string") patch.description = updates.description.slice(0, 2000);
    if (typeof updates.originalPrice === "number" && updates.originalPrice >= 0) patch.original_price = updates.originalPrice;
    if (typeof updates.discountedPrice === "number" && updates.discountedPrice >= 0) patch.discounted_price = updates.discountedPrice;
    if (typeof updates.quantity === "number" && Number.isFinite(updates.quantity)) patch.quantity = updates.quantity;
    if (updates.expiresAt === null) patch.expires_at = null;
    else if (typeof updates.expiresAt === "number" && Number.isFinite(updates.expiresAt)) patch.expires_at = new Date(updates.expiresAt).toISOString();
    else if (typeof updates.expiresAt === "string" && updates.expiresAt) patch.expires_at = updates.expiresAt;
    if (typeof updates.isFlashSale === "boolean") patch.is_flash_sale = updates.isFlashSale;
    if (typeof updates.offerType === "string") patch.offer_type = updates.offerType;
    if (typeof updates.sessionCount === "number" || updates.sessionCount === null) patch.session_count = updates.sessionCount;
    if (typeof updates.sold === "number" && updates.sold >= 0) patch.sold = updates.sold;
    // The admin off-switch for a listing: archived offers vanish from /offers
    // without deleting the business's work.
    if (typeof updates.status === "string" && STATUSES.has(updates.status)) patch.status = updates.status;

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
    }
    const finalOriginal = typeof patch.original_price === "number" ? patch.original_price : Number(existing.original_price);
    const finalDiscounted = typeof patch.discounted_price === "number" ? patch.discounted_price : Number(existing.discounted_price);
    if (finalDiscounted >= finalOriginal) {
      return NextResponse.json({ error: "Discounted price must be less than original price." }, { status: 400 });
    }

    const { error } = await supabase.from("special_offers").update(patch).eq("id", id);
    if (error) throw new Error(error.message);

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "offers.patch",
      targetPath: `special_offers/${id}`,
      diff: patch,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update offer.";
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

    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase.from("special_offers").select("id").eq("id", id).maybeSingle();
    if (!existing) return NextResponse.json({ error: "Offer not found." }, { status: 404 });

    const { error } = await supabase.from("special_offers").delete().eq("id", id);
    if (error) throw new Error(error.message);

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "offers.delete",
      targetPath: `special_offers/${id}`,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not delete offer.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
