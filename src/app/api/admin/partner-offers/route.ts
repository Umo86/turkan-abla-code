import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import {
  PARTNER_OFFER_COLUMNS,
  rowToPartnerOffer,
  sanitizePartnerOfferUrl,
  type PartnerOfferRow,
} from "@/lib/partnerOffers";

/**
 * Admin CRUD for partner offers ("Business Services"). Businesses read the
 * active ones via /api/partner-offers; only admins may write, and every
 * mutation lands in the audit log.
 */

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

/** Shared by POST (full) and PATCH (partial): returns only the columns present. */
function sanitizeUpdates(body: Record<string, unknown>): { columns: Record<string, unknown>; error?: string } {
  const columns: Record<string, unknown> = {};
  if ("title" in body) {
    columns.title = text(body.title, 120);
    if (!columns.title) return { columns, error: "Give the offer a title." };
  }
  if ("description" in body) columns.description = text(body.description, 2000);
  if ("category" in body) columns.category = text(body.category, 60);
  if ("url" in body) {
    const url = sanitizePartnerOfferUrl(body.url);
    if (!url) return { columns, error: "Enter a full http(s) link (your affiliate URL)." };
    columns.url = url;
  }
  if ("imageUrl" in body) columns.image_url = text(body.imageUrl, 1000) || null;
  if ("priceLabel" in body) columns.price_label = text(body.priceLabel, 60) || null;
  if ("sortOrder" in body) columns.sort_order = Math.max(-1000, Math.min(1000, Math.round(Number(body.sortOrder) || 0)));
  if ("isActive" in body) columns.is_active = body.isActive === true;
  return { columns };
}

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const { data, error } = await getSupabaseAdmin()
      .from("partner_offers")
      .select(PARTNER_OFFER_COLUMNS)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);

    return NextResponse.json({ offers: ((data ?? []) as PartnerOfferRow[]).map(rowToPartnerOffer) });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load partner offers.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const { columns, error: validationError } = sanitizeUpdates({ isActive: true, ...body });
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    if (!columns.title || !columns.url) {
      return NextResponse.json({ error: "A title and an http(s) link are required." }, { status: 400 });
    }

    const { data, error } = await getSupabaseAdmin()
      .from("partner_offers")
      .insert(columns)
      .select(PARTNER_OFFER_COLUMNS)
      .single();
    if (error) throw new Error(error.message);

    const offer = rowToPartnerOffer(data as PartnerOfferRow);
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "partner_offers.create",
      targetPath: `partner_offers/${offer.id}`,
      diff: { title: offer.title, url: offer.url, category: offer.category },
    });
    return NextResponse.json({ offer }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not create the partner offer.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as { id?: unknown; updates?: Record<string, unknown> };
    const id = typeof body.id === "string" ? body.id : "";
    if (!id || !body.updates || typeof body.updates !== "object") {
      return NextResponse.json({ error: "Missing offer id or updates." }, { status: 400 });
    }
    const { columns, error: validationError } = sanitizeUpdates(body.updates);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    if (Object.keys(columns).length === 0) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }

    const { data, error } = await getSupabaseAdmin()
      .from("partner_offers")
      .update(columns)
      .eq("id", id)
      .select(PARTNER_OFFER_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: "Partner offer not found." }, { status: 404 });

    const offer = rowToPartnerOffer(data as PartnerOfferRow);
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "partner_offers.patch",
      targetPath: `partner_offers/${id}`,
      diff: columns,
    });
    return NextResponse.json({ offer });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update the partner offer.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as { id?: unknown; confirm?: unknown };
    const id = typeof body.id === "string" ? body.id : "";
    if (!id || body.confirm !== true) {
      return NextResponse.json({ error: "Missing offer id or confirmation." }, { status: 400 });
    }

    const { error } = await getSupabaseAdmin().from("partner_offers").delete().eq("id", id);
    if (error) throw new Error(error.message);

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "partner_offers.delete",
      targetPath: `partner_offers/${id}`,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not delete the partner offer.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
