import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { resolveBusinessActor } from "@/lib/businessActorServer";

/**
 * Offer-voucher redemption at the till, for the owner AND staff with an
 * active seat (L9: the browser RPC only ever let the owner in). The claim is
 * the same single conditional UPDATE as redeem_voucher (0026): only a valid,
 * unexpired voucher of THIS business with sessions left can change, so two
 * scans of one code cannot both redeem it.
 */
export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business", "staff"]);
    const actor = await resolveBusinessActor(user);
    if (!actor) return NextResponse.json({ error: t("giftCards.redeem.notAllowed") }, { status: 403 });
    await enforceDurableRateLimit(`voucher-redeem:${actor.actorId}`, 60, 15 * 60 * 1000);

    const raw = await request.json().catch(() => null);
    const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    // Locale-invariant upper-casing: the code is data, not text.
    const code = String(body.code ?? "").trim().toUpperCase().slice(0, 40);
    if (!code) return NextResponse.json({ reason: "voucher_not_found" }, { status: 404 });

    const admin = getSupabaseAdmin();
    const now = Date.now();
    const rows = await admin.sql(
      `update public.vouchers
          set sessions_remaining = case when sessions_total is not null
                                        then greatest(0, coalesce(sessions_remaining, sessions_total) - 1)
                                        else sessions_remaining end,
              status = case when sessions_total is not null then
                             case when greatest(0, coalesce(sessions_remaining, sessions_total) - 1) = 0 then 'redeemed' else 'valid' end
                            else 'redeemed' end,
              redeemed_at = $3::bigint
        where code = $1
          and business_id = $2::uuid
          and status = 'valid'
          and (nullif(expires_at, '') is null or nullif(expires_at, '')::timestamptz > now())
          and (sessions_total is null or coalesce(sessions_remaining, sessions_total) > 0)
        returning *`,
      [code, actor.businessId, now],
    );
    if (rows[0]) return NextResponse.json({ voucher: rows[0] });

    const { data: existing } = await admin.from("vouchers").select("status, redeemed_at, expires_at").eq("code", code).eq("business_id", actor.businessId).maybeSingle();
    if (!existing) return NextResponse.json({ reason: "voucher_not_found" }, { status: 404 });
    if (existing.status === "redeemed") return NextResponse.json({ reason: "voucher_already_redeemed", redeemedAt: Number(existing.redeemed_at || 0) }, { status: 409 });
    const expiresMs = existing.expires_at ? Date.parse(String(existing.expires_at)) : NaN;
    if (Number.isFinite(expiresMs) && expiresMs <= now) return NextResponse.json({ reason: "voucher_expired" }, { status: 409 });
    return NextResponse.json({ reason: "voucher_not_redeemable" }, { status: 409 });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("giftCards.redeem.failed"), locale) }, { status: serverErrorStatus(error) });
  }
}
