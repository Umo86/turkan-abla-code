import { NextResponse } from "next/server";
import { isUuid } from "@/lib/commerceRows";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import {
  listPromotions,
  promotionInputToRow,
  rowToPromotion,
  type PromotionRow,
} from "@/lib/promotionsServer";

/**
 * The business's discount codes, backed by `public.promotions`.
 *
 * Ported from Firestore `users/{uid}/promotions` - which /api/checkout/quote
 * also stopped reading in the same change, so there is exactly one store.
 * DTOs are camelCase; `value` is percent for percentage codes and MINOR units
 * for fixed codes (the UI converts for display once).
 */

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(request, ["business"]);
    return NextResponse.json({ promotions: await listPromotions(user.uid) });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("promotions.loadFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const body = (await request.json()) as Record<string, unknown>;

    const row = promotionInputToRow(body, user.uid);
    if (!row.code || row.value <= 0 || (row.type === "percentage" && row.value > 100)) {
      return NextResponse.json({ error: t("promotions.invalidCodeOrValue") }, { status: 400 });
    }
    // A code that has already expired is refused, not listed as active (QA M6).
    if (row.expires_at !== null && !(row.expires_at > Date.now())) {
      return NextResponse.json({ error: t("promotions.pastExpiry"), code: "past_expiry" }, { status: 400 });
    }

    const { data, error } = await getSupabaseAdmin()
      .from("promotions")
      .insert(row)
      .select("*")
      .single();
    if (error) {
      // unique (business_id, code)
      if ((error as { code?: string }).code === "23505") {
        return NextResponse.json({ error: t("promotions.codeExists") }, { status: 409 });
      }
      throw new Error(error.message);
    }
    return NextResponse.json({ promotion: rowToPromotion(data as PromotionRow) }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("promotions.createFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}

export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    const id = String(body.id || "");
    if (!id) return NextResponse.json({ error: t("promotions.idRequired") }, { status: 400 });
    // Not a uuid = not one of this business's codes (it used to reach Postgres and 500).
    if (!isUuid(id)) return NextResponse.json({ error: t("promotions.notFound") }, { status: 404 });

    const admin = getSupabaseAdmin();
    const { data: existing, error: readError } = await admin
      .from("promotions")
      .select("*")
      .eq("id", id)
      .eq("business_id", user.uid)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!existing) return NextResponse.json({ error: t("promotions.notFound") }, { status: 404 });

    // Merge over the existing DTO so a partial PATCH does not blank fields.
    // Counters are never client-writable - only the 0012 RPCs move them.
    const merged = promotionInputToRow({ ...rowToPromotion(existing as PromotionRow), ...body }, user.uid);
    if (!merged.code || merged.value <= 0 || (merged.type === "percentage" && merged.value > 100)) {
      return NextResponse.json({ error: t("promotions.invalidCodeOrValue") }, { status: 400 });
    }
    // Only a CHANGED expiry is checked, so an expired code can still be paused or renamed.
    if ("expiresAt" in body && merged.expires_at !== null && merged.expires_at !== Number((existing as PromotionRow).expires_at ?? NaN) && !(merged.expires_at > Date.now())) {
      return NextResponse.json({ error: t("promotions.pastExpiry"), code: "past_expiry" }, { status: 400 });
    }

    const { data, error } = await admin
      .from("promotions")
      .update(merged)
      .eq("id", id)
      .eq("business_id", user.uid)
      .select("*")
      .single();
    if (error) {
      if ((error as { code?: string }).code === "23505") {
        return NextResponse.json({ error: t("promotions.codeExists") }, { status: 409 });
      }
      throw new Error(error.message);
    }
    return NextResponse.json({ promotion: rowToPromotion(data as PromotionRow) });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("promotions.updateFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}

export async function DELETE(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!id) return NextResponse.json({ error: t("promotions.idRequired") }, { status: 400 });
    // Not a uuid = not one of this business's codes (it used to reach Postgres and 500).
    if (!isUuid(id)) return NextResponse.json({ error: t("promotions.notFound") }, { status: 404 });

    // Soft delete: redemption history keeps its foreign key.
    const { data, error } = await getSupabaseAdmin()
      .from("promotions")
      .update({ status: "expired" })
      .eq("id", id)
      .eq("business_id", user.uid)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: t("promotions.notFound") }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, t("promotions.deactivateFailed"), localeFromRequest(request)) },
      { status: serverErrorStatus(error) }
    );
  }
}
