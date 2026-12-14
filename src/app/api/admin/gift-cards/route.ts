import { NextResponse } from "next/server";
import { hasRefundHold } from "@/lib/giftCardRefund";
import { createHash, randomBytes } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isUuid, rowToGiftCard } from "@/lib/commerceRows";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { currencyForCountry, normalizeCurrency } from "@/lib/markets";

const STATUSES = new Set(["active", "suspended", "redeemed"]);

function maskCode(code: string) { return `•••• •••• •••• ${code.slice(-4)}`; }

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const url = new URL(request.url);
    const businessId = url.searchParams.get("businessId") || "";
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));

    let query = getSupabaseAdmin().from("gift_cards").select("*").limit(limit);
    if (businessId) {
      if (!isUuid(businessId)) return NextResponse.json({ giftCards: [] });
      query = query.eq("business_id", businessId);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const giftCards = (data ?? []).map((row) => rowToGiftCard(row as Record<string, unknown>));

    return NextResponse.json({ giftCards });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load gift cards.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const businessId = typeof body.businessId === "string" ? body.businessId : "";
    const amountMinor = Number(body.amountMinor);
    if (!businessId || !Number.isInteger(amountMinor) || amountMinor <= 0) {
      return NextResponse.json({ error: "Enter a business and a valid amount." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: business } = isUuid(businessId)
      ? await supabase.from("businesses").select("id, matching_profile").eq("id", businessId).maybeSingle()
      : { data: null };
    if (!business) {
      return NextResponse.json({ error: "Business not found." }, { status: 404 });
    }
    // A card is spent at the business, so it is in the business's currency
    // (GBP, EUR for EU, TRY for Turkey) unless the admin names one explicitly.
    // The form sends none, which used to make every card GBP.
    const matching = (business.matching_profile && typeof business.matching_profile === "object" ? business.matching_profile : {}) as Record<string, unknown>;
    const currency = body.currency ? normalizeCurrency(body.currency) : currencyForCountry(matching.country);

    const code = randomBytes(8).toString("hex").toUpperCase();
    const codeHash = createHash("sha256").update(code).digest("hex");
    const expiresAt = typeof body.expiresAt === "number" && Number.isFinite(body.expiresAt)
      ? body.expiresAt
      : Date.now() + 365 * 24 * 60 * 60 * 1000;
    const ownerId = typeof body.ownerId === "string" && isUuid(body.ownerId) ? body.ownerId : null;
    const row = {
      business_id: businessId,
      currency,
      code_hash: codeHash,
      masked_code: maskCode(code),
      initial_balance_minor: amountMinor,
      balance_minor: amountMinor,
      reserved_minor: 0,
      status: "active",
      // purchaser_id is a profiles fk; an admin-issued card has no purchaser,
      // so the issuing admin is recorded in extra instead.
      purchaser_id: null,
      owner_id: ownerId,
      recipient_name: typeof body.recipientName === "string" ? body.recipientName.slice(0, 120) : "",
      recipient_email: typeof body.recipientEmail === "string" ? body.recipientEmail.slice(0, 160) : "",
      message: typeof body.message === "string" ? body.message.slice(0, 500) : "",
      order_id: null,
      expires_at: expiresAt,
      history: [{ type: "issued", amountMinor, at: Date.now() }],
      extra: { schemaVersion: 1, issuedByAdmin: admin.uid },
    };

    const { data: created, error } = await supabase.from("gift_cards").insert(row).select().single();
    if (error) throw new Error(error.message);
    const giftCard = rowToGiftCard(created as Record<string, unknown>);
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "giftCards.create",
      targetPath: `gift_cards/${giftCard.id}`,
      diff: { businessId, amountMinor, maskedCode: giftCard.maskedCode },
    });
    return NextResponse.json({ ok: true, id: giftCard.id, code, maskedCode: giftCard.maskedCode, giftCard }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not issue gift card.";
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
    if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

    const supabase = getSupabaseAdmin();
    const { data: existingRow } = isUuid(id)
      ? await supabase.from("gift_cards").select("*").eq("id", id).maybeSingle()
      : { data: null };
    if (!existingRow) return NextResponse.json({ error: "Gift card not found." }, { status: 404 });
    const existing = rowToGiftCard(existingRow as Record<string, unknown>);

    if (existing.reservedMinor > 0 || hasRefundHold(existing.history)) {
      return NextResponse.json({ error: "A reservation or refund is in progress. Check the order before changing this card." }, { status: 409 });
    }
    if (existing.orderId) {
      const { data: source } = await supabase.from("orders").select("order_status").eq("id", existing.orderId).maybeSingle();
      if (!source || source.order_status === "cancelled") return NextResponse.json({ error: "Check the original order before editing this card." }, { status: 409 });
    }
    const patch: Record<string, unknown> = {};
    if (typeof updates.status === "string" && STATUSES.has(updates.status)) patch.status = updates.status;
    if ("balanceMinor" in updates) {
      if (body.expectedBalanceMinor !== existing.balanceMinor) {
        return NextResponse.json({ error: "The balance changed. Reload the card before editing." }, { status: 409 });
      }
      if (typeof updates.balanceMinor !== "number" || !Number.isSafeInteger(updates.balanceMinor) ||
          updates.balanceMinor < 0 || updates.balanceMinor > existing.initialBalanceMinor) {
        return NextResponse.json({ error: "Enter a balance between zero and the original card value." }, { status: 400 });
      }
      patch.balance_minor = updates.balanceMinor;
      const delta = updates.balanceMinor - existing.balanceMinor;
      if (delta !== 0) {
        patch.history = [...existing.history, { type: "admin_adjustment", amountMinor: delta, byUserId: admin.uid, balanceAfterMinor: updates.balanceMinor, at: Date.now() }];
      }
    }
    if (updates.expiresAt === null) patch.expires_at = null;
    else if (typeof updates.expiresAt === "number" && Number.isFinite(updates.expiresAt)) patch.expires_at = updates.expiresAt;
    if (typeof updates.recipientName === "string") patch.recipient_name = updates.recipientName.slice(0, 120);
    if (typeof updates.recipientEmail === "string") patch.recipient_email = updates.recipientEmail.slice(0, 160);
    if (typeof updates.message === "string") patch.message = updates.message.slice(0, 500);
    if (typeof updates.ownerId === "string" && isUuid(updates.ownerId)) patch.owner_id = updates.ownerId;
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
    }

    const { data: changed, error } = await supabase.from("gift_cards").update(patch).eq("id", id)
      .eq("status", existing.status).eq("balance_minor", existing.balanceMinor).eq("reserved_minor", 0).select("id");
    if (!error && !changed?.length) return NextResponse.json({ error: "The card changed. Refresh and try again." }, { status: 409 });
    if (error) throw new Error(error.message);
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "giftCards.patch",
      targetPath: `gift_cards/${id}`,
      diff: { ...patch, history: undefined },
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update gift card.";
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
    const { data: existing } = isUuid(id)
      ? await supabase.from("gift_cards").select("id").eq("id", id).maybeSingle()
      : { data: null };
    if (!existing) return NextResponse.json({ error: "Gift card not found." }, { status: 404 });
    const { data: removed, error } = await supabase.from("gift_cards").delete().eq("id", id)
      .is("order_id", null).eq("balance_minor", 0).eq("reserved_minor", 0).select("id");
    if (!error && !removed?.length) return NextResponse.json({ error: "Keep purchased cards and cards with a balance for reconciliation." }, { status: 409 });
    if (error) throw new Error(error.message);
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "giftCards.delete",
      targetPath: `gift_cards/${id}`,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not delete gift card.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
